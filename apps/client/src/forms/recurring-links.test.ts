import { MemoryKeyValue, ServerApi, UndoController, type Timers } from '@tdl/app-core';
import { isRecurring, newId, type Id, type Recurrence } from '@tdl/domain';
import { MemoryStore, NetworkError, Replica, type Transport } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import { removeLinksOf, stopRepeating } from './recurring-links.ts';

const offline: Transport = {
  push: () => Promise.reject(new NetworkError()),
  pull: () => Promise.reject(new NetworkError()),
  subscribe: () => () => undefined,
  serverVersion: () => null,
};
const neverExpire: Timers = { set: () => 0, clear: () => undefined };
const ctx = { now: Temporal.Instant.from('2026-12-24T10:00:00Z'), timeZone: 'Europe/London' };
const rule: Recurrence = { kind: 'fixed', unit: 'day', every: 1, anchor: '2026-12-24' };

/** "Trash" repeats and is linked to "A" (before it) and "B" (after it), as merged changes can leave it. */
async function setup() {
  const userId = newId();
  const replica = await Replica.open({
    store: new MemoryStore(),
    transport: offline,
    userId,
    deviceId: 'phone',
  });
  const list = await replica.createList('Home');
  if (!list.ok) throw new Error('no list');
  const make = async (title: string): Promise<Id> => {
    const created = await replica.createTask(list.value, title);
    if (!created.ok) throw new Error('no task');
    return created.value;
  };
  const [trash, a, b] = [await make('Trash'), await make('A'), await make('B')];
  for (const [pre, post] of [
    [a, trash],
    [trash, b],
  ] as const)
    await replica.addLink(pre, post);
  await replica.setTaskField(trash, 'schedule', '2026-12-24');
  // `as never`: 'recurrence' isn't a field setTaskField's types allow, and setRecurrence refuses a
  // linked task. Writing the field directly makes the state merged changes from two devices can leave.
  await replica.setTaskField(trash, 'recurrence' as never, rule);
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
  return { replica, undo, userId, trash, a, b };
}

describe('removeLinksOf', () => {
  test('removes every link of the task as one held action, and Undo brings them all back', async () => {
    const { replica, undo, userId, trash } = await setup();
    expect(replica.state().links.size).toBe(2);

    const result = await removeLinksOf(undo, replica, userId, trash);

    expect(result.ok).toBe(true);
    expect(replica.state().links.size).toBe(0);
    expect(undo.held()).toMatchObject({
      kind: 'edit',
      notice: { key: 'undo.linksRemoved', params: { count: '2' } },
    });
    await undo.undo();
    expect(replica.state().links.size).toBe(2);
  });
});

describe('stopRepeating', () => {
  test('clears the rule as one held action, and Undo restores it', async () => {
    const { replica, undo, trash } = await setup();

    const result = await stopRepeating(undo, replica, trash, 'Trash', ctx);

    expect(result.ok).toBe(true);
    expect(replica.state().tasks.get(trash)?.recurrence).toBeNull();
    expect(undo.held()).toMatchObject({
      notice: { key: 'undo.repeatStopped', params: { title: 'Trash' } },
    });
    await undo.undo();
    const task = replica.state().tasks.get(trash);
    expect(task !== undefined && isRecurring(task)).toBe(true);
  });
});
