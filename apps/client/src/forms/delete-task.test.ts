import { MemoryKeyValue, ServerApi, UndoController, type Timers } from '@tdl/app-core';
import { newId } from '@tdl/domain';
import { MemoryStore, NetworkError, Replica, type Transport } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import { deleteTask } from './delete-task.ts';

/** A device that never reaches the server: everything stays on it. */
const offline: Transport = {
  push: () => Promise.reject(new NetworkError()),
  pull: () => Promise.reject(new NetworkError()),
  subscribe: () => () => undefined,
  serverVersion: () => null,
};

/** Notices that never go by themselves, so a held action stays held. */
const neverExpire: Timers = { set: () => 0, clear: () => undefined };

/** A replica with "Buy milk" in a list, and Undo over it. */
async function setup() {
  const replica = await Replica.open({
    store: new MemoryStore(),
    transport: offline,
    userId: newId(),
    deviceId: 'phone',
  });
  const list = await replica.createList('Home');
  if (!list.ok) throw new Error('no list');
  const task = await replica.createTask(list.value, 'Buy milk');
  if (!task.ok) throw new Error('no task');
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
  return { replica, undo, taskId: task.value };
}

describe('deleteTask', () => {
  test('moves the task to the Trash as one held action, which Undo reverts', async () => {
    const { replica, undo, taskId } = await setup();

    const result = await deleteTask(undo, replica, taskId);

    expect(result.ok).toBe(true);
    expect(replica.state().tasks.has(taskId)).toBe(false);
    expect(replica.state().trash.tasks.has(taskId)).toBe(true);
    const held = undo.held();
    expect(held?.kind === 'edit' && held.notice).toEqual({
      key: 'undo.taskDeleted',
      params: { title: 'Buy milk' },
    });
    await undo.undo();
    expect(replica.state().tasks.get(taskId)?.title).toBe('Buy milk');
  });

  test('gives back a refusal, holding nothing', async () => {
    const { replica, undo } = await setup();

    const result = await deleteTask(undo, replica, 'missing');

    expect(result).toEqual({ ok: false, errors: [{ field: 'taskId', code: 'forbidden' }] });
    expect(undo.held()).toBeNull();
  });
});
