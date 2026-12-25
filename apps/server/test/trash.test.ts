import { newId, type Id } from '@tdl/domain';
import type { MetaChange, Operation, PushResult, RecordRef } from '@tdl/sync';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { lists, tasks } from '../src/db/schema.ts';
import { nextUp, ok, settle, startServer, type TestServer, type User } from './acceptance/harness.ts';

/** An HLC at `ms` since the epoch. */
const hlcAt = (ms: number): string => `${String(ms).padStart(15, '0')}:000000:trash-test`;

describe('the Trash on the server', () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startServer();
  });
  afterAll(async () => {
    await server.close();
  });

  /** Pushes one metadata change with the given HLC, straight to the server. */
  async function pushAt(user: User, record: RecordRef, meta: MetaChange, hlc: string): Promise<PushResult> {
    const op: Operation = { id: newId(), hlc, record, meta, content: null };
    const reply = await server.request('POST', '/api/sync/push', { token: user.token, body: { ops: [op] } });
    expect(reply.status).toBe(200);
    const [result] = (reply.body as { results: PushResult[] }).results;
    if (result === undefined) throw new Error('no push result');
    return result;
  }

  const trashOp = { meta: { kind: 'trash' }, content: null } as const;

  async function taskRow(id: Id) {
    const [row] = await server.db.select().from(tasks).where(eq(tasks.id, id));
    return row;
  }

  test('after a restore the task is back with its links, on every device', async () => {
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const a = ok(await phone.createTask(alice.defaultListId, 'A'));
    const b = ok(await phone.createTask(alice.defaultListId, 'B'));
    expect((await phone.addLink(a, b)).ok).toBe(true);
    ok(await phone.trashTask(a));
    await settle(phone);
    expect((await taskRow(a))?.trashedBy).toBe(alice.userId);

    const laptop = await server.device(alice);
    expect(laptop.state().trash.links.size).toBe(1);
    ok(await laptop.restoreTask(a));
    await settle(phone, laptop);

    for (const replica of [phone, laptop]) {
      expect([...replica.state().links.values()]).toMatchObject([{ prerequisiteId: a, postrequisiteId: b }]);
      expect(nextUp(replica)).toEqual(['A']);
    }
    expect(await taskRow(a)).toMatchObject({ trashedAt: null, trashedBy: null });
  });

  test("who and when come from the trash operation: its author and its HLC's clock time, on the server and on devices", async () => {
    const alice = await server.signUp('alice');
    const bob = await server.signUp('bob');
    const alicePhone = await server.device(alice);
    const house = ok(await alicePhone.createList('House'));
    const milk = ok(await alicePhone.createTask(house, 'Buy milk'));
    await settle(alicePhone);
    await server.share(alice, { kind: 'list', id: house }, bob, 'editor');

    const at = Date.parse('2026-12-20T09:00:00Z');
    expect(await pushAt(bob, { type: 'task', id: milk }, { kind: 'trash' }, hlcAt(at))).toMatchObject({ status: 'accepted' });
    await settle(alicePhone);

    expect(alicePhone.state().trash.tasks.get(milk)?.trashed).toEqual({ at: '2026-12-20T09:00:00.000Z', by: bob.userId });
    expect(await taskRow(milk)).toMatchObject({ trashedAt: new Date(at), trashedBy: bob.userId, trashHlc: hlcAt(at) });
    ok(await alicePhone.restoreTask(milk));
    await settle(alicePhone);
    expect(alicePhone.state().tasks.has(milk)).toBe(true);
  });

  test('an older trash arriving after a newer restore leaves the task restored', async () => {
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const milk = ok(await phone.createTask(alice.defaultListId, 'Buy milk'));
    await settle(phone);
    const record = { type: 'task', id: milk } as const;
    const t = Date.now();

    expect(await pushAt(alice, record, { kind: 'trash' }, hlcAt(t + 1_000))).toMatchObject({ status: 'accepted' });
    expect(await pushAt(alice, record, { kind: 'restore' }, hlcAt(t + 3_000))).toMatchObject({ status: 'accepted' });
    expect(await pushAt(alice, record, { kind: 'trash' }, hlcAt(t + 2_000))).toMatchObject({ status: 'accepted' });
    await settle(phone);

    expect(await taskRow(milk)).toMatchObject({ trashedAt: null, trashHlc: hlcAt(t + 3_000) });
    expect(phone.state().tasks.has(milk)).toBe(true);
  });

  test("a viewer's or a single task's editor's trash is forbidden, and only the list's owner may trash it", async () => {
    const alice = await server.signUp('alice');
    const bob = await server.signUp('bob');
    const carol = await server.signUp('carol');
    const phone = await server.device(alice);
    const house = ok(await phone.createList('House'));
    const fence = ok(await phone.createTask(house, 'Paint fence'));
    await settle(phone);
    await server.share(alice, { kind: 'list', id: house }, bob, 'viewer');
    await server.share(alice, { kind: 'task', id: fence }, carol, 'editor');

    expect(await server.push(bob, { type: 'task', id: fence }, trashOp)).toMatchObject({ status: 'rejected', code: 'forbidden' });
    expect(await server.push(carol, { type: 'task', id: fence }, trashOp)).toMatchObject({ status: 'rejected', code: 'forbidden' });
    expect(await server.push(bob, { type: 'list', id: house }, trashOp)).toMatchObject({ status: 'rejected', code: 'forbidden' });

    const dave = await server.signUp('dave');
    await server.share(alice, { kind: 'list', id: house }, dave, 'editor');
    expect(await server.push(dave, { type: 'list', id: house }, trashOp)).toMatchObject({ status: 'rejected', code: 'forbidden' });
    expect(await server.push(dave, { type: 'task', id: fence }, trashOp)).toMatchObject({ status: 'accepted' });

    // Someone who can't see the task at all gets not-found.
    const eve = await server.signUp('eve');
    expect(await server.push(eve, { type: 'task', id: fence }, trashOp)).toMatchObject({ status: 'rejected', code: 'not-found' });
    expect(await server.push(eve, { type: 'list', id: house }, trashOp)).toMatchObject({ status: 'rejected', code: 'not-found' });
  });

  test('deletePermanently is invalid on a live task, and accepted on a trashed one', async () => {
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const milk = ok(await phone.createTask(alice.defaultListId, 'Buy milk'));
    await settle(phone);
    const deleteOp = { meta: { kind: 'deletePermanently' }, content: null } as const;

    expect(await server.push(alice, { type: 'task', id: milk }, deleteOp)).toMatchObject({ status: 'rejected', code: 'invalid' });
    ok(await phone.trashTask(milk));
    await settle(phone);
    expect(await server.push(alice, { type: 'task', id: milk }, deleteOp)).toMatchObject({ status: 'accepted' });
  });

  test('a task cannot be moved into a trashed list', async () => {
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const garden = ok(await phone.createList('Garden'));
    const milk = ok(await phone.createTask(alice.defaultListId, 'Buy milk'));
    ok(await phone.trashList(garden));
    await settle(phone);
    const [row] = await server.db.select().from(lists).where(eq(lists.id, garden));
    expect(row?.trashedBy).toBe(alice.userId);

    expect(await phone.moveTask(milk, garden)).toEqual({ ok: false, errors: [{ field: 'listId', code: 'forbidden' }] });
    const move = { meta: { kind: 'moveTask', listId: garden }, content: null } as const;
    expect(await server.push(alice, { type: 'task', id: milk }, move)).toMatchObject({ status: 'rejected', code: 'forbidden' });
  });

  test("a task can't be moved out of the Trash: not from a trashed list, nor when trashed on its own", async () => {
    const alice = await server.signUp('alice');
    const bob = await server.signUp('bob');
    const phone = await server.device(alice);
    const house = ok(await phone.createList('House'));
    const fence = ok(await phone.createTask(house, 'Paint fence'));
    const milk = ok(await phone.createTask(alice.defaultListId, 'Buy milk'));
    await settle(phone);
    await server.share(alice, { kind: 'list', id: house }, bob, 'editor');
    const bobPhone = await server.device(bob);
    ok(await phone.trashList(house));
    ok(await phone.trashTask(milk));
    await settle(phone, bobPhone);

    // Bob edits the trashed House: moving "Paint fence" to his own list would restore it without alice.
    const toBob = { meta: { kind: 'moveTask', listId: bob.defaultListId }, content: null } as const;
    expect(await server.push(bob, { type: 'task', id: fence }, toBob)).toMatchObject({ status: 'rejected', code: 'invalid' });
    expect(await bobPhone.moveTask(fence, bob.defaultListId)).toEqual({ ok: false, errors: [{ field: 'taskId', code: 'invalid' }] });
    const garden = ok(await phone.createList('Garden'));
    await settle(phone);
    const toGarden = { meta: { kind: 'moveTask', listId: garden }, content: null } as const;
    expect(await server.push(alice, { type: 'task', id: milk }, toGarden)).toMatchObject({ status: 'rejected', code: 'invalid' });
    expect(await server.push(alice, { type: 'task', id: fence }, toGarden)).toMatchObject({ status: 'rejected', code: 'invalid' });
    expect((await taskRow(fence))?.listId).toBe(house);
  });

  test('trash and restore must target a task or a list', async () => {
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const a = ok(await phone.createTask(alice.defaultListId, 'A'));
    const b = ok(await phone.createTask(alice.defaultListId, 'B'));
    const link = await phone.addLink(a, b);
    if (!link.ok) expect.fail('link refused');
    await settle(phone);
    expect(await server.push(alice, { type: 'link', id: link.id }, trashOp)).toMatchObject({ status: 'rejected', code: 'invalid' });
  });
});
