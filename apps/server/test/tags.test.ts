import { newId, type Id } from '@tdl/domain';
import { feedEntrySchema, pullPageSchema, tagIdsOf, type FeedEntry, type JsonValue, type Operation, type PushResult, type RecordRef, type Replica } from '@tdl/sync';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { feed, operations, taggings, tags } from '../src/db/schema.ts';
import { ok, settle, startServer, type Target, type TestServer, type User } from './acceptance/harness.ts';

type Change = Pick<Operation, 'meta' | 'content'>;
const change = (meta: Operation['meta']): Change => ({ meta, content: null });
const set = (field: string, value: JsonValue): Change => ({ meta: null, content: { field, value, replaces: null } });
const createTag = change({ kind: 'createTag' });
const deleteTag = change({ kind: 'deleteTag' });
const removeTagging = change({ kind: 'removeTagging' });
const createTagging = (taskId: Id, tagId: Id): Change => change({ kind: 'createTagging', taskId, tagId });

const recordOf = (entry: FeedEntry): RecordRef => (entry.kind === 'op' ? entry.op.record : entry.record);
/** What an entry is, in a word: the kind of metadata change, the content field, or `forget` or `purge`. */
const kindOf = (entry: FeedEntry): string => (entry.kind === 'op' ? (entry.op.meta?.kind ?? entry.op.content?.field ?? '') : entry.kind);
const isOfTags = (entry: FeedEntry): boolean => ['tag', 'tagging'].includes(recordOf(entry).type);

describe('tags on the server', () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startServer();
  });
  afterAll(async () => {
    await server.close();
  });

  /** Everything ever sent to the user, or everything after an entry. */
  async function feedOf(user: User, after = 0): Promise<FeedEntry[]> {
    const entries: FeedEntry[] = [];
    for (let cursor = after; ; ) {
      const page = pullPageSchema.parse((await server.request('GET', `/api/sync/pull?after=${String(cursor)}&limit=1000`, { token: user.token })).body);
      entries.push(...page.entries.map((raw) => feedEntrySchema.parse(raw)));
      if (!page.more) return entries;
      cursor = page.cursor;
    }
  }

  const lastEntryOf = async (user: User): Promise<number> => (await feedOf(user)).at(-1)?.id ?? 0;

  const accepted = async (user: User, record: RecordRef, what: Change): Promise<void> => {
    expect(await server.push(user, record, what)).toMatchObject({ status: 'accepted' });
  };

  /** What the server answers, less the operation's own ID: all that a refusal can tell. */
  const answer = async (user: User, record: RecordRef, what: Change): Promise<Omit<PushResult, 'id'>> => {
    const { id, ...rest } = await server.push(user, record, what);
    expect(id).toBeDefined();
    return rest;
  };
  const refused = (code: string) => ({ status: 'rejected', code });

  async function makeTag(user: User, title: string): Promise<Id> {
    const id = newId();
    await accepted(user, { type: 'tag', id }, createTag);
    await accepted(user, { type: 'tag', id }, set('title', title));
    return id;
  }

  async function makeTagging(user: User, taskId: Id, tagId: Id): Promise<Id> {
    const id = newId();
    await accepted(user, { type: 'tagging', id }, createTagging(taskId, tagId));
    return id;
  }

  async function makeTask(user: User, listId: Id = user.defaultListId): Promise<Id> {
    const id = newId();
    await accepted(user, { type: 'task', id }, change({ kind: 'createTask', listId }));
    return id;
  }

  async function makeList(user: User): Promise<Id> {
    const id = newId();
    await accepted(user, { type: 'list', id }, change({ kind: 'createList' }));
    return id;
  }

  /** Ends the grant on the target that gives `user` access. */
  async function unshare(owner: User, target: Target, user: User): Promise<void> {
    const grant = (await feedOf(owner)).flatMap((e) => (e.kind === 'op' && e.op.meta?.kind === 'grant' ? [{ id: e.op.record.id, ...e.op.meta }] : []))
      .findLast((g) => g.userId === user.userId && g.target.id === target.id);
    expect((await server.request('DELETE', `/api/grants/${grant?.id ?? ''}`, { token: owner.token })).status).toBe(204);
  }

  const tagRows = (id: Id) => server.db.select().from(tags).where(eq(tags.id, id));
  const taggingRows = (taskId: Id) => server.db.select().from(taggings).where(eq(taggings.taskId, taskId));
  const operationsOf = (ids: Id[]) => server.db.select({ recordId: operations.recordId }).from(operations).where(inArray(operations.recordId, ids));

  describe('pushing', () => {
    test("a tag is created, renamed and deleted, each reaching its owner's devices", async () => {
      const alice = await server.signUp('alice');
      const tag = await makeTag(alice, 'Phone');
      expect(await tagRows(tag)).toEqual([{ id: tag, ownerId: alice.userId }]);
      const phone = await server.device(alice);
      expect(phone.state().tags.get(tag)).toMatchObject({ title: 'Phone', ownerId: alice.userId });

      await accepted(alice, { type: 'tag', id: tag }, set('title', 'Calls'));
      await phone.sync();
      expect(phone.state().tags.get(tag)?.title).toBe('Calls');

      await accepted(alice, { type: 'tag', id: tag }, deleteTag);
      await phone.sync();
      expect(phone.state().tags.has(tag)).toBe(false);
      expect(await tagRows(tag)).toEqual([]);
    });

    test('a task is tagged and untagged', async () => {
      const alice = await server.signUp('alice');
      const [task, tag] = [await makeTask(alice), await makeTag(alice, 'Phone')];
      const tagging = await makeTagging(alice, task, tag);
      expect(await taggingRows(task)).toEqual([{ id: tagging, taskId: task, tagId: tag }]);
      const phone = await server.device(alice);
      expect(tagIdsOf(phone.state(), task)).toEqual(new Set([tag]));

      await accepted(alice, { type: 'tagging', id: tagging }, removeTagging);
      await phone.sync();
      expect(tagIdsOf(phone.state(), task)).toEqual(new Set());
      expect(await taggingRows(task)).toEqual([]);
    });

    test('the same tag on the same task twice is accepted, as two taggings', async () => {
      const alice = await server.signUp('alice');
      const [task, tag] = [await makeTask(alice), await makeTag(alice, 'Phone')];
      const both = [await makeTagging(alice, task, tag), await makeTagging(alice, task, tag)];
      expect((await taggingRows(task)).map((t) => t.id).sort()).toEqual(both.sort());
    });

    test("deleting a tag deletes its taggings, and no other tag's", async () => {
      const alice = await server.signUp('alice');
      const task = await makeTask(alice);
      const [phone, errands] = [await makeTag(alice, 'Phone'), await makeTag(alice, 'Errands')];
      await makeTagging(alice, task, phone);
      const kept = await makeTagging(alice, task, errands);
      await accepted(alice, { type: 'tag', id: phone }, deleteTag);
      expect((await taggingRows(task)).map((t) => t.id)).toEqual([kept]);
    });

    test('a tagging made offline on a task trashed meanwhile is accepted, as a subtask is', async () => {
      const alice = await server.signUp('alice');
      const [task, tag] = [await makeTask(alice), await makeTag(alice, 'Phone')];
      await accepted(alice, { type: 'task', id: task }, change({ kind: 'trash', replaces: null }));
      await makeTagging(alice, task, tag);
    });
  });

  describe('refusals', () => {
    test("another user's tag is answered exactly as an ID that never existed", async () => {
      const alice = await server.signUp('alice');
      const bob = await server.signUp('bob');
      const hidden = await makeTag(alice, 'Phone');
      const [own, viewed] = [await makeTask(bob), await makeTask(alice)];
      await server.share(alice, { kind: 'task', id: viewed }, bob, 'viewer');

      const attempts = (tag: Id): [RecordRef, Change][] => [
        [{ type: 'tag', id: tag }, set('title', 'Mine now')],
        [{ type: 'tag', id: tag }, set('title', '')],
        [{ type: 'tag', id: tag }, set('nonsense', 1)],
        [{ type: 'tag', id: tag }, deleteTag],
        [{ type: 'tagging', id: newId() }, createTagging(own, tag)],
        [{ type: 'tagging', id: newId() }, createTagging(viewed, tag)],
      ];
      const [forHidden, forNothing] = [attempts(hidden), attempts(newId())];
      for (const [i, [record, what]] of forHidden.entries()) {
        const [otherRecord, otherWhat] = forNothing[i] as [RecordRef, Change];
        const reply = await answer(bob, record, what);
        expect(reply).toEqual(refused('not-found'));
        expect(reply).toEqual(await answer(bob, otherRecord, otherWhat));
      }
      expect(await tagRows(hidden)).toHaveLength(1);
      expect(await taggingRows(own)).toEqual([]);
    });

    test("another user's tagging is answered as one that never existed, even on a task they own", async () => {
      const alice = await server.signUp('alice');
      const bob = await server.signUp('bob');
      const task = await makeTask(alice);
      await server.share(alice, { kind: 'task', id: task }, bob, 'editor');
      const tagging = await makeTagging(bob, task, await makeTag(bob, 'Phone'));
      const reply = await answer(alice, { type: 'tagging', id: tagging }, removeTagging);
      expect(reply).toEqual(refused('not-found'));
      expect(reply).toEqual(await answer(alice, { type: 'tagging', id: newId() }, removeTagging));
      expect(await taggingRows(task)).toHaveLength(1);
    });

    test("a viewer can't tag a task they can see, nor untag it; a task they can't see is not found", async () => {
      const alice = await server.signUp('alice');
      const bob = await server.signUp('bob');
      const task = await makeTask(alice);
      const target: Target = { kind: 'task', id: task };
      await server.share(alice, target, bob, 'editor');
      const tag = await makeTag(bob, 'Phone');
      const tagging = await makeTagging(bob, task, tag);
      await unshare(alice, target, bob);
      const untag = [{ type: 'tagging', id: tagging }, removeTagging] as const;
      expect(await answer(bob, ...untag)).toEqual(refused('not-found'));
      expect(await answer(bob, { type: 'tagging', id: newId() }, createTagging(task, tag))).toEqual(refused('not-found'));

      await server.share(alice, target, bob, 'viewer');
      expect(await answer(bob, ...untag)).toEqual(refused('forbidden'));
      expect(await answer(bob, { type: 'tagging', id: newId() }, createTagging(task, tag))).toEqual(refused('forbidden'));
    });

    test("an ID used before can't be created again, even once its tag or tagging is gone", async () => {
      const alice = await server.signUp('alice');
      const [task, tag, other] = [await makeTask(alice), await makeTag(alice, 'Phone'), await makeTag(alice, 'Errands')];
      const tagging = await makeTagging(alice, task, tag);
      const again = async () => [
        await answer(alice, { type: 'tag', id: tag }, createTag),
        await answer(alice, { type: 'tagging', id: tagging }, createTagging(task, other)),
      ];
      expect(await again()).toEqual([refused('forbidden'), refused('forbidden')]);
      await accepted(alice, { type: 'tagging', id: tagging }, removeTagging);
      await accepted(alice, { type: 'tag', id: tag }, deleteTag);
      expect(await again()).toEqual([refused('forbidden'), refused('forbidden')]);
    });

    test('a deleted tag, or one of its taggings, is not found', async () => {
      const alice = await server.signUp('alice');
      const [task, tag] = [await makeTask(alice), await makeTag(alice, 'Phone')];
      const tagging = await makeTagging(alice, task, tag);
      await accepted(alice, { type: 'tag', id: tag }, deleteTag);
      expect(await answer(alice, { type: 'tagging', id: newId() }, createTagging(task, tag))).toEqual(refused('not-found'));
      expect(await answer(alice, { type: 'tagging', id: tagging }, removeTagging)).toEqual(refused('not-found'));
      expect(await answer(alice, { type: 'tag', id: tag }, set('title', 'Calls'))).toEqual(refused('not-found'));
      expect(await answer(alice, { type: 'tag', id: tag }, deleteTag)).toEqual(refused('not-found'));
    });

    test("a record type that doesn't fit its change, and any content on a tagging, are invalid", async () => {
      const alice = await server.signUp('alice');
      const [task, tag] = [await makeTask(alice), await makeTag(alice, 'Phone')];
      const tagging = await makeTagging(alice, task, tag);
      const wrong: [RecordRef, Change][] = [
        [{ type: 'list', id: newId() }, createTag],
        [{ type: 'tagging', id: tagging }, deleteTag],
        [{ type: 'tag', id: newId() }, createTagging(task, tag)],
        [{ type: 'subtask', id: newId() }, createTagging(task, tag)],
        [{ type: 'tag', id: tag }, removeTagging],
        [{ type: 'tag', id: tag }, change({ kind: 'trash', replaces: null })],
        [{ type: 'tagging', id: tagging }, set('title', 'Phone')],
      ];
      for (const [record, what] of wrong) {
        expect(await answer(alice, record, what)).toEqual({ ...refused('invalid'), errors: [{ field: 'record.type', code: 'invalid' }] });
      }
    });

    test("a tag's content is validated as a list's is", async () => {
      const alice = await server.signUp('alice');
      const tag = await makeTag(alice, 'Phone');
      expect(await answer(alice, { type: 'tag', id: tag }, set('title', ' '))).toEqual({ ...refused('invalid'), errors: [{ field: 'title', code: 'required' }] });
      expect(await answer(alice, { type: 'tag', id: tag }, set('editorsCanShare', true))).toMatchObject(refused('invalid'));
    });
  });

  describe('nothing leaks', () => {
    /** What the user was ever sent of tags: `[]` for someone who has none. Read from the server's own rows too, whatever a pull would leave out. */
    async function sentOfTags(user: User): Promise<unknown[]> {
      const rows = await server.db
        .select()
        .from(feed)
        .where(and(eq(feed.userId, user.userId), inArray(feed.recordType, ['tag', 'tagging'])));
      return [...(await feedOf(user)).filter(isOfTags), ...rows];
    }

    test("a collaborator is never sent the owner's tags, whatever happens to the task", async () => {
      const alice = await server.signUp('alice');
      const bob = await server.signUp('bob');
      const [house, garden, attic] = [await makeList(alice), await makeList(alice), await makeList(alice)];
      const [task, linked] = [await makeTask(alice, house), await makeTask(alice, garden)];
      await accepted(alice, { type: 'link', id: newId() }, change({ kind: 'createLink', prerequisiteId: task, postrequisiteId: linked }));
      const [phone, errands, work] = [await makeTag(alice, 'Phone'), await makeTag(alice, 'Errands'), await makeTag(alice, 'Work')];
      const first = await makeTagging(alice, task, phone);
      const removedBefore = await makeTagging(alice, task, work);
      await accepted(alice, { type: 'tagging', id: removedBefore }, removeTagging);
      const ids = [phone, errands, work, first, removedBefore];
      const record: RecordRef = { type: 'task', id: task };

      const steps: [string, () => Promise<unknown>][] = [
        ['sharing the task', () => server.share(alice, { kind: 'task', id: task }, bob, 'editor')],
        ['sharing its list', () => server.share(alice, { kind: 'list', id: house }, bob, 'editor')],
        ['sharing a linked task', () => server.share(alice, { kind: 'list', id: garden }, bob, 'viewer')],
        ['tagging it more', async () => ids.push(await makeTagging(alice, task, errands), await makeTagging(alice, task, work))],
        ['renaming a tag', () => accepted(alice, { type: 'tag', id: phone }, set('title', 'Calls'))],
        ['moving it to another shared list', () => accepted(alice, record, change({ kind: 'moveTask', listId: garden, replaces: null }))],
        ['moving it to a list of her own', () => accepted(alice, record, change({ kind: 'moveTask', listId: attic, replaces: null }))],
        ['ending its share', () => unshare(alice, { kind: 'task', id: task }, bob)],
        ['moving it back', () => accepted(alice, record, change({ kind: 'moveTask', listId: house, replaces: null }))],
        ['removing a tag', () => accepted(alice, { type: 'tagging', id: first }, removeTagging)],
        ['deleting a tag', () => accepted(alice, { type: 'tag', id: errands }, deleteTag)],
        ['trashing it', () => accepted(alice, record, change({ kind: 'trash', replaces: null }))],
        ['ending the share of its list', () => unshare(alice, { kind: 'list', id: house }, bob)],
        ['sharing its list again', () => server.share(alice, { kind: 'list', id: house }, bob, 'viewer')],
        ['deleting it permanently', () => accepted(alice, record, change({ kind: 'deletePermanently' }))],
      ];
      const seenOfTask = new Set<string>();
      for (const [step, act] of steps) {
        await act();
        expect(await sentOfTags(bob), step).toEqual([]);
        const entries = await feedOf(bob);
        for (const entry of entries) if (recordOf(entry).id === task) seenOfTask.add(kindOf(entry));
        const everything = JSON.stringify(entries);
        expect(ids.filter((id) => everything.includes(id)), step).toEqual([]);
      }
      // He did follow the task all along.
      expect([...seenOfTask].sort()).toEqual(['createTask', 'forget', 'moveTask', 'purge', 'trash']);
    });

    test("the owner is never sent a collaborator's tags on their task", async () => {
      const alice = await server.signUp('alice');
      const bob = await server.signUp('bob');
      const [house, garden] = [await makeList(alice), await makeList(alice)];
      const task = await makeTask(alice, house);
      const target: Target = { kind: 'list', id: house };
      await server.share(alice, target, bob, 'editor');
      const [phone, errands] = [await makeTag(bob, 'Phone'), await makeTag(bob, 'Errands')];
      const [first, second] = [await makeTagging(bob, task, phone), await makeTagging(bob, task, errands)];
      const record: RecordRef = { type: 'task', id: task };

      const steps: [string, () => Promise<unknown>][] = [
        ['tagging it', () => Promise.resolve()],
        ['removing a tag', () => accepted(bob, { type: 'tagging', id: first }, removeTagging)],
        ['ending the share', () => unshare(alice, target, bob)],
        ['sharing again', () => server.share(alice, target, bob, 'editor')],
        ['moving the task away', () => accepted(alice, record, change({ kind: 'moveTask', listId: garden, replaces: null }))],
        ['moving it back', () => accepted(alice, record, change({ kind: 'moveTask', listId: house, replaces: null }))],
        ['deleting a tag', () => accepted(bob, { type: 'tag', id: errands }, deleteTag)],
        ['trashing it', () => accepted(bob, record, change({ kind: 'trash', replaces: null }))],
        ['deleting it permanently', () => accepted(alice, record, change({ kind: 'deletePermanently' }))],
      ];
      for (const [step, act] of steps) {
        await act();
        expect(await sentOfTags(alice), step).toEqual([]);
        const everything = JSON.stringify(await feedOf(alice));
        expect([phone, errands, first, second].filter((id) => everything.includes(id)), step).toEqual([]);
      }
    });

    test('two collaborators tagging the same task each get only their own tags', async () => {
      const [alice, bob, carol] = [await server.signUp('alice'), await server.signUp('bob'), await server.signUp('carol')];
      const task = await makeTask(alice);
      const mine = new Map<User, Id[]>();
      for (const user of [bob, carol]) {
        await server.share(alice, { kind: 'task', id: task }, user, 'editor');
        const tag = await makeTag(user, 'Phone');
        mine.set(user, [tag, await makeTagging(user, task, tag)]);
      }
      for (const user of [bob, carol]) {
        await unshare(alice, { kind: 'task', id: task }, user);
        await server.share(alice, { kind: 'task', id: task }, user, 'editor');
      }
      for (const [user, ids] of mine) expect(new Set((await feedOf(user)).filter(isOfTags).map((e) => recordOf(e).id))).toEqual(new Set(ids));
      expect(await sentOfTags(alice)).toEqual([]);
    });
  });

  describe('losing and regaining a tagged task', () => {
    /** Bob's device's tags on the task, by title. */
    const tagTitles = (replica: Replica, taskId: Id) => [...tagIdsOf(replica.state(), taskId)].map((id) => replica.state().tags.get(id)?.title);

    test.each(['the task is shared', 'its list is shared', 'it is moved between lists'] as const)(
      'the taggings are forgotten, then come back with their history: %s',
      async (how) => {
        const alice = await server.signUp('alice');
        const bob = await server.signUp('bob');
        const [house, attic] = [await makeList(alice), await makeList(alice)];
        const task = await makeTask(alice, house);
        const target: Target = how === 'the task is shared' ? { kind: 'task', id: task } : { kind: 'list', id: house };
        const move = (listId: Id) => accepted(alice, { type: 'task', id: task }, change({ kind: 'moveTask', listId, replaces: null }));
        const lose = () => (how === 'it is moved between lists' ? move(attic) : unshare(alice, target, bob));
        const regain = () => (how === 'it is moved between lists' ? move(house) : server.share(alice, target, bob, 'editor'));

        await server.share(alice, target, bob, 'editor');
        const [phone, errands, work] = [await makeTag(bob, 'Phone'), await makeTag(bob, 'Errands'), await makeTag(bob, 'Work')];
        const kept = await makeTagging(bob, task, phone);
        const removed = await makeTagging(bob, task, errands);
        await accepted(bob, { type: 'tagging', id: removed }, removeTagging);
        const orphaned = await makeTagging(bob, task, work);
        const device = await server.device(bob);
        expect(tagTitles(device, task).sort()).toEqual(['Phone', 'Work']);

        let cursor = await lastEntryOf(bob);
        await lose();
        const lost = await feedOf(bob, cursor);
        const forgotten = lost.filter((e) => e.kind === 'forget').map((e) => `${e.record.type} ${e.record.id}`);
        const forgottenTaggings = [kept, removed, orphaned].map((id) => `tagging ${id}`);
        expect(forgotten).toEqual(expect.arrayContaining(forgottenTaggings));
        expect(forgottenTaggings.every((entry) => forgotten.indexOf(entry) < forgotten.indexOf(`task ${task}`))).toBe(true);
        expect(lost.filter((e) => recordOf(e).type === 'tag')).toEqual([]);
        await device.sync();
        expect([device.state().tags.size, device.state().taggings.size, device.history(task).length]).toEqual([3, 0, 0]);

        // He deletes a tag meanwhile, and its taggings still come back, for the task's history.
        await accepted(bob, { type: 'tag', id: work }, deleteTag);
        cursor = await lastEntryOf(bob);
        await regain();
        const regained = (await feedOf(bob, cursor)).filter(isOfTags);
        expect(regained.map((e) => [recordOf(e).id, kindOf(e)])).toEqual([
          [kept, 'createTagging'],
          [removed, 'createTagging'],
          [removed, 'removeTagging'],
          [orphaned, 'createTagging'],
        ]);
        await device.sync();
        for (const replica of [device, await server.device(bob)]) {
          expect(tagTitles(replica, task)).toEqual(['Phone']);
          expect(replica.history(task).filter((e) => e.recordType === 'tag').map((e) => e.recordId)).toEqual([work]);
        }
      },
    );
  });

  test('permanently deleting a task deletes its taggings and their operations, removed ones too; the tags stay', async () => {
    const alice = await server.signUp('alice');
    const bob = await server.signUp('bob');
    const [task, other] = [await makeTask(alice), await makeTask(alice)];
    await server.share(alice, { kind: 'task', id: task }, bob, 'editor');
    const [phone, errands] = [await makeTag(alice, 'Phone'), await makeTag(alice, 'Errands')];
    const [bobs, elsewhere] = [await makeTag(bob, 'Mine'), await makeTagging(alice, other, phone)];
    const gone = [await makeTagging(alice, task, phone), await makeTagging(alice, task, errands), await makeTagging(bob, task, bobs)];
    await accepted(alice, { type: 'tagging', id: gone[0] as Id }, removeTagging);
    await accepted(alice, { type: 'tag', id: errands }, deleteTag);
    const devices = [await server.device(alice), await server.device(bob)];

    await accepted(alice, { type: 'task', id: task }, change({ kind: 'trash', replaces: null }));
    await accepted(alice, { type: 'task', id: task }, change({ kind: 'deletePermanently' }));

    expect(await taggingRows(task)).toEqual([]);
    expect(await operationsOf(gone)).toEqual([]);
    expect(await server.db.select().from(feed).where(inArray(feed.recordId, gone))).toEqual([]);
    expect(await taggingRows(other)).toHaveLength(1);
    expect(await operationsOf([elsewhere])).toHaveLength(1);
    expect([await tagRows(phone), await tagRows(bobs)].flat()).toHaveLength(2);
    expect(await operationsOf([errands])).toHaveLength(3);
    await settle(...devices);
    expect(devices.map((d) => [...d.state().tags.values()].map((t) => t.title))).toEqual([['Phone'], ['Mine']]);
    expect(devices.map((d) => d.state().taggings.size + d.state().trash.taggings.size)).toEqual([1, 0]);
  });

  test("a device's own edits to tags reach its user's other devices, and refusals of a deleted tag are listed", async () => {
    const alice = await server.signUp('alice');
    const [phone, laptop] = [await server.device(alice), await server.device(alice)];
    const task = ok(await phone.createTask(alice.defaultListId, 'Call mum'));
    const tag = ok(await phone.createTag({ title: 'Phone', icon: 'tag' }));
    ok(await phone.addTag(task, tag));
    await settle(phone, laptop);
    expect(tagIdsOf(laptop.state(), task)).toEqual(new Set([tag]));

    // Both change the tag before either hears of the other.
    ok(await phone.deleteTag(tag));
    ok(await laptop.setTagField(tag, 'title', 'Calls'));
    ok(await laptop.removeTag(task, tag));
    await phone.sync();
    await settle(phone, laptop);
    expect(laptop.state().tags.size + laptop.state().taggings.size).toBe(0);
    expect(laptop.rejected().map((r) => [r.op.record.type, r.code])).toEqual([['tag', 'not-found']]);
    expect(phone.rejected()).toEqual([]);
  });
});
