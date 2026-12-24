import { MemoryKeyValue, ServerApi, UndoController, type Timers } from '@tdl/app-core';
import { newId } from '@tdl/domain';
import { MemoryStore, NetworkError, Replica, type Transport } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import { setDateFields } from './date-edit.ts';

const offline: Transport = {
  push: () => Promise.reject(new NetworkError()),
  pull: () => Promise.reject(new NetworkError()),
  subscribe: () => () => undefined,
  serverVersion: () => null,
};
const neverExpire: Timers = { set: () => 0, clear: () => undefined };

async function withFence() {
  const replica = await Replica.open({
    store: new MemoryStore(),
    transport: offline,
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

  test('nothing to change holds nothing', async () => {
    const { replica, undo, task } = await withFence();

    expect((await setDateFields(undo, replica, task, 'deadline', {})).ok).toBe(true);
    expect(undo.held()).toBeNull();
  });
});
