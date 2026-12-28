import { newId, orderSubtasks, type Id } from '@tdl/domain';
import type { Replica } from '@tdl/sync';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { Network, ok, settle, startServer, type TestServer, type User } from './acceptance/harness.ts';

const subtaskTitles = (replica: Replica, taskId: Id): string[] =>
  orderSubtasks([...replica.state().subtasks.values()].filter((s) => s.taskId === taskId)).map((s) => s.title);

describe('subtasks', () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startServer();
  });
  afterAll(async () => {
    await server.close();
  });

  async function addSubtask(replica: Replica, taskId: Id, title: string): Promise<Id> {
    const result = await replica.addSubtask(taskId, title);
    if (!result.ok) expect.fail(`subtask refused: ${JSON.stringify(result.errors)}`);
    return result.id;
  }

  /** The ID of the grant giving `user` access, as the replica sees it. */
  function grantOf(replica: Replica, user: User): Id {
    const grant = [...replica.state().grants.values()].find((g) => g.userId === user.userId);
    if (grant === undefined) expect.fail('no grant');
    return grant.id;
  }

  test('two devices adding at the end at the same time, then a move between them: both show the same order', async () => {
    const alice = await server.signUp('alice');
    const phoneNet = new Network();
    const laptopNet = new Network();
    const phone = await server.device(alice, { network: phoneNet });
    const laptop = await server.device(alice, { network: laptopNet });
    const pack = ok(await phone.createTask(alice.defaultListId, 'Pack for trip'));
    await settle(phone, laptop);

    phoneNet.online = false;
    laptopNet.online = false;
    await addSubtask(phone, pack, 'Toothbrush');
    await addSubtask(laptop, pack, 'Charger');
    phoneNet.online = true;
    laptopNet.online = true;
    await settle(phone, laptop);
    const positions = [...phone.state().subtasks.values()].map((s) => s.position);
    expect(new Set(positions).size).toBe(1); // The same key on both, as the review asks for.
    const tied = subtaskTitles(phone, pack);
    expect(subtaskTitles(laptop, pack)).toEqual(tied);

    const socks = await addSubtask(laptop, pack, 'Socks');
    await settle(phone, laptop);
    ok(await laptop.moveSubtask(socks, 1));
    await settle(phone, laptop);

    const expected = [tied[0], 'Socks', tied[1]];
    expect(subtaskTitles(laptop, pack)).toEqual(expected);
    expect(subtaskTitles(phone, pack)).toEqual(expected);
    expect([...phone.rejected(), ...laptop.rejected()]).toEqual([]);
  });

  test("sharing a task later sends its subtasks and their history; revoking forgets them", async () => {
    const alice = await server.signUp('alice');
    const bob = await server.signUp('bob');
    const alicePhone = await server.device(alice);
    const pack = ok(await alicePhone.createTask(alice.defaultListId, 'Pack for trip'));
    const toothbrush = await addSubtask(alicePhone, pack, 'Toothbrush');
    const charger = await addSubtask(alicePhone, pack, 'Charger');
    ok(await alicePhone.setSubtaskField(toothbrush, 'checked', true));
    ok(await alicePhone.removeSubtask(charger));
    await settle(alicePhone);

    await server.share(alice, { kind: 'task', id: pack }, bob, 'editor');
    const bobPhone = await server.device(bob);
    await settle(alicePhone, bobPhone);
    expect(subtaskTitles(bobPhone, pack)).toEqual(['Toothbrush']);
    expect(bobPhone.state().subtasks.get(toothbrush)?.checked).toBe(true);
    // The removed subtask's history comes too, as a removed link's does.
    expect(bobPhone.history(pack).filter((e) => e.recordId === charger)).toHaveLength(4);

    // His changes reach her, and hers reach him.
    ok(await bobPhone.setSubtaskField(toothbrush, 'title', 'Electric toothbrush'));
    await addSubtask(alicePhone, pack, 'Socks');
    await settle(alicePhone, bobPhone);
    expect(subtaskTitles(alicePhone, pack)).toEqual(['Electric toothbrush', 'Socks']);
    expect(subtaskTitles(bobPhone, pack)).toEqual(['Electric toothbrush', 'Socks']);

    expect((await server.request('DELETE', `/api/grants/${grantOf(alicePhone, bob)}`, { token: alice.token })).status).toBe(204);
    await settle(alicePhone, bobPhone);
    expect(bobPhone.state().subtasks.size).toBe(0);
    expect(bobPhone.history(pack)).toEqual([]);
    expect(subtaskTitles(alicePhone, pack)).toEqual(['Electric toothbrush', 'Socks']);
  });

  test('moving a task out of a shared list forgets its subtasks for those who lose it', async () => {
    const alice = await server.signUp('alice');
    const bob = await server.signUp('bob');
    const alicePhone = await server.device(alice);
    const trip = ok(await alicePhone.createList('Trip'));
    const pack = ok(await alicePhone.createTask(trip, 'Pack for trip'));
    await addSubtask(alicePhone, pack, 'Toothbrush');
    await settle(alicePhone);
    await server.share(alice, { kind: 'list', id: trip }, bob, 'editor');
    const bobPhone = await server.device(bob);
    expect(subtaskTitles(bobPhone, pack)).toEqual(['Toothbrush']);

    ok(await alicePhone.moveTask(pack, alice.defaultListId));
    await settle(alicePhone, bobPhone);
    expect(bobPhone.state().tasks.has(pack)).toBe(false);
    expect(bobPhone.state().subtasks.size).toBe(0);
  });

  test("a removed or unknown subtask can't be changed, and a subtask can't be created twice", async () => {
    const alice = await server.signUp('alice');
    const alicePhone = await server.device(alice);
    const pack = ok(await alicePhone.createTask(alice.defaultListId, 'Pack for trip'));
    const charger = await addSubtask(alicePhone, pack, 'Charger');
    await settle(alicePhone);

    const createAgain = { meta: { kind: 'createSubtask', taskId: pack }, content: null } as const;
    expect(await server.push(alice, { type: 'subtask', id: charger }, createAgain)).toMatchObject({ status: 'rejected', code: 'forbidden' });

    ok(await alicePhone.removeSubtask(charger));
    await settle(alicePhone);
    const record = { type: 'subtask', id: charger } as const;
    expect(await server.push(alice, record, { meta: null, content: { field: 'checked', value: true, replaces: null } })).toMatchObject({ status: 'rejected', code: 'not-found' });
    expect(await server.push(alice, record, { meta: { kind: 'removeSubtask' }, content: null })).toMatchObject({ status: 'rejected', code: 'not-found' });
    expect(await server.push(alice, { type: 'subtask', id: newId() }, { meta: { kind: 'removeSubtask' }, content: null })).toMatchObject({
      status: 'rejected',
      code: 'not-found',
    });
    expect(await server.push(alice, { type: 'subtask', id: newId() }, { meta: { kind: 'createSubtask', taskId: newId() }, content: null })).toMatchObject({
      status: 'rejected',
      code: 'not-found',
    });
  });

  test("a removed subtask's ID can't be created again, on the same task or another", async () => {
    const alice = await server.signUp('alice');
    const alicePhone = await server.device(alice);
    const pack = ok(await alicePhone.createTask(alice.defaultListId, 'Pack for trip'));
    const other = ok(await alicePhone.createTask(alice.defaultListId, 'Book hotel'));
    const charger = await addSubtask(alicePhone, pack, 'Charger');
    ok(await alicePhone.removeSubtask(charger));
    await settle(alicePhone);

    const record = { type: 'subtask', id: charger } as const;
    for (const taskId of [pack, other]) {
      expect(await server.push(alice, record, { meta: { kind: 'createSubtask', taskId }, content: null })).toMatchObject({
        status: 'rejected',
        code: 'forbidden',
      });
    }
    expect(await server.push(alice, record, { meta: null, content: { field: 'title', value: 'Back again', replaces: null } })).toMatchObject({
      status: 'rejected',
      code: 'not-found',
    });
  });

  test('a subtask operation with the wrong record type is invalid', async () => {
    const alice = await server.signUp('alice');
    const alicePhone = await server.device(alice);
    const pack = ok(await alicePhone.createTask(alice.defaultListId, 'Pack for trip'));
    await settle(alicePhone);
    expect(await server.push(alice, { type: 'task', id: newId() }, { meta: { kind: 'createSubtask', taskId: pack }, content: null })).toMatchObject({
      status: 'rejected',
      code: 'invalid',
    });
    expect(await server.push(alice, { type: 'subtask', id: newId() }, { meta: { kind: 'removeLink' }, content: null })).toMatchObject({
      status: 'rejected',
      code: 'invalid',
    });
  });
});
