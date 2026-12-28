import { newId, TRASH_DAYS, type Id } from '@tdl/domain';
import { MemoryStore, type Operation, type PushResult } from '@tdl/sync';
import { and, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { buildApp } from '../src/app.ts';
import { CHUNK } from '../src/db/chunks.ts';
import { feed, grants, links, lists, operations, subtasks, taggings, tasks, user } from '../src/db/schema.ts';
import { purgeRecord } from '../src/sync/purge.ts';
import { Network, ok, settle, startServer, type TestServer, type User } from './acceptance/harness.ts';
import { testConfig, testDb } from './db.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

/** An HLC at `ms` since the epoch. */
const hlcAt = (ms: number): string => `${String(ms).padStart(15, '0')}:000000:purge-test`;

const deleteOp = { meta: { kind: 'deletePermanently' }, content: null } as const;
const trashOp = { meta: { kind: 'trash', replaces: null }, content: null } as const;

describe('permanent deletion on the server', () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startServer();
  });
  afterAll(async () => {
    await server.close();
  });

  /** Alice's House, shared with bob as an editor: "A" before "B", and a subtask "Brush" on "A". */
  async function house() {
    const alice = await server.signUp('alice');
    const bob = await server.signUp('bob');
    const phone = await server.device(alice);
    const houseId = ok(await phone.createList('House'));
    const a = ok(await phone.createTask(houseId, 'A'));
    const b = ok(await phone.createTask(houseId, 'B'));
    const link = await phone.addLink(a, b);
    if (!link.ok) expect.fail('link refused');
    const subtask = await phone.addSubtask(a, 'Brush');
    if (!subtask.ok) expect.fail('subtask refused');
    await settle(phone);
    await server.share(alice, { kind: 'list', id: houseId }, bob, 'editor');
    return { alice, bob, phone, houseId, a, b, linkId: link.id, subtaskId: subtask.id };
  }

  const operationsOf = (ids: Id[]) => server.db.select().from(operations).where(inArray(operations.recordId, ids));

  const purgeRowsFor = async (recordId: Id): Promise<Id[]> =>
    (await server.db.select({ userId: feed.userId }).from(feed).where(and(eq(feed.kind, 'purge'), eq(feed.recordId, recordId)))).map((r) => r.userId).sort();

  /** Pushes one operation with the given HLC, straight to the server. */
  async function pushAt(user: User, record: Operation['record'], change: Pick<Operation, 'meta' | 'content'>, hlc: string): Promise<PushResult> {
    const op: Operation = { id: newId(), action: newId(), hlc, record, ...change };
    const reply = await server.request('POST', '/api/sync/push', { token: user.token, body: { ops: [op] } });
    expect(reply.status).toBe(200);
    const [result] = (reply.body as { results: PushResult[] }).results;
    if (result === undefined) throw new Error('no push result');
    return result;
  }

  test("purgeRecord deletes the task's rows and its and its subtasks' operations, keeps its link's operations, and sends purge to everyone who saw it", async () => {
    const w = await house();
    ok(await w.phone.trashTask(w.a));
    await settle(w.phone);

    await server.feedTransaction((tx) => purgeRecord(tx, { type: 'task', id: w.a }));

    expect(await operationsOf([w.a, w.subtaskId])).toEqual([]);
    expect((await operationsOf([w.linkId])).map((op) => (op.meta as { kind?: string } | null)?.kind)).toContain('createLink');
    expect(await purgeRowsFor(w.a)).toEqual([w.alice.userId, w.bob.userId].sort());
    expect(await server.db.select().from(tasks).where(eq(tasks.id, w.a))).toEqual([]);
    expect(await server.db.select().from(links).where(eq(links.id, w.linkId))).toEqual([]);
    expect(await server.db.select().from(subtasks).where(eq(subtasks.id, w.subtaskId))).toEqual([]);
    // Every feed row that names an operation still has it.
    const orphans = await server.db
      .select({ id: feed.id })
      .from(feed)
      .leftJoin(operations, eq(operations.seq, feed.opSeq))
      .where(and(isNotNull(feed.opSeq), isNull(operations.seq)));
    expect(orphans).toEqual([]);
  });

  test('pulling after a purge works, for new devices and old ones', async () => {
    const w = await house();
    const bobPhone = await server.device(w.bob);
    ok(await w.phone.trashTask(w.a));
    ok(await w.phone.deletePermanently({ type: 'task', id: w.a }));
    await settle(w.phone, bobPhone);
    expect(w.phone.rejected()).toEqual([]);

    for (const replica of [w.phone, bobPhone, await server.device(w.alice), await server.device(w.bob)]) {
      expect(replica.status()).toBe('ok');
      const state = replica.state();
      expect(state.tasks.has(w.a) || state.trash.tasks.has(w.a)).toBe(false);
      expect([...state.tasks.values()].map((t) => t.title)).toEqual(['B']);
      expect(state.links.size + state.subtasks.size).toBe(0);
    }
  });

  test('purgeExpired purges an item 30 days after it was trashed, not a minute before', async () => {
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const milk = ok(await phone.createTask(alice.defaultListId, 'Buy milk'));
    await settle(phone);
    const trashedAt = Date.parse('2026-11-01T09:00:00Z');
    expect(await pushAt(alice, { type: 'task', id: milk }, trashOp, hlcAt(trashedAt))).toMatchObject({ status: 'accepted' });

    expect(await server.purgeExpired(new Date(trashedAt + TRASH_DAYS * DAY_MS - 60_000))).toBe(0);
    expect(await server.db.select({ id: tasks.id }).from(tasks).where(eq(tasks.id, milk))).toHaveLength(1);
    expect(await server.purgeExpired(new Date(trashedAt + TRASH_DAYS * DAY_MS))).toBe(1);
    expect(await server.db.select({ id: tasks.id }).from(tasks).where(eq(tasks.id, milk))).toEqual([]);
    await settle(phone);
    expect(phone.state().trash.tasks.has(milk)).toBe(false);
  });

  test('purgeExpired purges a trashed list as one item, with every task in it', async () => {
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const garden = ok(await phone.createList('Garden'));
    const weed = ok(await phone.createTask(garden, 'Weed'));
    const mow = ok(await phone.createTask(garden, 'Mow'));
    await settle(phone);
    const trashedAt = Date.parse('2026-10-01T09:00:00Z');
    expect(await pushAt(alice, { type: 'task', id: weed }, trashOp, hlcAt(trashedAt))).toMatchObject({ status: 'accepted' });
    expect(await pushAt(alice, { type: 'list', id: garden }, trashOp, hlcAt(trashedAt + 1))).toMatchObject({ status: 'accepted' });

    expect(await server.purgeExpired(new Date(trashedAt + TRASH_DAYS * DAY_MS + 1))).toBe(1);
    expect(await server.db.select().from(lists).where(eq(lists.id, garden))).toEqual([]);
    expect(await server.db.select().from(tasks).where(inArray(tasks.id, [weed, mow]))).toEqual([]);
    expect(await purgeRowsFor(mow)).toEqual([alice.userId]);
    await settle(phone);
    expect(phone.state().trash.lists.size + phone.state().trash.tasks.size).toBe(0);
  });

  test("a purged list's link between two of its tasks leaves no operation behind, on the server or on devices", async () => {
    const alice = await server.signUp('alice');
    const store = new MemoryStore();
    const phone = await server.device(alice, { store });
    const shed = ok(await phone.createList('Shed'));
    const a = ok(await phone.createTask(shed, 'A'));
    const b = ok(await phone.createTask(shed, 'B'));
    const link = await phone.addLink(a, b);
    if (!link.ok) expect.fail('link refused');
    ok(await phone.setLinkField(link.id, 'reason', 'Paint dries first'));
    ok(await phone.trashList(shed));
    ok(await phone.deletePermanently({ type: 'list', id: shed }));
    await settle(phone);

    expect(await operationsOf([link.id])).toEqual([]);
    expect(await server.db.select().from(feed).where(eq(feed.recordId, link.id))).toEqual([]);
    expect((await store.load())?.confirmed.some((op) => op.record.id === link.id)).toBe(false);
  });

  test('a task trashed on its own in a trashed list waits for its list, and goes with it', async () => {
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const loft = ok(await phone.createList('Loft'));
    const box = ok(await phone.createTask(loft, 'Box'));
    await settle(phone);
    const listTrashedAt = Date.parse('2026-09-01T09:00:00Z');
    const taskTrashedAt = listTrashedAt - 30 * DAY_MS;
    expect(await pushAt(alice, { type: 'task', id: box }, trashOp, hlcAt(taskTrashedAt))).toMatchObject({ status: 'accepted' });
    expect(await pushAt(alice, { type: 'list', id: loft }, trashOp, hlcAt(listTrashedAt))).toMatchObject({ status: 'accepted' });

    // The task's own 31 days are up, its list's 1 day isn't: nothing goes.
    expect(await server.purgeExpired(new Date(listTrashedAt + DAY_MS))).toBe(0);
    expect(await server.db.select({ id: tasks.id }).from(tasks).where(eq(tasks.id, box))).toHaveLength(1);
    expect(await server.purgeExpired(new Date(listTrashedAt + TRASH_DAYS * DAY_MS))).toBe(1);
    expect(await server.db.select({ id: tasks.id }).from(tasks).where(eq(tasks.id, box))).toEqual([]);
  });

  test('a task deleted permanently while a collaborator who saw both ends of its link was offline: link gone, history kept, nothing else left', async () => {
    const w = await house();
    const carol = await server.signUp('carol');
    await server.share(w.alice, { kind: 'list', id: w.houseId }, carol, 'editor');
    const network = new Network();
    const store = new MemoryStore();
    const carolPhone = await server.device(carol, { network, store });
    expect(carolPhone.state().links.size).toBe(1);

    network.online = false;
    ok(await carolPhone.setTaskField(w.a, 'title', 'A, done properly'));
    ok(await w.phone.trashTask(w.a));
    ok(await w.phone.deletePermanently({ type: 'task', id: w.a }));
    await settle(w.phone);

    network.online = true;
    await settle(carolPhone);

    const state = carolPhone.state();
    expect(state.tasks.has(w.a) || state.trash.tasks.has(w.a)).toBe(false);
    expect(state.links.size + state.trash.links.size).toBe(0);
    expect(state.subtasks.size + state.trash.subtasks.size).toBe(0);
    expect(carolPhone.history(w.b).filter((e) => e.recordType === 'link').map((e) => e.change)).toContainEqual({
      kind: 'createLink',
      prerequisiteId: w.a,
      postrequisiteId: w.b,
    });
    const stored = await store.load();
    expect(stored?.confirmed.some((op) => op.record.id === w.a || op.record.id === w.subtaskId)).toBe(false);
    // Only her own refused edit is left, for the "couldn't sync" view.
    expect(carolPhone.rejected().map((r) => [r.op.record.id, r.code])).toEqual([[w.a, 'not-found']]);
  });

  test("a grant on a purged task is gone from the grantee's device and the server", async () => {
    const alice = await server.signUp('alice');
    const dave = await server.signUp('dave');
    const phone = await server.device(alice);
    const milk = ok(await phone.createTask(alice.defaultListId, 'Buy milk'));
    await settle(phone);
    await server.share(alice, { kind: 'task', id: milk }, dave, 'editor');
    const davePhone = await server.device(dave);
    expect(davePhone.state().grants.size).toBe(1);

    ok(await phone.trashTask(milk));
    ok(await phone.deletePermanently({ type: 'task', id: milk }));
    await settle(phone, davePhone);

    for (const replica of [phone, davePhone, await server.device(dave)]) {
      expect(replica.state().grants.size).toBe(0);
      expect(replica.state().trash.tasks.has(milk)).toBe(false);
    }
    expect(await server.db.select().from(grants).where(eq(grants.targetId, milk))).toEqual([]);
  });

  describe('of a great many records', () => {
    // The rows are written straight to the database: pushing this many operations would take minutes.

    /** Alice's list with `count` tasks, in the database. */
    async function listOfTasks(count: number) {
      const alice = await server.signUp('alice');
      const list = newId();
      expect(await server.push(alice, { type: 'list', id: list }, { meta: { kind: 'createList' }, content: null })).toMatchObject({ status: 'accepted' });
      await server.db.execute(sql`insert into tasks (id, list_id, list_hlc) select uuidv7(), ${list}, ${hlcAt(0)} from generate_series(1, ${count}::int)`);
      await server.db.execute(sql`
        insert into operations (id, action, hlc, record_type, record_id, meta, author_id)
        select uuidv7(), uuidv7(), ${hlcAt(0)}, 'task', id, jsonb_build_object('kind', 'createTask', 'listId', list_id), ${alice.userId} from tasks where list_id = ${list}`);
      return { alice, list };
    }

    const countOf = async (type: string): Promise<number> => server.db.$count(operations, eq(operations.recordType, type));

    /** The statements `work` sends that name more records than a chunk has. */
    async function oversized(work: () => Promise<unknown>): Promise<{ text: string; size: number }[]> {
      const query = vi.spyOn(pg.Client.prototype, 'query');
      try {
        await work();
        const sent = (query.mock.calls as unknown[][]).map(([config, values]) => ({
          text: (typeof config === 'string' ? config : ((config as { text?: string }).text ?? '')).slice(0, 80),
          size: Array.isArray(values) ? values.length : 0,
        }));
        expect(sent.some(({ size }) => size >= CHUNK)).toBe(true); // They were seen.
        // A link's two ends name a chunk twice. The feed's inserts bind up to six values a row.
        return sent.filter(({ text, size }) => size > CHUNK * (text.startsWith('insert') ? 6 : 2) + 10);
      } finally {
        query.mockRestore();
      }
    }

    test('a task with 66,000 taggings goes, past the 65,535 parameters Postgres takes in a statement', async () => {
      const { alice, list } = await listOfTasks(1);
      const tag = newId();
      expect(await server.push(alice, { type: 'tag', id: tag }, { meta: { kind: 'createTag' }, content: null })).toMatchObject({ status: 'accepted' });
      const [task] = await server.db.select({ id: tasks.id }).from(tasks).where(eq(tasks.listId, list));
      if (task === undefined) expect.fail('no task');
      const before = await countOf('tagging');
      await server.db.execute(sql`insert into taggings (id, task_id, tag_id) select uuidv7(), ${task.id}, ${tag} from generate_series(1, 66000)`);
      await server.db.execute(sql`
        insert into operations (id, action, hlc, record_type, record_id, meta, author_id)
        select uuidv7(), uuidv7(), ${hlcAt(0)}, 'tagging', id, jsonb_build_object('kind', 'createTagging', 'taskId', task_id, 'tagId', tag_id), ${alice.userId}
        from taggings where task_id = ${task.id}`);

      await server.feedTransaction((tx) => purgeRecord(tx, { type: 'list', id: list }));

      expect(await countOf('tagging')).toBe(before);
      expect(await server.db.$count(taggings, eq(taggings.taskId, task.id))).toBe(0);
      expect(await operationsOf([list, task.id])).toEqual([]);
      expect(await purgeRowsFor(list)).toEqual([alice.userId]);
    });

    // Every other statement of a purge, checked by its size: enough tasks to reach the limit would take minutes.
    test('no statement grows with the number of tasks, subtasks and links', async () => {
      const { alice, list } = await listOfTasks(2500);
      const author = sql`${alice.userId}`;
      await server.db.execute(sql`insert into subtasks (id, task_id) select uuidv7(), id from tasks where list_id = ${list}`);
      await server.db.execute(sql`
        insert into links (id, prerequisite_id, postrequisite_id)
        select uuidv7(), id, next from (select id, lead(id) over (order by id) as next from tasks where list_id = ${list}) t where next is not null`);
      await server.db.execute(sql`
        insert into operations (id, action, hlc, record_type, record_id, meta, author_id)
        select uuidv7(), uuidv7(), ${hlcAt(0)}, 'subtask', s.id, jsonb_build_object('kind', 'createSubtask', 'taskId', task_id), ${author}
        from subtasks s join tasks t on t.id = task_id where t.list_id = ${list}`);
      await server.db.execute(sql`
        insert into operations (id, action, hlc, record_type, record_id, meta, author_id)
        select uuidv7(), uuidv7(), ${hlcAt(0)}, 'link', l.id, jsonb_build_object('kind', 'createLink', 'prerequisiteId', prerequisite_id, 'postrequisiteId', postrequisite_id), ${author}
        from links l join tasks t on t.id = prerequisite_id where t.list_id = ${list}`);
      const linkOperations = await countOf('link');

      expect(await oversized(() => server.feedTransaction((tx) => purgeRecord(tx, { type: 'list', id: list })))).toEqual([]);
      expect(await server.db.$count(tasks, eq(tasks.listId, list))).toBe(0);
      expect(await countOf('link')).toBe(linkOperations - 2499);
    });

    test('no statement grows with the number of grants', async () => {
      const { list } = await listOfTasks(1);
      const bob = await server.signUp('bob');
      await server.db.execute(sql`insert into grants (id, user_id, target_kind, target_id, role) select uuidv7(), ${bob.userId}, 'list', ${list}, 'viewer' from generate_series(1, 2500)`);
      expect(await oversized(() => server.feedTransaction((tx) => purgeRecord(tx, { type: 'list', id: list })))).toEqual([]);
      expect(await server.db.$count(grants, eq(grants.targetId, list))).toBe(0);
    });
  });

  test('deletePermanently: only trashed items, not a task in a trashed list, with the right to delete', async () => {
    const w = await house();
    const carol = await server.signUp('carol');
    await server.share(w.alice, { kind: 'list', id: w.houseId }, carol, 'viewer');
    const a = { type: 'task', id: w.a } as const;
    const houseList = { type: 'list', id: w.houseId } as const;

    expect(await server.push(w.alice, a, deleteOp)).toMatchObject({ status: 'rejected', code: 'invalid' });
    ok(await w.phone.trashTask(w.a));
    await settle(w.phone);
    expect(await server.push(carol, a, deleteOp)).toMatchObject({ status: 'rejected', code: 'forbidden' });
    expect(await server.push(await server.signUp('eve'), a, deleteOp)).toMatchObject({ status: 'rejected', code: 'not-found' });

    ok(await w.phone.trashList(w.houseId));
    await settle(w.phone);
    expect(await server.push(w.alice, a, deleteOp)).toMatchObject({ status: 'rejected', code: 'invalid' });
    expect(await server.push(w.bob, houseList, deleteOp)).toMatchObject({ status: 'rejected', code: 'forbidden' });
    expect(await server.push(w.alice, houseList, deleteOp)).toMatchObject({ status: 'accepted' });
    expect(await server.db.select().from(tasks).where(inArray(tasks.id, [w.a, w.b]))).toEqual([]);
    // Gone: another deletion finds nothing.
    expect(await server.push(w.alice, houseList, deleteOp)).toMatchObject({ status: 'rejected', code: 'not-found' });
  });
});

describe('the purge job', () => {
  /** A fresh database holding one task, trashed `days` days before the returned `now`. */
  async function withTrashedTask(days: number) {
    const database = await testDb();
    const userId = newId();
    const listId = newId();
    const taskId = newId();
    const now = Date.parse('2026-12-24T12:00:00Z');
    await database.db.insert(user).values({ id: userId, name: 'alice', email: `${userId}@example.com`, givenName: 'Alice', familyName: 'Example' });
    await database.db.insert(lists).values({ id: listId, ownerId: userId });
    await database.db.insert(tasks).values({ id: taskId, listId, listHlc: hlcAt(now - days * DAY_MS), trashedAt: new Date(now - days * DAY_MS), trashedBy: userId, trashHlc: hlcAt(now - days * DAY_MS) });
    const remaining = async () => (await database.db.select({ id: tasks.id }).from(tasks).where(eq(tasks.id, taskId))).length;
    return { database, now, remaining };
  }

  test('runs once at start, and closing the app waits for it', async () => {
    const { database, now, remaining } = await withTrashedTask(TRASH_DAYS);
    try {
      const app = await buildApp(testConfig(database.url), { db: database.db, now: () => now });
      await app.close();
      expect(await remaining()).toBe(0);
    } finally {
      await database.close();
    }
  });

  test('is off with purgeIntervalMs null', async () => {
    const { database, now, remaining } = await withTrashedTask(TRASH_DAYS + 1);
    try {
      const app = await buildApp(testConfig(database.url), { db: database.db, now: () => now, purgeIntervalMs: null });
      await app.close();
      expect(await remaining()).toBe(1);
    } finally {
      await database.close();
    }
  });
});
