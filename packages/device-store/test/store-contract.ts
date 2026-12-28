import type { FeedOp, Operation, RecordRef, RejectedOp, ReplicaStore } from '@tdl/sync';
import { describe, expect, test } from 'vitest';

let counter = 0;

const operation = (record: RecordRef, meta: Operation['meta'], content: Operation['content'] = null): Operation => {
  counter += 1;
  return { id: `op-${String(counter)}`, action: `action-${String(counter)}`, hlc: `${String(counter).padStart(15, '0')}:000000:a`, record, meta, content };
};

const confirmed = (op: Operation, seq: number): FeedOp => ({ ...op, seq, authorId: 'author' });

export const ops = {
  createList: (id: string): Operation => operation({ type: 'list', id }, { kind: 'createList' }),
  createTask: (id: string, listId: string): Operation => operation({ type: 'task', id }, { kind: 'createTask', listId }),
  createLink: (id: string, prerequisiteId: string, postrequisiteId: string): Operation =>
    operation({ type: 'link', id }, { kind: 'createLink', prerequisiteId, postrequisiteId }),
  createSubtask: (id: string, taskId: string): Operation => operation({ type: 'subtask', id }, { kind: 'createSubtask', taskId }),
  removeSubtask: (id: string): Operation => operation({ type: 'subtask', id }, { kind: 'removeSubtask' }),
  createTag: (id: string): Operation => operation({ type: 'tag', id }, { kind: 'createTag' }),
  createTagging: (id: string, taskId: string, tagId: string): Operation =>
    operation({ type: 'tagging', id }, { kind: 'createTagging', taskId, tagId }),
  removeTagging: (id: string): Operation => operation({ type: 'tagging', id }, { kind: 'removeTagging' }),
  setTitle: (type: RecordRef['type'], id: string, title: string): Operation =>
    operation({ type, id }, null, { field: 'title', value: title, replaces: null }),
  confirmed,
};

/** The behavior every ReplicaStore shares; `make` returns a fresh, empty store. */
export function describeReplicaStore(name: string, make: () => Promise<ReplicaStore>): void {
  describe(`${name} (ReplicaStore contract)`, () => {
    const initialized = async (): Promise<ReplicaStore> => {
      const store = await make();
      await store.init('user-1', 'device-1');
      return store;
    };

    test('load is null before init', async () => {
      const store = await make();
      expect(await store.load()).toBeNull();
    });

    test('init starts an empty replica for the user and device', async () => {
      const store = await initialized();
      expect(await store.load()).toEqual({
        userId: 'user-1',
        deviceId: 'device-1',
        cursor: 0,
        confirmed: [],
        pending: [],
        rejected: [],
        unknown: [],
        held: null,
      });
    });

    test('init replaces anything stored', async () => {
      const store = await initialized();
      await store.appendConfirmed([confirmed(ops.createList('a'), 1)], 1);
      await store.putPending([ops.createList('b')]);
      await store.init('user-2', 'device-2');
      expect(await store.load()).toMatchObject({ userId: 'user-2', deviceId: 'device-2', cursor: 0, confirmed: [], pending: [] });
    });

    test('appendConfirmed skips IDs already stored and sets the cursor', async () => {
      const store = await initialized();
      const first = confirmed(ops.createList('a'), 1);
      const second = confirmed(ops.setTitle('list', 'a', 'Home'), 2);
      await store.appendConfirmed([first], 1);
      await store.appendConfirmed([first, second], 2);
      await store.appendConfirmed([], 3);
      const loaded = await store.load();
      expect(loaded?.confirmed).toEqual([first, second]);
      expect(loaded?.cursor).toBe(3);
    });

    test("forget drops the record's operations and its links'", async () => {
      const store = await initialized();
      const list = confirmed(ops.createList('l'), 1);
      const task = confirmed(ops.createTask('t', 'l'), 2);
      const other = confirmed(ops.createTask('u', 'l'), 3);
      const link = confirmed(ops.createLink('k', 't', 'u'), 4);
      const linkTitle = confirmed(ops.setTitle('link', 'k', 'because'), 5);
      const title = confirmed(ops.setTitle('task', 't', 'Paint'), 6);
      await store.appendConfirmed([list, task, other, link, linkTitle, title], 6);
      await store.forget({ type: 'task', id: 't' }, 7);
      const loaded = await store.load();
      expect(loaded?.confirmed).toEqual([list, other]);
      expect(loaded?.cursor).toBe(7);
    });

    test("forget of a task drops its subtasks' operations, removed subtasks' too", async () => {
      const store = await initialized();
      const task = confirmed(ops.createTask('t', 'l'), 1);
      const other = confirmed(ops.createTask('u', 'l'), 2);
      const subtask = confirmed(ops.createSubtask('s', 't'), 3);
      const subtaskTitle = confirmed(ops.setTitle('subtask', 's', 'Toothbrush'), 4);
      const removed = confirmed(ops.createSubtask('r', 't'), 5);
      const removal = confirmed(ops.removeSubtask('r'), 6);
      const otherSubtask = confirmed(ops.createSubtask('v', 'u'), 7);
      await store.appendConfirmed([task, other, subtask, subtaskTitle, removed, removal, otherSubtask], 7);
      await store.forget({ type: 'task', id: 't' }, 8);
      expect((await store.load())?.confirmed).toEqual([other, otherSubtask]);
    });

    test("forget of a subtask drops only that subtask's operations", async () => {
      const store = await initialized();
      const task = confirmed(ops.createTask('t', 'l'), 1);
      const subtask = confirmed(ops.createSubtask('s', 't'), 2);
      const subtaskTitle = confirmed(ops.setTitle('subtask', 's', 'Toothbrush'), 3);
      const sibling = confirmed(ops.createSubtask('r', 't'), 4);
      await store.appendConfirmed([task, subtask, subtaskTitle, sibling], 4);
      await store.forget({ type: 'subtask', id: 's' }, 5);
      expect((await store.load())?.confirmed).toEqual([task, sibling]);
    });

    test("purge of a task drops its operations and its subtasks', and keeps its links'", async () => {
      const store = await initialized();
      const list = confirmed(ops.createList('l'), 1);
      const task = confirmed(ops.createTask('t', 'l'), 2);
      const other = confirmed(ops.createTask('u', 'l'), 3);
      const link = confirmed(ops.createLink('k', 't', 'u'), 4);
      const linkTitle = confirmed(ops.setTitle('link', 'k', 'because'), 5);
      const subtask = confirmed(ops.createSubtask('s', 't'), 6);
      const subtaskTitle = confirmed(ops.setTitle('subtask', 's', 'Toothbrush'), 7);
      const title = confirmed(ops.setTitle('task', 't', 'Paint'), 8);
      await store.appendConfirmed([list, task, other, link, linkTitle, subtask, subtaskTitle, title], 8);
      await store.purge({ type: 'task', id: 't' }, 9);
      const loaded = await store.load();
      expect(loaded?.confirmed).toEqual([list, other, link, linkTitle]);
      expect(loaded?.cursor).toBe(9);
    });

    test.each(['forget', 'purge'] as const)("%s of a task drops its taggings' operations, removed ones' too, and keeps the tag", async (how) => {
      const store = await initialized();
      const task = confirmed(ops.createTask('t', 'l'), 1);
      const other = confirmed(ops.createTask('u', 'l'), 2);
      const tag = confirmed(ops.createTag('phone'), 3);
      const tagTitle = confirmed(ops.setTitle('tag', 'phone', 'Phone'), 4);
      const tagging = confirmed(ops.createTagging('g', 't', 'phone'), 5);
      const removed = confirmed(ops.createTagging('r', 't', 'phone'), 6);
      const removal = confirmed(ops.removeTagging('r'), 7);
      const otherTagging = confirmed(ops.createTagging('v', 'u', 'phone'), 8);
      await store.appendConfirmed([task, other, tag, tagTitle, tagging, removed, removal, otherTagging], 8);
      await store[how]({ type: 'task', id: 't' }, 9);
      expect((await store.load())?.confirmed).toEqual([other, tag, tagTitle, otherTagging]);
    });

    test("purge drops a link's operations once neither of its ends is left", async () => {
      const store = await initialized();
      const list = confirmed(ops.createList('l'), 1);
      const task = confirmed(ops.createTask('t', 'l'), 2);
      const other = confirmed(ops.createTask('u', 'l'), 3);
      const link = confirmed(ops.createLink('k', 't', 'u'), 4);
      const linkTitle = confirmed(ops.setTitle('link', 'k', 'because'), 5);
      await store.appendConfirmed([list, task, other, link, linkTitle], 5);
      await store.purge({ type: 'task', id: 'u' }, 6);
      expect((await store.load())?.confirmed).toEqual([list, task, link, linkTitle]);
      await store.purge({ type: 'task', id: 't' }, 7);
      expect((await store.load())?.confirmed).toEqual([list]);
    });

    test("purge of a list drops only the list's own operations", async () => {
      const store = await initialized();
      const list = confirmed(ops.createList('l'), 1);
      const listTitle = confirmed(ops.setTitle('list', 'l', 'House'), 2);
      const task = confirmed(ops.createTask('t', 'l'), 3);
      await store.appendConfirmed([list, listTitle, task], 3);
      await store.purge({ type: 'list', id: 'l' }, 4);
      expect((await store.load())?.confirmed).toEqual([task]);
    });

    test('pending operations come back in the order they were made', async () => {
      const store = await initialized();
      const made = [ops.createList('c'), ops.createList('a'), ops.createList('b')];
      await store.putPending(made.slice(0, 2));
      await store.putPending(made.slice(2));
      await store.putPending([]);
      expect((await store.load())?.pending).toEqual(made);
    });

    test('removePending removes one pending operation', async () => {
      const store = await initialized();
      const [a, b, c] = [ops.createList('a'), ops.createList('b'), ops.createList('c')];
      await store.putPending([a, b, c]);
      await store.removePending(b.id);
      expect((await store.load())?.pending).toEqual([a, c]);
    });

    test('rejected operations round-trip, including errors', async () => {
      const store = await initialized();
      const withErrors: RejectedOp = {
        op: ops.setTitle('list', 'a', ''),
        code: 'invalid',
        errors: [{ field: 'title', code: 'required' }],
        at: '2026-11-13T10:00:00.000Z',
      };
      const without: RejectedOp = { op: ops.createTask('t', 'gone'), code: 'not-found', at: '2026-11-13T10:01:00.000Z' };
      await store.putRejected(withErrors);
      await store.putRejected(without);
      expect((await store.load())?.rejected).toEqual([withErrors, without]);
      await store.removeRejected(withErrors.op.id);
      expect((await store.load())?.rejected).toEqual([without]);
    });

    test('putRejected again replaces what was kept for that operation', async () => {
      const store = await initialized();
      const op = ops.createTask('t', 'gone');
      await store.putRejected({ op, code: 'not-found', at: '2026-11-13T10:00:00.000Z' });
      const again: RejectedOp = { op, code: 'forbidden', at: '2026-11-13T10:01:00.000Z' };
      await store.putRejected(again);
      expect((await store.load())?.rejected).toEqual([again]);
    });

    test('unknown entries round-trip, skipping IDs already stored', async () => {
      const store = await initialized();
      const first = { id: 4, kind: 'op', op: { record: { type: 'calendar', id: 'c' }, future: [1, true, null] } };
      const second = { id: 5, kind: 'merge', from: 'a', to: 'b' };
      await store.putUnknown([first], 4);
      await store.putUnknown([first, second], 5);
      let loaded = await store.load();
      expect(loaded?.unknown).toEqual([first, second]);
      expect(loaded?.cursor).toBe(5);
      await store.removeUnknown([4]);
      loaded = await store.load();
      expect(loaded?.unknown).toEqual([second]);
    });

    test("putPending stores one edit's operations all or none", async () => {
      const store = await initialized();
      const existing = ops.createList('a');
      await store.putPending([existing]);

      // A batch holding an ID already stored is rejected whole: its other operations are not kept.
      await expect(store.putPending([ops.createList('b'), existing])).rejects.toThrow();
      expect((await store.load())?.pending).toEqual([existing]);
    });

    test('putHeld keeps operations under held, not pending', async () => {
      const store = await initialized();
      const pending = ops.createList('a');
      const [first, second] = [ops.setTitle('list', 'a', 'Home'), ops.setTitle('list', 'a', 'House')];
      await store.putPending([pending]);
      await store.putHeld('action-1', [first]);
      await store.putHeld('action-1', [second]);
      const loaded = await store.load();
      expect(loaded?.pending).toEqual([pending]);
      expect(loaded?.held).toEqual({ action: 'action-1', ops: [first, second] });
    });

    test('releaseHeld makes held operations pending, after those already pending', async () => {
      const store = await initialized();
      const [a, b, c] = [ops.createList('a'), ops.createList('b'), ops.createList('c')];
      await store.putHeld('action-1', [b, c]);
      await store.putPending([a]);
      await store.releaseHeld();
      const d = ops.createList('d');
      await store.putPending([d]);
      const loaded = await store.load();
      expect(loaded?.pending).toEqual([a, b, c, d]);
      expect(loaded?.held).toBeNull();
    });

    test('many held groups released while an operation stays pending keep every operation in order', async () => {
      const store = await initialized();
      const kept = ops.createList('kept');
      await store.putPending([kept]);
      const released: Operation[] = [];
      for (let round = 0; round < 100; round++) {
        const op = ops.createList(`list-${String(round)}`);
        await store.putHeld(`action-${String(round)}`, [op]);
        await store.releaseHeld();
        released.push(op);
      }
      expect((await store.load())?.pending).toEqual([kept, ...released]);
    });

    test('writes made back to back, without waiting for replies, take effect in the order they were made', async () => {
      const store = await initialized();
      const [a, b, c, d, e] = ['a', 'b', 'c', 'd', 'e'].map((id) => ops.createList(id)) as [Operation, Operation, Operation, Operation, Operation];
      await store.putPending([a]);
      await Promise.all([store.putHeld('action-1', [b]), store.releaseHeld(), store.putPending([c])]);
      await Promise.all([store.putHeld('action-2', [d]), store.putPending([e]), store.dropHeld()]);
      expect(await store.load()).toMatchObject({ pending: [a, b, c, e], held: null });
    });

    test('dropHeld removes held operations and keeps pending ones', async () => {
      const store = await initialized();
      const [a, b] = [ops.createList('a'), ops.createList('b')];
      await store.putPending([a]);
      await store.putHeld('action-1', [b]);
      await store.dropHeld();
      const loaded = await store.load();
      expect(loaded?.pending).toEqual([a]);
      expect(loaded?.held).toBeNull();
    });

    test('removePending removes a held operation too', async () => {
      const store = await initialized();
      const [a, b] = [ops.createList('a'), ops.createList('b')];
      await store.putHeld('action-1', [a, b]);
      await store.removePending(a.id);
      expect((await store.load())?.held).toEqual({ action: 'action-1', ops: [b] });
    });

    test("putHeld stores one edit's operations all or none", async () => {
      const store = await initialized();
      const existing = ops.createList('a');
      await store.putHeld('action-1', [existing]);
      await expect(store.putHeld('action-1', [ops.createList('b'), existing])).rejects.toThrow();
      expect((await store.load())?.held).toEqual({ action: 'action-1', ops: [existing] });
    });

    test('wipe makes load return null', async () => {
      const store = await initialized();
      await store.appendConfirmed([confirmed(ops.createList('a'), 1)], 1);
      await store.putPending([ops.createList('b')]);
      await store.putHeld('action-1', [ops.createList('c')]);
      await store.wipe();
      expect(await store.load()).toBeNull();
    });

    test('every method but load and init throws store-not-initialized before init', async () => {
      const store = await make();
      const op = ops.createList('a');
      const calls: (() => Promise<void>)[] = [
        () => store.appendConfirmed([confirmed(op, 1)], 1),
        () => store.forget({ type: 'list', id: 'a' }, 1),
        () => store.purge({ type: 'list', id: 'a' }, 1),
        () => store.putUnknown([{ id: 1, kind: 'new' }], 1),
        () => store.removeUnknown([1]),
        () => store.putPending([op]),
        () => store.removePending(op.id),
        () => store.putRejected({ op, code: 'invalid', at: '2026-11-13T10:00:00.000Z' }),
        () => store.removeRejected(op.id),
        () => store.putHeld('action-1', [op]),
        () => store.releaseHeld(),
        () => store.dropHeld(),
      ];
      // MemoryStore throws synchronously; callers await either way, so both count.
      for (const call of calls) await expect((async () => call())()).rejects.toThrow('store-not-initialized');
    });
  });
}
