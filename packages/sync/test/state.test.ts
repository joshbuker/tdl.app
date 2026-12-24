import { describe, expect, test } from 'vitest';
import { accessData, historyOf, materialize } from '../src/state.ts';
import {
  at,
  createLink,
  createList,
  createSubtask,
  createTask,
  grant,
  moveTask,
  removeLink,
  removeSubtask,
  revokeGrant,
  setField,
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
      createLink('k1', 't1', 't2', at(1), alice),
      createLink('k2', 't1', 't3', at(1), alice),
      setField('link', 'k2', 'kind', 'soft', at(2), alice),
    ]);
    expect(state.links.get('k1')).toMatchObject({ kind: 'hard', reason: '', prerequisiteId: 't1', postrequisiteId: 't2' });
    expect(state.links.get('k2')?.kind).toBe('soft');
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
});
