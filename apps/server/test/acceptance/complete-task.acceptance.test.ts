import type { NoticeText } from '@tdl/app-core';
import type { Id } from '@tdl/domain';
import type { Replica } from '@tdl/sync';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { nextUp, ok, settle, startServer, taskTitled, withUndo, type TestServer, type User } from './harness.ts';

const NOTICE: NoticeText = { key: 'undo.completed' };
const now = () => new Date().toISOString();

describe('Complete a task', () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startServer();
  });
  afterAll(async () => {
    await server.close();
  });

  test('Complete a task', async () => {
    // Given an incomplete task "Buy milk"
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const laptop = await server.device(alice);
    const buyMilk = ok(await phone.createTask(alice.defaultListId, 'Buy milk'));
    await settle(phone, laptop);
    expect(nextUp(laptop)).toEqual(['Buy milk']);

    // When the user completes it
    ok(await phone.setTaskField(buyMilk, 'completedAt', new Date().toISOString()));
    await settle(phone, laptop);

    // Then "Buy milk" is no longer shown as next up
    expect(nextUp(phone)).toEqual([]);
    expect(nextUp(laptop)).toEqual([]);
  });

  test('Mark a task incomplete again', async () => {
    // Given "Paint fence" is completed
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const laptop = await server.device(alice);
    const paintFence = ok(await phone.createTask(alice.defaultListId, 'Paint fence'));
    ok(await phone.setTaskField(paintFence, 'completedAt', new Date().toISOString()));
    await settle(phone, laptop);
    expect(nextUp(laptop)).toEqual([]);

    // When the user marks it incomplete
    ok(await phone.setTaskField(paintFence, 'completedAt', null));
    await settle(phone, laptop);

    // Then "Paint fence" is incomplete and next up again
    expect(taskTitled(laptop, 'Paint fence').completedAt).toBeNull();
    expect(nextUp(laptop)).toEqual(['Paint fence']);
  });

  /** "alice" on two devices, "phone" with Undo, and "A" an incomplete prerequisite of "B". */
  async function blocked() {
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const laptop = await server.device(alice);
    const a = ok(await phone.createTask(alice.defaultListId, 'A'));
    const b = ok(await phone.createTask(alice.defaultListId, 'B'));
    expect((await phone.addLink(a, b)).ok).toBe(true);
    await settle(phone, laptop);
    return { alice, phone, laptop, a, b, ...withUndo(server, alice, phone) };
  }

  /** Completes `taskIds` as one action, as the warning's "Complete them too" does. */
  async function completeTogether(undo: ReturnType<typeof withUndo>['undo'], replica: Replica, taskIds: Id[]) {
    const completedAt = now();
    await undo.edit(NOTICE, async (options) => {
      for (const id of taskIds) ok(await replica.setTaskField(id, 'completedAt', completedAt, options));
    });
  }

  const completedAt = (replica: Replica, id: Id) => replica.state().tasks.get(id)?.completedAt;

  test('Undo completion', async () => {
    const alice: User = await server.signUp('alice');
    const phone = await server.device(alice);
    const laptop = await server.device(alice);
    const buyMilk = ok(await phone.createTask(alice.defaultListId, 'Buy milk'));
    await settle(phone, laptop);
    const { undo } = withUndo(server, alice, phone);

    // When the user completes "Buy milk" and chooses Undo
    ok(await undo.edit(NOTICE, (options) => phone.setTaskField(buyMilk, 'completedAt', now(), options)));
    expect(nextUp(phone)).toEqual([]);
    await undo.undo();

    // Then "Buy milk" is incomplete again
    await settle(phone, laptop);
    expect(taskTitled(phone, 'Buy milk').completedAt).toBeNull();
    expect(taskTitled(laptop, 'Buy milk').completedAt).toBeNull();
    expect(nextUp(phone)).toEqual(['Buy milk']);
  });

  test('Complete prerequisites at the same time', async () => {
    // Given "A" is an incomplete prerequisite of "B"
    const { phone, laptop, a, b, undo, timers } = await blocked();

    // When the user completes "B" and, when warned, chooses to complete "A" too
    await completeTogether(undo, phone, [a, b]);

    // Then "A" and "B" are both completed
    expect(completedAt(phone, a)).not.toBeNull();
    expect(completedAt(phone, b)).not.toBeNull();
    // Both reach the user's other devices together, once the notice is gone.
    await settle(phone, laptop);
    expect(completedAt(laptop, a)).toBeNull();
    await timers.expire(undo);
    await settle(phone, laptop);
    expect(completedAt(laptop, a)).not.toBeNull();
    expect(completedAt(laptop, b)).not.toBeNull();
  });

  test('Undo reverts prerequisites completed with it', async () => {
    // Given "A" is an incomplete prerequisite of "B"
    const { phone, laptop, a, b, undo } = await blocked();

    // When the user completes "B", chooses to complete "A" too, and then chooses Undo
    await completeTogether(undo, phone, [a, b]);
    await undo.undo();

    // Then "A" and "B" are both incomplete again
    expect(completedAt(phone, a)).toBeNull();
    expect(completedAt(phone, b)).toBeNull();
    await settle(phone, laptop);
    expect(completedAt(laptop, a)).toBeNull();
    expect(completedAt(laptop, b)).toBeNull();
    expect(phone.pending()).toEqual([]);
  });
});
