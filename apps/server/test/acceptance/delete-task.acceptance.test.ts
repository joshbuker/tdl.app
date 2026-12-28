import { copyRejected } from '@tdl/app-core';
import { canRestore, TRASH_DAYS } from '@tdl/domain';
import { accessData, type Replica } from '@tdl/sync';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { Network, nextUp, ok, settle, startServer, taskTitled, titles, type TestServer, type User } from './harness.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whether the device has the task at all, live or in the Trash. */
const has = (replica: Replica, taskId: string): boolean => replica.state().tasks.has(taskId) || replica.state().trash.tasks.has(taskId);

/** Empty Trash, as the Trash page does it: a permanent deletion of each item the user trashed themselves. */
async function emptyTrash(replica: Replica, user: User): Promise<void> {
  const { trash } = replica.state();
  for (const list of trash.lists.values()) if (list.trashed.by === user.userId) ok(await replica.deletePermanently({ type: 'list', id: list.id }));
  for (const task of trash.tasks.values()) {
    if (task.trashed?.by === user.userId && !trash.lists.has(task.listId)) ok(await replica.deletePermanently({ type: 'task', id: task.id }));
  }
}

describe('Delete a task', () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startServer();
  });
  afterAll(async () => {
    await server.close();
  });

  test("Trashed task doesn't block", async () => {
    // Given "A" before "B"
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const a = ok(await phone.createTask(alice.defaultListId, 'A'));
    const b = ok(await phone.createTask(alice.defaultListId, 'B'));
    expect((await phone.addLink(a, b)).ok).toBe(true);
    await settle(phone);
    expect(nextUp(phone)).toEqual(['A']);

    // When the user deletes "A"
    ok(await phone.trashTask(a));
    await settle(phone);

    // Then "B" is next up, on every device
    expect(nextUp(phone)).toEqual(['B']);
    const laptop = await server.device(alice);
    expect(nextUp(laptop)).toEqual(['B']);
    expect(titles(laptop)).toEqual(['B']);
  });

  test('Trash is shared', async () => {
    // Given "bob" is an editor and "carol" a viewer of the shared list "House"
    const alice = await server.signUp('alice');
    const bob = await server.signUp('bob');
    const carol = await server.signUp('carol');
    const alicePhone = await server.device(alice);
    const house = ok(await alicePhone.createList('House'));
    const fence = ok(await alicePhone.createTask(house, 'Paint fence'));
    await settle(alicePhone);
    await server.share(alice, { kind: 'list', id: house }, bob, 'editor');
    await server.share(alice, { kind: 'list', id: house }, carol, 'viewer');
    const bobPhone = await server.device(bob);
    const carolPhone = await server.device(carol);

    // When "alice" deletes "Paint fence"
    ok(await alicePhone.trashTask(fence));
    await settle(alicePhone, bobPhone, carolPhone);

    // Then "Paint fence" is in the Trash for "bob" and "carol"
    for (const phone of [bobPhone, carolPhone]) {
      expect(phone.state().tasks.has(fence)).toBe(false);
      expect(phone.state().trash.tasks.get(fence)).toMatchObject({ title: 'Paint fence', trashed: { by: alice.userId } });
    }

    // And "bob" can restore it, and "carol" can't
    const item = { type: 'task', id: fence, listTrashed: false } as const;
    expect(canRestore(accessData(carolPhone.state()), carol.userId, item)).toBe(false);
    expect(await carolPhone.restoreTask(fence)).toEqual({ ok: false, errors: [{ field: 'taskId', code: 'forbidden' }] });
    expect(await server.push(carol, { type: 'task', id: fence }, { meta: { kind: 'restore', replaces: null }, content: null })).toMatchObject({ status: 'rejected', code: 'forbidden' });
    expect(canRestore(accessData(bobPhone.state()), bob.userId, item)).toBe(true);
    ok(await bobPhone.restoreTask(fence));
    await settle(alicePhone, bobPhone, carolPhone);
    for (const phone of [alicePhone, bobPhone, carolPhone]) expect(phone.state().tasks.get(fence)?.title).toBe('Paint fence');
  });

  test('Trash empties after 30 days', async () => {
    // Given "Buy milk" was trashed 30 days ago
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const milk = ok(await phone.createTask(alice.defaultListId, 'Buy milk'));
    ok(await phone.trashTask(milk));
    await settle(phone);
    const trashedAt = Date.parse(phone.state().trash.tasks.get(milk)?.trashed?.at ?? '');
    await server.purgeExpired(new Date(trashedAt + TRASH_DAYS * DAY_MS - 60_000));
    await settle(phone);
    expect(phone.state().trash.tasks.has(milk)).toBe(true);
    await server.purgeExpired(new Date(trashedAt + TRASH_DAYS * DAY_MS));

    // Then "Buy milk" no longer exists, on any device
    await settle(phone);
    expect(has(phone, milk)).toBe(false);
    expect(has(await server.device(alice), milk)).toBe(false);
  });

  test('Offline edits to a deleted task', async () => {
    const alice = await server.signUp('alice');
    const bob = await server.signUp('bob');
    const alicePhone = await server.device(alice);
    const house = ok(await alicePhone.createList('House'));
    const milk = ok(await alicePhone.createTask(house, 'Buy milk'));
    await settle(alicePhone);
    await server.share(alice, { kind: 'list', id: house }, bob, 'editor');
    const network = new Network();
    const laptop = await server.device(bob, { network });

    // Given "Buy milk" was permanently deleted while the user's laptop was offline
    network.online = false;
    ok(await alicePhone.trashTask(milk));
    ok(await alicePhone.deletePermanently({ type: 'task', id: milk }));
    await settle(alicePhone);
    expect(alicePhone.rejected()).toEqual([]);

    // And the laptop edited "Buy milk"
    ok(await laptop.setTaskField(milk, 'notes', 'Oat milk'));
    ok(await laptop.setTaskField(milk, 'title', 'Buy oat milk'));

    // When the laptop syncs
    network.online = true;
    await settle(laptop);

    // Then the changes are shown under "couldn't sync"
    expect(laptop.rejected().map((r) => [r.op.content?.field, r.code])).toEqual([
      ['notes', 'not-found'],
      ['title', 'not-found'],
    ]);
    expect(has(laptop, milk)).toBe(false);

    // And the user can copy them into a new task, or discard them
    const [notes, title] = laptop.rejected();
    ok(await copyRejected(laptop, title?.op.id ?? '', bob.defaultListId));
    await laptop.discardRejected(notes?.op.id ?? '');
    await settle(laptop);
    expect(laptop.rejected()).toEqual([]);
    expect(taskTitled(laptop, 'Buy oat milk').listId).toBe(bob.defaultListId);
  });

  test('Emptying only removes your own trashed items', async () => {
    // Given "alice" and "bob" are editors of "House"
    const owner = await server.signUp('olivia');
    const alice = await server.signUp('alice');
    const bob = await server.signUp('bob');
    const ownerPhone = await server.device(owner);
    const house = ok(await ownerPhone.createList('House'));
    const fence = ok(await ownerPhone.createTask(house, 'Paint fence'));
    const roof = ok(await ownerPhone.createTask(house, 'Fix roof'));
    await settle(ownerPhone);
    await server.share(owner, { kind: 'list', id: house }, alice, 'editor');
    await server.share(owner, { kind: 'list', id: house }, bob, 'editor');
    const alicePhone = await server.device(alice);
    const bobPhone = await server.device(bob);

    // And "alice" trashed "Paint fence", and "bob" trashed "Fix roof"
    ok(await alicePhone.trashTask(fence));
    ok(await bobPhone.trashTask(roof));
    await settle(alicePhone, bobPhone);

    // When "bob" empties the Trash and confirms
    await emptyTrash(bobPhone, bob);
    await settle(alicePhone, bobPhone, ownerPhone);

    // Then "Fix roof" no longer exists
    // And "Paint fence" is still in the Trash
    for (const phone of [alicePhone, bobPhone, ownerPhone]) {
      expect(has(phone, roof)).toBe(false);
      expect(phone.state().trash.tasks.get(fence)?.title).toBe('Paint fence');
    }
    expect(bobPhone.rejected()).toEqual([]);
  });
});
