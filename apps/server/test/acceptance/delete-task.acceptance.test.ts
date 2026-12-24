import { canRestore } from '@tdl/domain';
import { accessData } from '@tdl/sync';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { nextUp, ok, settle, startServer, titles, type TestServer } from './harness.ts';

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
    expect(await server.push(carol, { type: 'task', id: fence }, { meta: { kind: 'restore' }, content: null })).toMatchObject({ status: 'rejected', code: 'forbidden' });
    expect(canRestore(accessData(bobPhone.state()), bob.userId, item)).toBe(true);
    ok(await bobPhone.restoreTask(fence));
    await settle(alicePhone, bobPhone, carolPhone);
    for (const phone of [alicePhone, bobPhone, carolPhone]) expect(phone.state().tasks.get(fence)?.title).toBe('Paint fence');
  });
});
