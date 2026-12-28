import { MemoryKeyValue, ServerApi, UndoController, type Timers } from '@tdl/app-core';
import { newId, type Id, type Recurrence } from '@tdl/domain';
import { MemoryStore, NetworkError, Replica, type JsonValue, type Transport } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import { createFakeServer } from '../../../../packages/sync/test/fake-transport.ts';
import { at, setField } from '../../../../packages/sync/test/ops.ts';
import { setDateFields, setRecurrenceHeld } from './date-edit.ts';

const offline: Transport = {
  push: () => Promise.reject(new NetworkError()),
  pull: () => Promise.reject(new NetworkError()),
  subscribe: () => () => undefined,
  serverVersion: () => null,
};
const neverExpire: Timers = { set: () => 0, clear: () => undefined };

async function withFence(transport: Transport = offline) {
  const replica = await Replica.open({
    store: new MemoryStore(),
    transport,
    userId: newId(),
    deviceId: 'phone',
  });
  const list = await replica.createList('House');
  if (!list.ok) throw new Error('no list');
  const created = await replica.createTask(list.value, 'Paint fence');
  if (!created.ok) throw new Error('no task');
  const undo = new UndoController({
    replica,
    server: () => new ServerApi({ baseUrl: 'http://localhost', token: 'tok' }),
    keyValue: new MemoryKeyValue(),
    durationMs: () => 4500,
    onError: (error) => {
      throw error;
    },
    timers: neverExpire,
  });
  return { replica, undo, task: { id: created.value, title: 'Paint fence' } };
}

/** `withFence`, plus edits of the task made on another device. */
async function withArrivals() {
  const server = createFakeServer();
  const fence = await withFence(server.transport(newId()));
  const { replica, task } = fence;
  await replica.sync();
  let made = Date.now();
  return {
    ...fence,
    /** Another device sets a field, and it syncs here. Returns the operation's ID. */
    arrives: async (field: string, value: JsonValue): Promise<Id> => {
      made += 1;
      const op = setField('task', task.id, field, value, at(made, 'laptop'), newId());
      server.seed(op);
      await replica.sync();
      return op.id;
    },
    /** The operation that the last edit of a field replaced. */
    replaced: (field: string): Id | null | undefined =>
      replica.history(task.id).findLast(({ change }) => 'field' in change && change.field === field)
        ?.replaces,
  };
}

describe('setDateFields', () => {
  test('sets every field as one held edit, and one Undo reverts them all', async () => {
    const { replica, undo, task } = await withFence();

    const result = await setDateFields(undo, replica, task, 'schedule', {
      schedule: '2026-11-19',
      duration: 'PT2H',
    });

    expect(result.ok).toBe(true);
    expect(replica.state().tasks.get(task.id)).toMatchObject({
      schedule: '2026-11-19',
      duration: 'PT2H',
    });
    expect(undo.held()).toMatchObject({ notice: { key: 'undo.scheduleChanged' } });

    await undo.undo();

    expect(replica.state().tasks.get(task.id)).toMatchObject({ schedule: null, duration: null });
  });

  test('a field that is refused cancels the ones set before it', async () => {
    const { replica, undo, task } = await withFence();

    const result = await setDateFields(undo, replica, task, 'schedule', {
      schedule: '2026-11-19',
      duration: 'two hours',
    });

    expect(result.ok).toBe(false);
    expect(replica.state().tasks.get(task.id)).toMatchObject({ schedule: null, duration: null });
    expect(undo.held()).toBeNull();
  });

  test('each field replaces the operation the picker showed it from', async () => {
    const { replica, undo, task, arrives, replaced } = await withArrivals();
    const schedule = await arrives('schedule', '2026-11-16');
    const duration = await arrives('duration', 'PT1H');
    await arrives('schedule', '2026-11-17');
    await arrives('duration', 'PT3H');

    await setDateFields(
      undo,
      replica,
      task,
      'schedule',
      { schedule: '2026-11-19', duration: 'PT2H' },
      { basedOn: { schedule, duration } },
    );

    expect(replica.state().tasks.get(task.id)).toMatchObject({
      schedule: '2026-11-19',
      duration: 'PT2H',
    });
    expect(replaced('schedule')).toBe(schedule);
    expect(replaced('duration')).toBe(duration);
  });

  test('nothing to change holds nothing', async () => {
    const { replica, undo, task } = await withFence();

    expect((await setDateFields(undo, replica, task, 'deadline', {})).ok).toBe(true);
    expect(undo.held()).toBeNull();
  });
});

describe('setRecurrenceHeld', () => {
  // Thursday 24 December 2026, 12:00 in London.
  const ctx = { now: Temporal.Instant.from('2026-12-24T12:00:00Z'), timeZone: 'Europe/London' };
  const everySaturday: Recurrence = {
    kind: 'fixed',
    unit: 'week',
    every: 1,
    weekdays: ['sat'],
    anchor: '2026-12-26',
  };
  const ruleText = (): string => 'every Sat';

  test('sets the rule and its first occurrence as one held edit naming how it repeats', async () => {
    const { replica, undo, task } = await withFence();

    const result = await setRecurrenceHeld(undo, replica, task, everySaturday, ctx, { ruleText });

    expect(result.ok).toBe(true);
    expect(replica.state().tasks.get(task.id)).toMatchObject({
      recurrence: everySaturday,
      schedule: '2026-12-26',
    });
    expect(undo.held()).toMatchObject({
      notice: { key: 'undo.repeatSet', params: { title: 'Paint fence', rule: 'every Sat' } },
    });
    await undo.undo();
    expect(replica.state().tasks.get(task.id)).toMatchObject({ recurrence: null, schedule: null });
  });

  test('the rule and the date each replace the operation the picker showed them from', async () => {
    const { replica, undo, task, arrives, replaced } = await withArrivals();
    const recurrence = await arrives('recurrence', null);
    const schedule = await arrives('schedule', '2026-12-25');
    await arrives('recurrence', { ...everySaturday, every: 2 });
    await arrives('schedule', '2026-12-26');

    await setRecurrenceHeld(undo, replica, task, everySaturday, ctx, {
      ruleText,
      basedOn: { recurrence, schedule },
    });

    expect(replaced('recurrence')).toBe(recurrence);
    expect(replaced('schedule')).toBe(schedule);
  });

  test('a typed start is saved as the first occurrence', async () => {
    const { replica, undo, task } = await withFence();

    await setRecurrenceHeld(undo, replica, task, everySaturday, ctx, {
      ruleText,
      start: '2027-01-09',
    });

    expect(replica.state().tasks.get(task.id)).toMatchObject({ schedule: '2027-01-09' });
  });

  test("Don't repeat stops it, held with its notice", async () => {
    const { replica, undo, task } = await withFence();
    await replica.setRecurrence(task.id, everySaturday, ctx);

    await setRecurrenceHeld(undo, replica, task, null, ctx, { ruleText });

    expect(replica.state().tasks.get(task.id)).toMatchObject({
      recurrence: null,
      schedule: '2026-12-26',
    });
    expect(undo.held()).toMatchObject({ notice: { key: 'undo.repeatStopped' } });
  });
});

describe('setDateFields replacing the repeat', () => {
  const ctx = { now: Temporal.Instant.from('2026-12-24T12:00:00Z'), timeZone: 'Europe/London' };
  const everySaturday: Recurrence = {
    kind: 'fixed',
    unit: 'week',
    every: 1,
    weekdays: ['sat'],
    anchor: '2026-12-26',
  };

  test('a typed one-off clears the rule and sets the date in the same held edit', async () => {
    const { replica, undo, task } = await withFence();
    await replica.setRecurrence(task.id, everySaturday, ctx);

    const result = await setDateFields(
      undo,
      replica,
      task,
      'schedule',
      { schedule: '2026-12-28' },
      { replaceRepeat: ctx },
    );

    expect(result.ok).toBe(true);
    expect(replica.state().tasks.get(task.id)).toMatchObject({
      recurrence: null,
      schedule: '2026-12-28',
    });
    // The notice says it stopped repeating, not only that the date changed.
    expect(undo.held()).toMatchObject({ notice: { key: 'undo.repeatReplaced' } });
    await undo.undo();
    expect(replica.state().tasks.get(task.id)).toMatchObject({
      recurrence: everySaturday,
      schedule: '2026-12-26',
    });
  });

  test('clearing the rule replaces the one the picker showed', async () => {
    const { replica, undo, task, arrives, replaced } = await withArrivals();
    const recurrence = await arrives('recurrence', { ...everySaturday });
    await arrives('recurrence', { ...everySaturday, every: 2 });

    await setDateFields(
      undo,
      replica,
      task,
      'schedule',
      {},
      { replaceRepeat: ctx, basedOn: { recurrence } },
    );

    expect(replaced('recurrence')).toBe(recurrence);
  });

  test('the same date typed again still replaces the repeat', async () => {
    const { replica, undo, task } = await withFence();
    await replica.setRecurrence(task.id, everySaturday, ctx);

    await setDateFields(undo, replica, task, 'schedule', {}, { replaceRepeat: ctx });

    expect(replica.state().tasks.get(task.id)).toMatchObject({
      recurrence: null,
      schedule: '2026-12-26',
    });
    expect(undo.held()).toMatchObject({
      notice: { key: 'undo.repeatReplaced', params: { title: 'Paint fence' } },
    });
  });
});
