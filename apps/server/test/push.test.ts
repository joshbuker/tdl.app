import { deviceField, newId, type Id } from '@tdl/domain';
import { createClock, createHttpTransport, MemoryStore, Replica, type FetchLike, type JsonValue, type Operation, type PullPage, type PushResult } from '@tdl/sync';
import { sql, type SQL } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { writeServerOps } from '../src/sync/apply.ts';
import { linksTouching } from '../src/sync/visibility.ts';
import { auth, bearerOf, logIn, protocol, signUp } from './auth-helpers.ts';
import { testApp } from './db.ts';

const clock = createClock('device', () => Date.now());

const op = (record: Operation['record'], change: { meta: Operation['meta'] } | { content: Operation['content'] }): Operation => ({
  id: newId(),
  action: newId(),
  hlc: clock.tick(),
  record,
  meta: 'meta' in change ? change.meta : null,
  content: 'content' in change ? change.content : null,
});
const createList = (listId: Id) => op({ type: 'list', id: listId }, { meta: { kind: 'createList' } });
const createTask = (taskId: Id, listId: Id) => op({ type: 'task', id: taskId }, { meta: { kind: 'createTask', listId } });
const moveTask = (taskId: Id, listId: Id) => op({ type: 'task', id: taskId }, { meta: { kind: 'moveTask', listId, replaces: null } });
const createLink = (linkId: Id, prerequisiteId: Id, postrequisiteId: Id) =>
  op({ type: 'link', id: linkId }, { meta: { kind: 'createLink', prerequisiteId, postrequisiteId } });
const removeLink = (linkId: Id) => op({ type: 'link', id: linkId }, { meta: { kind: 'removeLink' } });
const set = (type: 'list' | 'task' | 'link' | 'settings', id: Id, field: string, value: JsonValue) =>
  op({ type, id }, { content: { field, value, replaces: null } });

describe('push', () => {
  let server: Awaited<ReturnType<typeof testApp>>;
  let alice: string;
  let aliceLaptop: string;
  let bob: string;
  let aliceId: Id;
  let bobId: Id;
  let inbox: Id;
  const house = newId();
  const paintFence = newId();
  const buyPaint = newId();

  const me = async (token: string) => (await server.app.inject({ url: '/api/me', headers: auth(token) })).json<{ userId: Id; defaultListId: Id }>();
  const push = async (token: string, ops: Operation[]) => {
    const response = await server.app.inject({ method: 'POST', url: '/api/sync/push', headers: auth(token), payload: { ops } });
    expect(response.statusCode).toBe(200);
    return response.json<{ results: PushResult[] }>().results;
  };
  const accepted = async (token: string, ops: Operation[]) => {
    const results = await push(token, ops);
    expect(results.map((r) => r.status)).toEqual(ops.map(() => 'accepted'));
    return results;
  };
  const feedUsers = async (opId: Id) =>
    (
      await server.db.execute<{ user_id: Id }>(sql`
        select f.user_id from feed f join operations o on o.seq = f.op_seq where o.id = ${opId} order by f.user_id`)
    ).rows.map((r) => r.user_id);
  const rows = async (query: SQL) => (await server.db.execute<Record<string, unknown>>(query)).rows;
  const count = async (table: 'operations' | 'feed') =>
    Number((await server.db.execute<{ n: string }>(sql`select count(*) as n from ${sql.identifier(table)}`)).rows[0]?.n);

  beforeAll(async () => {
    server = await testApp();
    alice = await signUp(server.app, 'alice');
    bob = await signUp(server.app, 'bob');
    aliceLaptop = bearerOf((await logIn(server.app, 'alice', undefined, 'laptop')).headers);
    ({ userId: aliceId, defaultListId: inbox } = await me(alice));
    ({ userId: bobId } = await me(bob));
    await accepted(alice, [
      createList(house),
      set('list', house, 'title', 'House'),
      createTask(paintFence, house),
      set('task', paintFence, 'title', 'Paint fence'),
      createTask(buyPaint, house),
      set('task', buyPaint, 'title', 'Buy paint'),
    ]);
  });
  afterAll(async () => {
    await server.close();
  });

  test('alice creates a task in her Inbox: both operations accepted, in order, in her feed only', async () => {
    const task = newId();
    const ops = [createTask(task, inbox), set('task', task, 'title', 'Call mum')];
    const results = await push(alice, ops);
    expect(results).toEqual([
      { id: ops[0]?.id, status: 'accepted', seq: expect.any(Number) as unknown },
      { id: ops[1]?.id, status: 'accepted', seq: expect.any(Number) as unknown },
    ]);
    const [first, second] = results;
    expect(first?.status === 'accepted' && second?.status === 'accepted' && second.seq > first.seq).toBe(true);
    expect(await feedUsers(ops[0]?.id ?? '')).toEqual([aliceId]);
    expect(await feedUsers(ops[1]?.id ?? '')).toEqual([aliceId]);
    expect(await rows(sql`select list_id from tasks where id = ${task}`)).toEqual([{ list_id: inbox }]);
  });

  test('pushing the same batch again gives the same results and writes nothing', async () => {
    const task = newId();
    const ops = [createTask(task, inbox), set('task', task, 'title', 'Water plants')];
    const first = await push(alice, ops);
    const before = [await count('operations'), await count('feed')];
    expect(await push(alice, ops)).toEqual(first);
    expect(await push(aliceLaptop, ops)).toEqual(first);
    expect([await count('operations'), await count('feed')]).toEqual(before);
  });

  test('the same operation pushed from two devices at once is stored once', async () => {
    const ops = [set('task', paintFence, 'notes', 'sand first')];
    const [phone, laptop] = await Promise.all([push(alice, ops), push(aliceLaptop, ops)]);
    expect(laptop).toEqual(phone);
    expect(phone[0]?.status).toBe('accepted');
    expect((await rows(sql`select seq from operations where id = ${ops[0]?.id ?? ''}`))).toHaveLength(1);
  });

  test('a new task pushed from two devices at once is accepted on both and stored once', async () => {
    const task = newId();
    const ops = [createTask(task, inbox), set('task', task, 'title', 'Fix gate')];
    const [phone, laptop] = await Promise.all([push(alice, ops), push(aliceLaptop, ops)]);
    expect(phone.map((r) => r.status)).toEqual(['accepted', 'accepted']);
    expect(laptop).toEqual(phone);
    for (const { id } of ops) expect(await rows(sql`select seq from operations where id = ${id}`)).toHaveLength(1);
  });

  test("bob's task in alice's Inbox is not found, and so is his title for it", async () => {
    const task = newId();
    const ops = [createTask(task, inbox), set('task', task, 'title', 'Sneaky')];
    const before = [await count('operations'), await count('feed')];
    expect(await push(bob, ops)).toEqual([
      { id: ops[0]?.id, status: 'rejected', code: 'not-found' },
      { id: ops[1]?.id, status: 'rejected', code: 'not-found' },
    ]);
    expect([await count('operations'), await count('feed')]).toEqual(before);
    expect((await rows(sql`select id from tasks where id = ${task}`))).toEqual([]);
  });

  test('an operation that fails its shape is rejected on its own; the others in the push are still decided', async () => {
    const task = newId();
    const good = createTask(task, inbox);
    const broken = { ...set('task', task, 'title', 'x'), hlc: 'nonsense' };
    const results = await push(alice, [good, broken, set('task', task, 'title', 'Fine')]);
    expect(results.map((r) => r.status)).toEqual(['accepted', 'rejected', 'accepted']);
    expect(results[1]).toMatchObject({ id: broken.id, code: 'invalid' });
    expect(results[1]).toHaveProperty('errors', expect.arrayContaining([{ field: 'hlc', code: 'invalid' }]));
  });

  test('an operation without its action, or without what it replaced, is invalid on its own', async () => {
    const task = newId();
    const noAction = { ...set('task', task, 'title', 'x'), action: undefined };
    const noReplaces = { ...set('task', task, 'title', 'x'), content: { field: 'title', value: 'x' } };
    const moveWithout = { ...moveTask(task, house), meta: { kind: 'moveTask', listId: house } };
    const results = await push(alice, [createTask(task, inbox), noAction, noReplaces, moveWithout, set('task', task, 'title', 'Fine')] as Operation[]);
    expect(results.map((r) => (r.status === 'rejected' ? r.code : r.status))).toEqual(['accepted', 'invalid', 'invalid', 'invalid', 'accepted']);
  });

  test('a push element without an operation ID makes the whole request invalid', async () => {
    const response = await server.app.inject({ method: 'POST', url: '/api/sync/push', headers: auth(alice), payload: { ops: [{ foo: 1 }] } });
    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({ code: 'invalid' });
  });

  test('20 large notes through the HTTP transport are all accepted', async () => {
    const fetchViaApp: FetchLike = async (url, init) => {
      const response = await server.app.inject({
        method: init.method,
        url: url.replace('http://test', ''),
        headers: init.headers,
        ...(init.body === undefined ? {} : { payload: init.body }),
      });
      const headers = response.headers;
      return {
        status: response.statusCode,
        headers: { get: (name: string) => (typeof headers[name] === 'string' ? headers[name] : null) },
        json: () => Promise.resolve(response.json()),
      };
    };
    const replica = await Replica.open({
      store: new MemoryStore(),
      transport: createHttpTransport({ baseUrl: 'http://test', token: alice, fetch: fetchViaApp }),
      userId: aliceId,
      deviceId: newId(),
    });
    await replica.sync();
    const notes = 'é'.repeat(100_000);
    for (let i = 0; i < 20; i++) expect((await replica.createTask(inbox, `Large ${String(i)}`, notes)).ok).toBe(true);
    await replica.sync();
    expect(replica.status()).toBe('ok');
    expect(replica.pending()).toEqual([]);
    expect(replica.rejected()).toEqual([]);
  });

  test.each([
    ['a NUL character', '\u0000'],
    ['half a surrogate pair', '\ud83d'],
  ])('text with %s is invalid on its own; the others in the push are still accepted', async (_name, character) => {
    const text = `Paint${character} fence`;
    const filter = { match: 'all', items: [{ field: 'title', op: 'contains', text }] };
    const bad = [
      set('task', paintFence, 'title', text),
      set('task', paintFence, 'notes', text),
      set('settings', aliceId, 'preset.all.filterAdvanced', filter),
    ];
    const results = await push(alice, [...bad, set('task', buyPaint, 'notes', 'Two tins')]);
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected', 'rejected', 'accepted']);
    expect(results[0]).toEqual({ id: bad[0]?.id, status: 'rejected', code: 'invalid', errors: [{ field: 'title', code: 'invalid' }] });
  });

  test('a blank title is invalid', async () => {
    const ops = [set('task', paintFence, 'title', '  ')];
    expect(await push(alice, ops)).toEqual([
      { id: ops[0]?.id, status: 'rejected', code: 'invalid', errors: [{ field: 'title', code: 'required' }] },
    ]);
  });

  test('an unknown field is invalid', async () => {
    const ops = [set('task', paintFence, 'colour', 'red')];
    expect(await push(alice, ops)).toEqual([
      { id: ops[0]?.id, status: 'rejected', code: 'invalid', errors: [{ field: 'colour', code: 'unknown-field' }] },
    ]);
  });

  test('a record type that does not match the operation is invalid', async () => {
    const id = newId();
    const ops = [
      op({ type: 'link', id }, { meta: { kind: 'createTask', listId: inbox } }),
      op({ type: 'task', id }, { meta: { kind: 'createList' } }),
      op({ type: 'list', id: house }, { meta: { kind: 'removeLink' } }),
      op({ type: 'task', id: paintFence }, { meta: { kind: 'grant', userId: bobId, target: { kind: 'list', id: house }, role: 'viewer' } }),
      op({ type: 'grant', id }, { content: { field: 'title', value: 'x', replaces: null } }),
    ];
    const results = await push(alice, ops);
    expect(results.map((r) => (r.status === 'rejected' ? r.code : r.status))).toEqual(['invalid', 'invalid', 'invalid', 'invalid', 'invalid']);
    expect((await rows(sql`select id from tasks where id = ${id}`))).toEqual([]);
  });

  test('creating a list or task whose ID already exists is forbidden', async () => {
    const ops = [createList(house), createTask(paintFence, inbox)];
    expect((await push(alice, ops)).map((r) => (r.status === 'rejected' ? r.code : r.status))).toEqual(['forbidden', 'forbidden']);
    expect((await rows(sql`select list_id from tasks where id = ${paintFence}`))).toEqual([{ list_id: house }]);
  });

  describe('with bob on House', () => {
    const grantId = newId();
    afterAll(async () => {
      await server.db.execute(sql`delete from grants where id = ${grantId}`);
    });

    test('a viewer cannot complete Paint fence; an editor can, and both see it', async () => {
      await server.db.execute(sql`insert into grants (id, user_id, target_kind, target_id, role) values (${grantId}, ${bobId}, 'list', ${house}, 'viewer')`);
      const asViewer = [set('task', paintFence, 'completedAt', '2026-11-11T10:00:00Z')];
      expect(await push(bob, asViewer)).toEqual([{ id: asViewer[0]?.id, status: 'rejected', code: 'forbidden' }]);

      await server.db.execute(sql`update grants set role = 'editor' where id = ${grantId}`);
      const asEditor = [set('task', paintFence, 'completedAt', '2026-11-11T10:00:00Z')];
      await accepted(bob, asEditor);
      expect(await feedUsers(asEditor[0]?.id ?? '')).toEqual([aliceId, bobId].sort());
    });

    test('only the owner may change editorsCanShare; editors may change the title', async () => {
      const byBob = [set('list', house, 'editorsCanShare', true), set('list', house, 'title', 'Home')];
      expect((await push(bob, byBob)).map((r) => (r.status === 'rejected' ? r.code : r.status))).toEqual(['forbidden', 'accepted']);
      expect((await rows(sql`select editors_can_share from lists where id = ${house}`))).toEqual([{ editors_can_share: false }]);

      await accepted(alice, [set('list', house, 'editorsCanShare', true)]);
      expect((await rows(sql`select editors_can_share from lists where id = ${house}`))).toEqual([{ editors_can_share: true }]);
      await accepted(alice, [set('list', house, 'editorsCanShare', false)]);
    });

    test("an editor may not move a task out of alice's lists into his own", async () => {
      const ops = [moveTask(buyPaint, (await me(bob)).defaultListId)];
      expect(await push(bob, ops)).toEqual([{ id: ops[0]?.id, status: 'rejected', code: 'forbidden' }]);
      expect((await rows(sql`select list_id from tasks where id = ${buyPaint}`))).toEqual([{ list_id: house }]);
    });

    test("an editor moving a task into alice's Inbox, which he cannot see, is not found", async () => {
      const ops = [moveTask(buyPaint, inbox)];
      expect(await push(bob, ops)).toEqual([{ id: ops[0]?.id, status: 'rejected', code: 'not-found' }]);
      expect((await rows(sql`select list_id from tasks where id = ${buyPaint}`))).toEqual([{ list_id: house }]);
    });
  });

  test('moving a task updates its list and fans out to the new audience', async () => {
    const task = newId();
    await accepted(alice, [createTask(task, inbox)]);
    const ops = [moveTask(task, house)];
    await accepted(alice, ops);
    expect((await rows(sql`select list_id from tasks where id = ${task}`))).toEqual([{ list_id: house }]);
    expect(await feedUsers(ops[0]?.id ?? '')).toEqual([aliceId]);
  });

  describe('moves arriving out of clock order', () => {
    const garden = newId();
    const work = newId();
    let carolId: Id;
    const view = (userId: Id, listId: Id) =>
      server.db.execute(sql`insert into grants (id, user_id, target_kind, target_id, role) values (${newId()}, ${userId}, 'list', ${listId}, 'viewer')`);
    const listOf = (task: Id) => rows(sql`select list_id, list_hlc from tasks where id = ${task}`);
    /** The user's feed about the task: the ID of each operation, or the kind of any other entry. */
    const feedOf = async (userId: Id, task: Id) =>
      (
        await rows(sql`
          select f.kind, o.id from feed f left join operations o on o.seq = f.op_seq
          where f.user_id = ${userId} and f.record_id = ${task} order by f.id`)
      ).map((row) => row.id ?? row.kind);

    beforeAll(async () => {
      ({ userId: carolId } = await me(await signUp(server.app, 'carol')));
      await accepted(alice, [createList(garden), createList(work)]);
      await view(bobId, garden);
      await view(carolId, work);
    });

    test('a move older than the one that set the list is stored, but changes neither the list nor who sees the task', async () => {
      const task = newId();
      const create = createTask(task, inbox);
      const older = moveTask(task, garden);
      const newer = moveTask(task, work);
      await accepted(alice, [create, newer, older]);
      expect(await listOf(task)).toEqual([{ list_id: work, list_hlc: newer.hlc }]);
      expect(await feedOf(aliceId, task)).toEqual([create.id, newer.id, older.id]);
      expect(await feedOf(carolId, task)).toEqual([create.id, newer.id, older.id]);
      expect(await feedOf(bobId, task)).toEqual([]);
    });

    test("a move older than the task's creation is stored, but changes neither the list nor who sees the task", async () => {
      const task = newId();
      const older = moveTask(task, garden);
      const create = createTask(task, work);
      await accepted(alice, [create, older]);
      expect(await listOf(task)).toEqual([{ list_id: work, list_hlc: create.hlc }]);
      expect(await feedOf(aliceId, task)).toEqual([create.id, older.id]);
      expect(await feedOf(carolId, task)).toEqual([create.id, older.id]);
      expect(await feedOf(bobId, task)).toEqual([]);
    });

    test('someone the task itself is shared with keeps it, whichever order its moves arrive in', async () => {
      const task = newId();
      const dave = await signUp(server.app, 'dave');
      const { userId: daveId } = await me(dave);
      const create = createTask(task, inbox);
      const older = moveTask(task, garden);
      const newer = moveTask(task, work);
      await accepted(alice, [create]);
      await server.db.execute(sql`insert into grants (id, user_id, target_kind, target_id, role) values (${newId()}, ${daveId}, 'task', ${task}, 'viewer')`);
      await accepted(alice, [newer, older]);
      expect(await listOf(task)).toEqual([{ list_id: work, list_hlc: newer.hlc }]);
      // Granted straight in the database, so his feed starts with the moves.
      expect(await feedOf(daveId, task)).toEqual([newer.id, older.id]);
      expect(await feedOf(bobId, task)).toEqual([]);
    });

    test("an ignored move brings nobody the task's links or subtasks, nor takes them away", async () => {
      const [task, linked, link, subtask] = [newId(), newId(), newId(), newId()];
      const create = createTask(task, inbox);
      const older = moveTask(task, garden);
      const newer = moveTask(task, work);
      const linkOp = createLink(link, task, linked);
      const subtaskOp = op({ type: 'subtask', id: subtask }, { meta: { kind: 'createSubtask', taskId: task } });
      // Bob sees one end of the link in the garden, and carol the other at work.
      await accepted(alice, [create, createTask(linked, garden), linkOp, subtaskOp, newer]);
      const before = await Promise.all([bobId, carolId].flatMap((user) => [link, subtask, linked].map((id) => feedOf(user, id))));
      await accepted(alice, [older]);
      const after = await Promise.all([bobId, carolId].flatMap((user) => [link, subtask, linked].map((id) => feedOf(user, id))));

      expect(after).toEqual(before);
      expect(await feedOf(carolId, subtask)).toEqual([subtaskOp.id]);
      expect(await feedOf(bobId, subtask)).toEqual([]);
      expect(await feedOf(bobId, link)).toEqual([]);
      expect(await feedOf(bobId, task)).toEqual([]);

      // A newer move does bring them.
      const newest = moveTask(task, garden);
      await accepted(alice, [newest]);
      expect(await feedOf(bobId, link)).toEqual([linkOp.id]);
      expect(await feedOf(bobId, subtask)).toEqual([subtaskOp.id]);
      expect(await feedOf(carolId, subtask)).toEqual([subtaskOp.id, 'forget']);
    });

    test('a newer move after an ignored one still moves the task, and who sees it', async () => {
      const task = newId();
      const create = createTask(task, inbox);
      const older = moveTask(task, garden);
      const newer = moveTask(task, work);
      const newest = moveTask(task, garden);
      await accepted(alice, [create, newer, older, newest]);
      expect(await listOf(task)).toEqual([{ list_id: garden, list_hlc: newest.hlc }]);
      expect(await feedOf(carolId, task)).toEqual([create.id, newer.id, older.id, 'forget']);
      expect(await feedOf(bobId, task)).toEqual([create.id, newer.id, older.id, newest.id]);
    });
  });

  test('whether editors may share follows the newest change, whichever order the changes arrive in', async () => {
    const list = newId();
    const editorsCanShare = async () => (await rows(sql`select editors_can_share from lists where id = ${list}`))[0]?.editors_can_share;
    await accepted(alice, [createList(list)]);
    const older = set('list', list, 'editorsCanShare', true);
    const newer = set('list', list, 'editorsCanShare', false);
    await accepted(alice, [newer, older]);
    expect(await editorsCanShare()).toBe(false);
    expect(await feedUsers(older.id)).toEqual([aliceId]);

    await accepted(alice, [set('list', list, 'editorsCanShare', true)]);
    expect(await editorsCanShare()).toBe(true);
  });

  test('moving a task bob cannot see is not found', async () => {
    const ops = [moveTask(paintFence, inbox)];
    expect(await push(bob, ops)).toEqual([{ id: ops[0]?.id, status: 'rejected', code: 'not-found' }]);
  });

  test("a removed link's ID used again gives a link of each use, also when both touch the tasks asked for", async () => {
    const [a, b, c, d] = [newId(), newId(), newId(), newId()];
    const link = newId();
    await accepted(alice, [a, b, c, d].map((task) => createTask(task, house)));
    // No app does this: a hand-made client can.
    await accepted(alice, [createLink(link, a, b), removeLink(link), createLink(link, c, d)]);
    const found = await server.db.transaction((tx) => linksTouching(tx, [a, b, c, d]));
    expect(found).toHaveLength(2);
    expect(found).toContainEqual({ id: link, prerequisiteId: a, postrequisiteId: b });
    expect(found).toContainEqual({ id: link, prerequisiteId: c, postrequisiteId: d });
  });

  test('two devices racing to add the same link: one accepted, one duplicate-link; the reverse link is kept', async () => {
    const a = newId();
    const b = newId();
    await accepted(alice, [createTask(a, house), createTask(b, house)]);
    const fromPhone = createLink(newId(), a, b);
    const fromLaptop = createLink(newId(), a, b);
    const [phone, laptop] = await Promise.all([push(alice, [fromPhone]), push(aliceLaptop, [fromLaptop])]);
    const results = [phone[0], laptop[0]];
    const winner = results.find((r) => r?.status === 'accepted');
    const loser = results.find((r) => r?.status === 'rejected');
    expect(winner).toBeDefined();
    const winnerLinkId = winner?.id === fromPhone.id ? fromPhone.record.id : fromLaptop.record.id;
    expect(loser).toEqual({ id: loser?.id, status: 'rejected', code: 'duplicate-link', existingLinkId: winnerLinkId });
    expect((await rows(sql`select id from links where prerequisite_id = ${a} and postrequisite_id = ${b}`))).toEqual([
      { id: winnerLinkId },
    ]);
    expect((await rows(sql`select id from operations where id = ${loser?.id ?? ''}`))).toEqual([]);

    await accepted(alice, [createLink(newId(), b, a)]);
  });

  test('a link to a task the pusher cannot see is not found', async () => {
    const ops = [createLink(newId(), paintFence, buyPaint)];
    expect(await push(bob, ops)).toEqual([{ id: ops[0]?.id, status: 'rejected', code: 'not-found' }]);
  });

  test('removing a link deletes it; a later reason for it is not found', async () => {
    const link = newId();
    const created = [createLink(link, buyPaint, paintFence), set('link', link, 'reason', 'need paint')];
    await accepted(alice, created);
    expect(await feedUsers(created[1]?.id ?? '')).toEqual([aliceId]);
    await accepted(alice, [removeLink(link)]);
    expect((await rows(sql`select id from links where id = ${link}`))).toEqual([]);
    const late = [set('link', link, 'reason', 'too late')];
    expect(await push(alice, late)).toEqual([{ id: late[0]?.id, status: 'rejected', code: 'not-found' }]);
  });

  test('a device-sent grant is forbidden', async () => {
    const ops = [op({ type: 'grant', id: newId() }, { meta: { kind: 'grant', userId: bobId, target: { kind: 'list', id: house }, role: 'editor' } })];
    expect(await push(alice, ops)).toEqual([{ id: ops[0]?.id, status: 'rejected', code: 'forbidden' }]);
    expect((await rows(sql`select id from grants where target_id = ${house}`))).toEqual([]);
  });

  test("reusing another user's operation ID is forbidden", async () => {
    const [mine] = await accepted(alice, [set('task', paintFence, 'notes', 'two coats')]);
    const theirs = { ...set('list', (await me(bob)).defaultListId, 'title', 'Mine'), id: mine?.id ?? '' };
    expect(await push(bob, [theirs])).toEqual([{ id: theirs.id, status: 'rejected', code: 'forbidden' }]);
  });

  test('a server-made grant is stored and reaches the grantee and the owner', async () => {
    const grantId = newId();
    await server.db.transaction(async (tx) => {
      await writeServerOps(tx, aliceId, [
        { id: newId(), record: { type: 'grant', id: grantId }, meta: { kind: 'grant', userId: bobId, target: { kind: 'list', id: house }, role: 'viewer' }, content: null },
      ], Date.now);
    });
    expect((await rows(sql`select user_id, role from grants where id = ${grantId}`))).toEqual([{ user_id: bobId, role: 'viewer' }]);
    const users = await server.db.execute<{ user_id: Id }>(sql`select user_id from feed where record_id = ${grantId} order by user_id`);
    expect(users.rows.map((r) => r.user_id)).toEqual([aliceId, bobId].sort());
  });

  test("a user's own settings are accepted; another user's settings record is not found", async () => {
    const own = set('settings', aliceId, 'theme', 'dark');
    expect((await push(alice, [own])).map((r) => [r.id, r.status])).toEqual([[own.id, 'accepted']]);
    const others = set('settings', bobId, 'theme', 'dark');
    expect(await push(alice, [others])).toEqual([{ id: others.id, status: 'rejected', code: 'not-found' }]);
    expect(await rows(sql`select 1 from operations where id = ${others.id}`)).toEqual([]);
  });

  test("a device's description reaches its user's feed, and no page of a collaborator's", async () => {
    const list = newId();
    const deviceId = newId();
    const describeDevice = (os: string) => set('settings', aliceId, deviceField(deviceId), { kind: 'desktop', os });
    // Before and after sharing, so both what bob catches up on and what reaches him later are checked.
    await accepted(alice, [createList(list), set('list', list, 'title', 'Shared'), describeDevice('Linux')]);
    await server.db.transaction(async (tx) => {
      await writeServerOps(tx, aliceId, [
        { id: newId(), record: { type: 'grant', id: newId() }, meta: { kind: 'grant', userId: bobId, target: { kind: 'list', id: list }, role: 'editor' }, content: null },
      ], Date.now);
    });
    const latest = describeDevice('Windows');
    const rename = set('list', list, 'title', 'Ours');
    await accepted(alice, [latest, rename]);

    const feedOf = async (token: string): Promise<Operation[]> => {
      const ops: Operation[] = [];
      let after = 0;
      for (;;) {
        const response = await server.app.inject({ url: `/api/sync/pull?after=${String(after)}&limit=10`, headers: auth(token) });
        const page = response.json<PullPage>();
        for (const entry of page.entries) if (entry.kind === 'op') ops.push(entry.op);
        after = page.cursor;
        if (!page.more) return ops;
      }
    };
    expect((await feedOf(alice)).map((o) => o.id)).toContain(latest.id);
    const bobs = await feedOf(bob);
    expect(bobs.map((o) => o.id)).toContain(rename.id);
    expect(bobs.filter((o) => o.record.type === 'settings' && o.record.id !== bobId)).toEqual([]);
    expect(JSON.stringify(bobs)).not.toContain(deviceField(deviceId));
  });

  test('a setting value that is not valid is invalid, with its field error', async () => {
    const bad = set('settings', aliceId, 'theme', 'neon');
    expect(await push(alice, [bad])).toEqual([{ id: bad.id, status: 'rejected', code: 'invalid', errors: [{ field: 'theme', code: 'invalid' }] }]);
  });

  test('a metadata change on a settings record is invalid', async () => {
    const meta = op({ type: 'settings', id: aliceId }, { meta: { kind: 'createList' } });
    expect(await push(alice, [meta])).toEqual([{ id: meta.id, status: 'rejected', code: 'invalid', errors: [{ field: 'record.type', code: 'invalid' }] }]);
  });

  test('pushing without a session is 401', async () => {
    const response = await server.app.inject({ method: 'POST', url: '/api/sync/push', headers: protocol, payload: { ops: [] } });
    expect(response.statusCode).toBe(401);
  });

  test('a missing, malformed or other-major protocol version is 426, before the session check', async () => {
    for (const headers of [{}, { 'tdl-protocol': '1' }, { 'tdl-protocol': '2.0' }]) {
      const response = await server.app.inject({ method: 'POST', url: '/api/sync/push', headers, payload: { ops: [] } });
      expect(response.statusCode).toBe(426);
      expect(response.json()).toEqual({ code: 'protocol-mismatch' });
      expect(response.headers['tdl-protocol']).toBe('1.0');
    }
  });

  test('another minor version is accepted, and the reply carries the server\'s version', async () => {
    const response = await server.app.inject({ method: 'POST', url: '/api/sync/push', headers: { ...auth(alice), 'tdl-protocol': '1.7' }, payload: { ops: [] } });
    expect(response.statusCode).toBe(200);
    expect(response.headers['tdl-protocol']).toBe('1.0');
  });
});
