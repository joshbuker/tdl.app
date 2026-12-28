import { describe, expect, test } from 'vitest';
import { buildGraph, nextUpTaskIds } from '@tdl/domain';
import { seededRandom } from '../src/random.ts';
import { accessData, historyOf, listTrashMark, materialize, recordTitle, tagIdsOf, taskCountOfTag } from '../src/state.ts';
import {
  at,
  createLink,
  createList,
  createSubtask,
  createTag,
  createTagging,
  createTask,
  deleteTag,
  grant,
  moveTask,
  removeLink,
  removeSubtask,
  removeTagging,
  restore,
  revokeGrant,
  setField,
  trash,
  type TestOp,
} from './ops.ts';

const alice = 'alice';
const bob = 'bob';

describe('materialize', () => {
  test('settings: the newest operation per field wins, with no create operation, whatever the input order', () => {
    const ops = [
      setField('settings', alice, 'theme', 'light', at(1), alice),
      setField('settings', alice, 'theme', 'dark', at(2), alice),
    ];
    expect(materialize(ops).settings.get('theme')).toBe('dark');
    expect(materialize([...ops].reverse()).settings.get('theme')).toBe('dark');
  });

  test('create then title gives a task titled correctly', () => {
    const state = materialize([
      createTask('t1', 'l1', at(1), alice),
      setField('task', 't1', 'title', 'Paint', at(2), alice),
    ]);
    expect(state.tasks.get('t1')).toMatchObject({ id: 't1', listId: 'l1', title: 'Paint', notes: '', completedAt: null });
  });

  test('date fields start null and each is set by a content operation; a value of the wrong type is ignored', () => {
    const fields = ['schedule', 'duration', 'deadline', 'prioritizeDate'] as const;
    const values = { schedule: '2026-11-17', duration: 'PT15M', deadline: '2026-11-20', prioritizeDate: '2026-11-18' };
    const created = materialize([createTask('t1', 'l1', at(1), alice)]);
    expect(created.tasks.get('t1')).toMatchObject({ schedule: null, duration: null, deadline: null, prioritizeDate: null });
    for (const field of fields) {
      const set = materialize([createTask('t1', 'l1', at(1), alice), setField('task', 't1', field, values[field], at(2), alice)]);
      expect(set.tasks.get('t1')?.[field]).toBe(values[field]);
      const cleared = materialize([
        createTask('t1', 'l1', at(1), alice),
        setField('task', 't1', field, values[field], at(2), alice),
        setField('task', 't1', field, null, at(3), alice),
      ]);
      expect(cleared.tasks.get('t1')?.[field]).toBeNull();
      const wrong = materialize([createTask('t1', 'l1', at(1), alice), setField('task', 't1', field, 5, at(2), alice)]);
      expect(wrong.tasks.get('t1')?.[field]).toBeNull();
    }
  });

  test('createdAt is the wall-clock part of the create HLC', () => {
    const state = materialize([createTask('t1', 'l1', at(1_700_000_000_000), alice)]);
    expect(state.tasks.get('t1')?.createdAt).toBe('2023-11-14T22:13:20.000Z');
  });

  test('the newest title wins regardless of arrival order', () => {
    const ops = [
      createTask('t1', 'l1', at(1), alice),
      setField('task', 't1', 'title', 'old', at(2), alice),
      setField('task', 't1', 'title', 'new', at(3, 'b'), bob),
    ];
    expect(materialize(ops).tasks.get('t1')?.title).toBe('new');
    expect(materialize([...ops].reverse()).tasks.get('t1')?.title).toBe('new');
  });

  test('equal HLCs are broken by operation id, whatever the input order', () => {
    const a = setField('task', 't1', 'title', 'first', at(2), alice);
    const b = setField('task', 't1', 'title', 'second', at(2), bob);
    const create = createTask('t1', 'l1', at(1), alice);
    const winner = a.id > b.id ? 'first' : 'second';
    expect(materialize([create, a, b]).tasks.get('t1')?.title).toBe(winner);
    expect(materialize([b, a, create]).tasks.get('t1')?.title).toBe(winner);
  });

  test('edits to title and notes from different devices are both kept', () => {
    const state = materialize([
      createTask('t1', 'l1', at(1), alice),
      setField('task', 't1', 'title', 'T', at(2, 'a'), alice),
      setField('task', 't1', 'notes', 'N', at(2, 'b'), bob),
    ]);
    expect(state.tasks.get('t1')).toMatchObject({ title: 'T', notes: 'N' });
  });

  test('removeLink deletes the link from state', () => {
    const state = materialize([
      createLink('k1', 't1', 't2', at(1), alice),
      setField('link', 'k1', 'reason', 'why', at(2), alice),
      removeLink('k1', at(3), alice),
    ]);
    expect(state.links.size).toBe(0);
  });

  test('a link takes defaults and content fields', () => {
    const state = materialize([
      ...['t1', 't2', 't3'].map((id) => createTask(id, 'l1', at(0), alice)),
      createLink('k1', 't1', 't2', at(1), alice),
      createLink('k2', 't1', 't3', at(1), alice),
      setField('link', 'k2', 'kind', 'soft', at(2), alice),
    ]);
    expect(state.links.get('k1')).toMatchObject({ kind: 'hard', reason: '', prerequisiteId: 't1', postrequisiteId: 't2' });
    expect(state.links.get('k2')?.kind).toBe('soft');
  });

  test("a link with an end the device doesn't have (e.g. permanently deleted) is not in current state", () => {
    const state = materialize([createTask('t1', 'l1', at(0), alice), createLink('k1', 't1', 't2', at(1), alice)]);
    expect(state.links.size).toBe(0);
    expect(state.trash.links.size).toBe(0);
  });

  test('a deletePermanently hides the item, its subtasks and its links; a list takes its tasks', () => {
    const del = (type: 'task' | 'list', id: string, n: number) =>
      ({ id: `del-${id}`, action: `del-${id}`, hlc: at(n), record: { type, id }, authorId: alice, meta: { kind: 'deletePermanently' }, content: null }) as const;
    const base = [
      createTask('t1', 'l1', at(1), alice),
      createTask('t2', 'l1', at(2), alice),
      createLink('k1', 't1', 't2', at(3), alice),
      createSubtask('s1', 't1', at(4), alice),
      trash('task', 't1', at(5), alice),
    ];
    const one = materialize([...base, del('task', 't1', 6)]);
    expect([one.trash.tasks.size, one.trash.links.size, one.trash.subtasks.size, one.links.size]).toEqual([0, 0, 0, 0]);
    expect(one.tasks.has('t2')).toBe(true);

    const list = materialize([createList('l1', at(0), alice), ...base, trash('list', 'l1', at(6), alice), del('list', 'l1', 7)]);
    expect([list.trash.lists.size, list.trash.tasks.size, list.lists.size, list.tasks.size]).toEqual([0, 0, 0, 0]);
  });

  test('revokeGrant drops the grant', () => {
    const target = { kind: 'list', id: 'l1' } as const;
    const granted = grant('g1', bob, target, 'editor', at(1), alice);
    expect(materialize([granted]).grants.get('g1')).toEqual({ id: 'g1', userId: bob, target, role: 'editor' });
    expect(materialize([granted, revokeGrant('g1', at(2), alice)]).grants.size).toBe(0);
  });

  test('moveTask changes listId', () => {
    const state = materialize([createTask('t1', 'l1', at(1), alice), moveTask('t1', 'l2', at(2), alice)]);
    expect(state.tasks.get('t1')?.listId).toBe('l2');
  });

  test('a content operation for an unknown record is ignored', () => {
    const state = materialize([setField('task', 'ghost', 'title', 'x', at(1), alice)]);
    expect(state.tasks.size).toBe(0);
  });

  test('the list owner is the author of createList, with list defaults', () => {
    const state = materialize([
      createList('l1', at(1), alice),
      setField('list', 'l1', 'title', 'Home', at(2), bob),
      setField('list', 'l1', 'editorsCanShare', true, at(3), alice),
    ]);
    expect(state.lists.get('l1')).toMatchObject({ ownerId: alice, title: 'Home', editorsCanShare: true });
  });

  test('accessData exposes lists, tasks and grants', () => {
    const state = materialize([
      createList('l1', at(1), alice),
      grant('g1', bob, { kind: 'list', id: 'l1' }, 'viewer', at(2), alice),
    ]);
    const data = accessData(state);
    expect(data.lists.get('l1')?.ownerId).toBe(alice);
    expect(data.grants).toHaveLength(1);
  });
});

describe('materialize subtasks', () => {
  test('createSubtask and content give a subtask of the task, unchecked by default', () => {
    const state = materialize([
      createTask('t1', 'l1', at(1), alice),
      createSubtask('s1', 't1', at(2), alice),
      setField('subtask', 's1', 'title', 'Toothbrush', at(3), alice),
      setField('subtask', 's1', 'position', 'a0', at(3), alice),
      createSubtask('s2', 't1', at(4), alice),
      setField('subtask', 's2', 'checked', true, at(5), bob),
    ]);
    expect(state.subtasks.get('s1')).toMatchObject({ id: 's1', taskId: 't1', title: 'Toothbrush', position: 'a0', checked: false });
    expect(state.subtasks.get('s2')).toMatchObject({ taskId: 't1', title: '', checked: true });
  });

  test('a value of the wrong type, or a malformed position, is ignored', () => {
    const state = materialize([
      createSubtask('s1', 't1', at(1), alice),
      setField('subtask', 's1', 'position', 'a1', at(2), alice),
      setField('subtask', 's1', 'position', 'not a key!', at(3), alice),
      setField('subtask', 's1', 'checked', 'yes', at(3), alice),
      setField('subtask', 's1', 'title', 5, at(3), alice),
    ]);
    expect(state.subtasks.get('s1')).toMatchObject({ position: 'a1', checked: false, title: '' });
  });

  test('removeSubtask deletes it from state, and it is not created again', () => {
    const state = materialize([
      createSubtask('s1', 't1', at(1), alice),
      removeSubtask('s1', at(2), alice),
      createSubtask('s1', 't1', at(3), alice),
      setField('subtask', 's1', 'title', 'Charger', at(4), alice),
    ]);
    expect(state.subtasks.size).toBe(0);
  });

  test('accessData exposes subtasks by their task', () => {
    const state = materialize([createSubtask('s1', 't1', at(1), alice)]);
    expect(accessData(state).subtasks?.get('s1')?.taskId).toBe('t1');
  });
});

describe('materialize tags', () => {
  const inInbox = (...ids: string[]) => ids.map((id) => createTask(id, 'inbox', at(1), alice));
  /** The live taggings' IDs, sorted. */
  const taggingIds = (state: ReturnType<typeof materialize>): string[] => [...state.taggings.keys()].sort();

  test('createTag and content give a tag of its creator, with the defaults of a list', () => {
    const state = materialize([
      createTag('phone', at(2_000), alice),
      setField('tag', 'phone', 'title', 'Phone', at(2_001), alice),
      createTag('garden', at(2_002), alice),
      setField('tag', 'garden', 'color', '#66bb6a', at(2_003), alice),
      setField('tag', 'garden', 'icon', 'flower', at(2_004), alice),
      setField('tag', 'garden', 'title', 5, at(2_005), alice),
    ]);
    expect(state.tags.get('phone')).toEqual({ id: 'phone', ownerId: alice, title: 'Phone', color: '', icon: '', createdAt: new Date(2_000).toISOString() });
    expect(state.tags.get('garden')).toMatchObject({ title: '', color: '#66bb6a', icon: 'flower' });
    expect(state.deletedTagTitles.size).toBe(0);
  });

  test('a tagging can arrive before its tag and its task', () => {
    const ops = [
      ...inInbox('call'),
      createTag('phone', at(2), alice),
      setField('tag', 'phone', 'title', 'Phone', at(3), alice),
      createTagging('g1', 'call', 'phone', at(4), alice),
    ];
    const state = materialize(ops);
    expect(state.taggings.get('g1')).toEqual({ id: 'g1', taskId: 'call', tagId: 'phone' });
    expect(materialize([...ops].reverse())).toEqual(state);
  });

  test("a tagging whose tag or task the device doesn't have, or that was deleted, isn't in the state", () => {
    const deletedTask = { ...trash('task', 'gone', at(6), alice), id: 'del-gone', meta: { kind: 'deletePermanently' } } as const;
    const state = materialize([
      ...inInbox('call', 'gone'),
      createTag('phone', at(2), alice),
      createTagging('g1', 'call', 'ghost', at(3), alice),
      createTagging('g2', 'ghost', 'phone', at(3), alice),
      createTagging('g3', 'gone', 'phone', at(3), alice),
      trash('task', 'gone', at(5), alice),
      deletedTask,
    ]);
    expect(state.taggings.size).toBe(0);
    expect(state.trash.taggings.size).toBe(0);
  });

  test('removeTagging removes it, and it is not created again', () => {
    const state = materialize([
      ...inInbox('call'),
      createTag('phone', at(2), alice),
      createTagging('g1', 'call', 'phone', at(3), alice),
      removeTagging('g1', at(4), alice),
      createTagging('g1', 'call', 'phone', at(5), alice),
    ]);
    expect(state.taggings.size).toBe(0);
  });

  test('deleteTag removes the tag and its taggings, one created later by the clock too, and keeps its last title', () => {
    const ops = [
      ...inInbox('call', 'text'),
      createTag('phone', at(2), alice),
      setField('tag', 'phone', 'title', 'Fone', at(3), alice),
      setField('tag', 'phone', 'title', 'Phone', at(4), alice),
      createTag('garden', at(5), alice),
      createTagging('g1', 'call', 'phone', at(6), alice),
      createTagging('g2', 'call', 'garden', at(6), alice),
      deleteTag('phone', at(7), alice),
      createTagging('g3', 'text', 'phone', at(8, 'b'), alice),
    ];
    for (const order of [ops, [...ops].reverse()]) {
      const state = materialize(order);
      expect([...state.tags.keys()]).toEqual(['garden']);
      expect(taggingIds(state)).toEqual(['g2']);
      expect(state.deletedTagTitles).toEqual(new Map([['phone', 'Phone']]));
    }
  });

  test('an edit to a tag after it was deleted, or a second deletion, changes nothing', () => {
    const ops = [
      createTag('phone', at(2), alice),
      setField('tag', 'phone', 'title', 'Phone', at(3), alice),
      deleteTag('phone', at(4), alice),
      setField('tag', 'phone', 'title', 'Mobile', at(5, 'b'), alice),
      deleteTag('phone', at(6, 'b'), alice),
      createTag('phone', at(7, 'b'), alice),
    ];
    for (const order of [ops, [...ops].reverse()]) {
      const state = materialize(order);
      expect(state.tags.size).toBe(0);
      expect(state.deletedTagTitles).toEqual(new Map([['phone', 'Phone']]));
    }
  });

  test("a trashed task's taggings are in the trash, and back once it's restored", () => {
    const ops = [
      ...inInbox('call', 'text'),
      createTag('phone', at(2), alice),
      createTagging('g1', 'call', 'phone', at(3), alice),
      createTagging('g2', 'text', 'phone', at(3), alice),
      trash('task', 'call', at(4), alice),
    ];
    const trashed = materialize(ops);
    expect(taggingIds(trashed)).toEqual(['g2']);
    expect([...trashed.trash.taggings.keys()]).toEqual(['g1']);
    expect(tagIdsOf(trashed, 'call')).toEqual(new Set(['phone']));
    expect(taskCountOfTag(trashed, 'phone')).toBe(2);
    expect([...(accessData(trashed).taggings?.keys() ?? [])].sort()).toEqual(['g1', 'g2']);
    expect(accessData(trashed).tags?.get('phone')?.ownerId).toBe(alice);

    const restored = materialize([...ops, restore('task', 'call', at(5), alice)]);
    expect(taggingIds(restored)).toEqual(['g1', 'g2']);
    expect(restored.trash.taggings.size).toBe(0);
  });

  test('two taggings of one pair count as one, and removing one leaves the tag', () => {
    const ops = [
      ...inInbox('call'),
      createTag('phone', at(2), alice),
      createTagging('g1', 'call', 'phone', at(3, 'a'), alice),
      createTagging('g2', 'call', 'phone', at(3, 'b'), alice),
    ];
    const twice = materialize(ops);
    expect(twice.taggings.size).toBe(2);
    expect(tagIdsOf(twice, 'call')).toEqual(new Set(['phone']));
    expect(taskCountOfTag(twice, 'phone')).toBe(1);
    const once = materialize([...ops, removeTagging('g1', at(4), alice)]);
    expect(tagIdsOf(once, 'call')).toEqual(new Set(['phone']));
    const none = materialize([...ops, removeTagging('g1', at(4), alice), removeTagging('g2', at(5), alice)]);
    expect(tagIdsOf(none, 'call')).toEqual(new Set());
    expect(taskCountOfTag(none, 'phone')).toBe(0);
  });

  test("recordTitle names a tag by its title, its last one once deleted, and a tagging by its task", () => {
    const ops = [
      ...inInbox('call'),
      setField('task', 'call', 'title', 'Call mum', at(2), alice),
      createTag('phone', at(2), alice),
      setField('tag', 'phone', 'title', 'Phone', at(3), alice),
      createTagging('g1', 'call', 'phone', at(4), alice),
    ];
    const state = materialize(ops);
    expect(recordTitle(state, { type: 'tag', id: 'phone' })).toBe('Phone');
    expect(recordTitle(state, { type: 'tagging', id: 'g1' })).toBe('Call mum');
    const trashed = materialize([...ops, trash('task', 'call', at(5), alice)]);
    expect(recordTitle(trashed, { type: 'tagging', id: 'g1' })).toBe('Call mum');
    const deleted = materialize([...ops, deleteTag('phone', at(5), alice)]);
    expect(recordTitle(deleted, { type: 'tag', id: 'phone' })).toBe('Phone');
    expect(recordTitle(deleted, { type: 'tagging', id: 'g1' })).toBeUndefined();
  });

  test('random edits to tags and taggings give one state in every order', () => {
    for (let seed = 1; seed <= 200; seed += 1) {
      const random = seededRandom(seed);
      const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
      const tags = ['x', 'y', 'z'];
      const taggings = ['g1', 'g2', 'g3', 'g4', 'g5', 'g6'];
      const ops = inInbox('t1', 't2', 't3');
      // Few clock values, so some operations share one and some come before what they change.
      const clock = (): string => at(1 + Math.floor(random() * 12), pick(['a', 'b']));
      for (const id of tags) ops.push(createTag(id, at(1), alice), setField('tag', id, 'title', id, at(1), alice));
      for (const id of taggings) ops.push(createTagging(id, pick(['t1', 't2', 't3']), pick(tags), clock(), alice));
      for (let n = 0; n < 3; n += 1) ops.push(setField('tag', pick(tags), 'title', `title ${String(n)}`, clock(), alice));
      for (let n = 0; n < 2; n += 1) ops.push(removeTagging(pick(taggings), clock(), alice), deleteTag(pick(tags), clock(), alice));
      ops.push(trash('task', 't1', clock(), alice));

      const expected = materialize(ops);
      for (let shuffle = 0; shuffle < 5; shuffle += 1) {
        const order = [...ops];
        for (let i = order.length - 1; i > 0; i -= 1) {
          const j = Math.floor(random() * (i + 1));
          [order[i], order[j]] = [order[j] as TestOp, order[i] as TestOp];
        }
        expect(materialize(order), `seed ${String(seed)}`).toEqual(expected);
      }
      for (const { tagId } of [...expected.taggings.values(), ...expected.trash.taggings.values()]) expect(expected.tags.has(tagId)).toBe(true);
    }
  });
});

describe('materialize the Trash', () => {
  /** Alice's list "House" with "A" before "B", and a subtask of "A". */
  const house = () => [
    createList('house', at(1), alice),
    setField('list', 'house', 'title', 'House', at(2), alice),
    createTask('a', 'house', at(3), alice),
    setField('task', 'a', 'title', 'A', at(4), alice),
    createTask('b', 'house', at(5), alice),
    setField('task', 'b', 'title', 'B', at(6), alice),
    createLink('ab', 'a', 'b', at(7), alice),
    createSubtask('s1', 'a', at(8), alice),
  ];
  const nextUp = (state: ReturnType<typeof materialize>) => nextUpTaskIds(buildGraph(state.tasks.values(), state.links.values()));

  test('a trashed task, its links and its subtasks move to the trash, so its postrequisite is next up', () => {
    const state = materialize([...house(), trash('task', 'a', at(1_800_000_000_000, 'b'), bob)]);
    expect(state.tasks.has('a')).toBe(false);
    expect(state.trash.tasks.get('a')).toMatchObject({ title: 'A', trashed: { at: '2027-01-15T08:00:00.000Z', by: bob } });
    expect(state.links.has('ab')).toBe(false);
    expect(state.trash.links.has('ab')).toBe(true);
    expect(state.subtasks.has('s1')).toBe(false);
    expect(state.trash.subtasks.has('s1')).toBe(true);
    expect(nextUp(state)).toEqual(new Set(['b']));
  });

  test('the latest trash or restore by HLC decides, whatever the arrival order', () => {
    const ops = [...house(), trash('task', 'a', at(10), alice), restore('task', 'a', at(11, 'b'), bob)];
    for (const order of [ops, [...ops].reverse()]) {
      const state = materialize(order);
      expect(state.tasks.get('a')?.title).toBe('A');
      expect(state.links.has('ab')).toBe(true);
      expect(state.subtasks.has('s1')).toBe(true);
      expect(state.trash.tasks.size).toBe(0);
      expect(nextUp(state)).toEqual(new Set(['a']));
    }
    const retrashed = materialize([...ops, trash('task', 'a', at(12), alice)]);
    expect(retrashed.trash.tasks.get('a')?.trashed).toEqual({ at: new Date(12).toISOString(), by: alice });
  });

  test('trashing a list moves the list, its tasks (trashed null), their links and subtasks to the trash', () => {
    const state = materialize([
      ...house(),
      createList('inbox', at(9), alice),
      createTask('c', 'inbox', at(10), alice),
      createLink('bc', 'b', 'c', at(11), alice),
      trash('list', 'house', at(20), alice),
    ]);
    expect(state.lists.has('house')).toBe(false);
    expect(state.trash.lists.get('house')).toMatchObject({ title: 'House', trashed: { at: new Date(20).toISOString(), by: alice } });
    expect([...state.trash.tasks.keys()].sort()).toEqual(['a', 'b']);
    expect(state.trash.tasks.get('b')?.trashed).toBeNull();
    expect([...state.trash.links.keys()].sort()).toEqual(['ab', 'bc']);
    expect(state.trash.subtasks.has('s1')).toBe(true);
    expect([...state.tasks.keys()]).toEqual(['c']);
    expect(nextUp(state)).toEqual(new Set(['c']));
  });

  test('a task trashed on its own before its list keeps its own mark, and stays trashed when the list is restored', () => {
    const ops = [...house(), trash('task', 'a', at(20, 'b'), bob), trash('list', 'house', at(21), alice)];
    expect(materialize(ops).trash.tasks.get('a')?.trashed).toEqual({ at: new Date(20).toISOString(), by: bob });
    const restored = materialize([...ops, restore('list', 'house', at(22), alice)]);
    expect(restored.lists.has('house')).toBe(true);
    expect(restored.tasks.has('b')).toBe(true);
    expect(restored.trash.tasks.has('a')).toBe(true);
  });

  test('content edits to a trashed task and its subtasks apply to the trashed copy', () => {
    const state = materialize([
      ...house(),
      trash('task', 'a', at(10), alice),
      setField('task', 'a', 'title', 'A renamed', at(11, 'b'), bob),
      setField('subtask', 's1', 'checked', true, at(12, 'b'), bob),
    ]);
    expect(state.trash.tasks.get('a')?.title).toBe('A renamed');
    expect(state.trash.subtasks.get('s1')?.checked).toBe(true);
  });

  test('accessData includes trashed tasks and lists, and names the trashed lists', () => {
    const state = materialize([...house(), trash('list', 'house', at(20), alice)]);
    const data = accessData(state);
    expect(data.lists.has('house')).toBe(true);
    expect(data.tasks.has('a')).toBe(true);
    expect(data.subtasks?.has('s1')).toBe(true);
    expect(data.trashedLists).toEqual(new Set(['house']));
  });

  test("a task granted on its own is trashed with its list, read from the list's trash mark alone", () => {
    // Carol sees "A" through a task grant: her device holds the list's trash and restore, nothing else of it.
    const granted = [
      createTask('a', 'house', at(3), alice),
      setField('task', 'a', 'title', 'A', at(4), alice),
      createSubtask('s1', 'a', at(8), alice),
      grant('g1', 'carol', { kind: 'task', id: 'a' }, 'editor', at(9), alice),
    ];
    const trashed = materialize([...granted, trash('list', 'house', at(20), alice)]);
    expect(trashed.tasks.has('a')).toBe(false);
    expect(trashed.trash.tasks.get('a')).toMatchObject({ title: 'A', trashed: null });
    expect(trashed.trash.subtasks.has('s1')).toBe(true);
    expect(trashed.trash.listMarks).toEqual(new Map([['house', { at: new Date(20).toISOString(), by: alice }]]));
    expect(trashed.lists.has('house') || trashed.trash.lists.has('house')).toBe(false);
    expect(accessData(trashed).trashedLists).toEqual(new Set(['house']));
    expect(listTrashMark(trashed, 'house')).toEqual({ at: new Date(20).toISOString(), by: alice });

    const restored = materialize([...granted, trash('list', 'house', at(20), alice), restore('list', 'house', at(21), alice)]);
    expect(restored.tasks.has('a')).toBe(true);
    expect(restored.trash.tasks.size).toBe(0);
    expect(restored.trash.listMarks.size).toBe(0);
    expect(listTrashMark(restored, 'house')).toBeUndefined();
  });

  test("listTrashMark reads a trashed list on the device too", () => {
    const state = materialize([...house(), trash('list', 'house', at(20), alice)]);
    expect(listTrashMark(state, 'house')).toEqual({ at: new Date(20).toISOString(), by: alice });
    expect(state.trash.listMarks.size).toBe(0);
  });

  test("recordTitle reads live and trashed records, and a subtask by its title, else its task's", () => {
    const state = materialize([
      ...house(),
      setField('subtask', 's1', 'title', 'Brush', at(9), alice),
      createSubtask('s2', 'b', at(10), alice),
      trash('task', 'a', at(20), alice),
    ]);
    expect(recordTitle(state, { type: 'task', id: 'a' })).toBe('A');
    expect(recordTitle(state, { type: 'list', id: 'house' })).toBe('House');
    expect(recordTitle(state, { type: 'subtask', id: 's1' })).toBe('Brush');
    expect(recordTitle(state, { type: 'subtask', id: 's2' })).toBe('B');
    expect(recordTitle(state, { type: 'link', id: 'ab' })).toBeUndefined();
  });
});

describe('historyOf', () => {
  test("includes the operations of the task's subtasks, removed ones too", () => {
    const ops = [
      createTask('t1', 'l1', at(1), alice),
      createSubtask('s1', 't1', at(2), alice),
      setField('subtask', 's1', 'title', 'Toothbrush', at(3), alice),
      removeSubtask('s1', at(4), bob),
      createSubtask('s9', 'other', at(5), alice),
    ];
    const entries = historyOf(ops, 't1').filter((e) => e.recordType === 'subtask');
    expect(entries.map((e) => e.recordId)).toEqual(['s1', 's1', 's1']);
    expect(entries.map((e) => ('kind' in e.change ? e.change.kind : e.change.field))).toEqual(['createSubtask', 'title', 'removeSubtask']);
  });

  test("includes the task's taggings, removed ones too, and no other change to their tags", () => {
    const ops = [
      createTask('t1', 'l1', at(1), alice),
      createTag('phone', at(2), alice),
      setField('tag', 'phone', 'title', 'Phone', at(3), alice),
      createTagging('g1', 't1', 'phone', at(4), alice),
      removeTagging('g1', at(5), alice),
      createTagging('g2', 'other', 'phone', at(6), alice),
      removeTagging('g2', at(7), alice),
    ];
    expect(historyOf(ops, 't1').slice(1)).toMatchObject([
      { recordType: 'tagging', recordId: 'g1', change: { kind: 'createTagging', taskId: 't1', tagId: 'phone' }, flag: null, replaces: undefined },
      { recordType: 'tagging', recordId: 'g1', change: { kind: 'removeTagging' }, flag: null, replaces: undefined },
    ]);
    expect(historyOf(ops, 't1')).toHaveLength(3);
  });

  test("includes a tag's deletion only if the task had the tag then, by the clock", () => {
    const deletions = (...ops: TestOp[]) => {
      const all = [createTask('t1', 'l1', at(1), alice), createTag('phone', at(2), alice), ...ops];
      const told = historyOf(all, 't1').filter((e) => e.recordType === 'tag');
      expect(historyOf([...all].reverse(), 't1').filter((e) => e.recordType === 'tag')).toEqual(told);
      return told;
    };
    const gone = deleteTag('phone', at(10), alice);
    const had = createTagging('g1', 't1', 'phone', at(4, 'a'), alice);
    const hadTwice = createTagging('g2', 't1', 'phone', at(4, 'b'), alice);
    const entry = [{ opId: gone.id, recordId: 'phone', change: { kind: 'deleteTag' }, flag: null, replaces: undefined }];

    expect(deletions(had, gone)).toMatchObject(entry);
    expect(deletions(had, hadTwice, removeTagging('g1', at(5), alice), gone)).toMatchObject(entry);
    // Deleted on another device too: told once.
    expect(deletions(had, gone, deleteTag('phone', at(11, 'b'), alice))).toHaveLength(1);
    // Removed only after the deletion, by the clock.
    expect(deletions(had, gone, removeTagging('g1', at(11, 'b'), alice))).toMatchObject(entry);

    expect(deletions(gone)).toEqual([]);
    expect(deletions(had, removeTagging('g1', at(5), alice), gone)).toEqual([]);
    expect(deletions(createTagging('g3', 't1', 'phone', at(11, 'b'), alice), gone)).toEqual([]);
    expect(deletions(createTagging('g4', 'other', 'phone', at(4), alice), gone)).toEqual([]);
  });

  test('lists the link create and remove entries for both tasks', () => {
    const ops = [
      createTask('t1', 'l1', at(1), alice),
      createTask('t2', 'l1', at(1), alice),
      createLink('k1', 't1', 't2', at(2), alice),
      removeLink('k1', at(3), bob),
    ];
    for (const taskId of ['t1', 't2']) {
      const kinds = historyOf(ops, taskId).map((e) => (e.change as { kind?: string }).kind);
      expect(kinds).toContain('createLink');
      expect(kinds).toContain('removeLink');
    }
    expect(historyOf(ops, 't1').find((e) => e.recordType === 'link')).toMatchObject({ recordId: 'k1', authorId: alice });
  });

  test('conflicting renames both appear in HLC order and the later one wins', () => {
    const ops = [
      createTask('t1', 'l1', at(1), alice),
      setField('task', 't1', 'title', 'Stain fence', at(3, 'b'), bob),
      setField('task', 't1', 'title', 'Paint the fence', at(2, 'a'), alice),
      setField('task', 'other', 'title', 'unrelated', at(2), alice),
    ];
    expect(materialize(ops).tasks.get('t1')?.title).toBe('Stain fence');
    const renames = historyOf(ops, 't1').filter((e) => 'field' in e.change);
    expect(renames.map((e) => (e.change as { value: unknown }).value)).toEqual(['Paint the fence', 'Stain fence']);
  });

  test("attaches each entry's flag, those of links and subtasks included", () => {
    const ops = [
      createTask('t1', 'l1', at(1), alice),
      createLink('k1', 't1', 't2', at(2), alice),
      createSubtask('s1', 't1', at(3), alice),
      setField('task', 't1', 'title', 'Paint the fence', at(4, 'a'), alice),
      setField('task', 't1', 'title', 'Stain fence', at(5, 'b'), bob),
      setField('link', 'k1', 'reason', 'Dry first', at(6, 'a'), alice),
      setField('link', 'k1', 'reason', 'Needs a day', at(7, 'b'), bob),
      setField('subtask', 's1', 'checked', true, at(8, 'a'), alice),
      setField('subtask', 's1', 'checked', true, at(9, 'b'), bob),
    ];
    const id = (i: number): string => ops[i]?.id ?? '';
    expect(historyOf(ops, 't1').map((e) => e.flag)).toEqual([
      null,
      null,
      null,
      { kind: 'overridden', kept: id(4) },
      null,
      { kind: 'overridden', kept: id(6) },
      null,
      { kind: 'twice', with: [id(8)] },
      { kind: 'twice', with: [id(7)] },
    ]);
  });

  test('says the action of each entry, and what it replaced: undefined for changes in no chain', () => {
    const create = createTask('t1', 'l1', at(1), alice, { action: 'creating' });
    const title = setField('task', 't1', 'title', 'Paint fence', at(2), alice, { action: 'creating' });
    const rename = setField('task', 't1', 'title', 'Stain fence', at(3), bob, { replaces: title.id });
    const move = moveTask('t1', 'l2', at(4), bob);
    const trashed = trash('task', 't1', at(5), bob);
    const restored = restore('task', 't1', at(6), bob, { replaces: trashed.id });
    expect(historyOf([create, title, rename, move, trashed, restored], 't1').map((e) => [e.action, e.replaces])).toEqual([
      ['creating', undefined],
      ['creating', null],
      [rename.action, title.id],
      [move.action, null],
      [trashed.action, null],
      [restored.action, trashed.id],
    ]);
  });
});
