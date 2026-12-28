import type { Id } from '@tdl/domain';
import type { DeviceState, HistoryEntry } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import { subtaskCounts, subtaskHistoryLabels, subtasksView } from './subtasks-display.ts';

const at = (n: number): string => new Date(Date.UTC(2026, 11, 24, 0, 0, n)).toISOString();

function stateWith(
  subtasks: { id: Id; taskId?: Id; title: string; position: string; checked?: boolean }[],
): DeviceState {
  const state: DeviceState = {
    lists: new Map(),
    tasks: new Map(),
    links: new Map(),
    subtasks: new Map(),
    grants: new Map(),
    settings: new Map(),
    trash: {
      tasks: new Map(),
      lists: new Map(),
      links: new Map(),
      subtasks: new Map(),
      listMarks: new Map(),
    },
  };
  for (const s of subtasks) {
    state.subtasks.set(s.id, {
      id: s.id,
      taskId: s.taskId ?? 'trip',
      title: s.title,
      position: s.position,
      checked: s.checked ?? false,
      createdAt: at(0),
    });
  }
  return state;
}

describe('subtasksView', () => {
  test("lists the task's subtasks in order, by position then ID", () => {
    const state = stateWith([
      { id: 's3', title: 'Charger', position: 'a2' },
      { id: 's2', title: 'Socks', position: 'a1' },
      { id: 's1', title: 'Toothbrush', position: 'a1' },
      { id: 'other', taskId: 'milk', title: 'Not this', position: 'a0' },
    ]);
    expect(subtasksView(state, 'trip', true).rows.map((row) => row.title)).toEqual([
      'Toothbrush',
      'Socks',
      'Charger',
    ]);
  });

  test("a trashed task's checklist is shown from the Trash, read-only", () => {
    const state = stateWith([
      { id: 's2', title: 'Charger', position: 'a1' },
      { id: 's1', title: 'Toothbrush', position: 'a0', checked: true },
    ]);
    for (const [id, subtask] of state.subtasks) state.trash.subtasks.set(id, subtask);
    state.subtasks.clear();

    expect(subtasksView(state, 'trip', false)).toEqual({
      heading: { done: 1, total: 2 },
      rows: [
        { id: 's1', title: 'Toothbrush', checked: true, canMoveUp: false, canMoveDown: false },
        { id: 's2', title: 'Charger', checked: false, canMoveUp: false, canMoveDown: false },
      ],
      editable: false,
    });
  });

  test('the heading counts the checked subtasks', () => {
    const state = stateWith([
      { id: 's1', title: 'Toothbrush', position: 'a0', checked: true },
      { id: 's2', title: 'Charger', position: 'a1' },
      { id: 's3', title: 'Socks', position: 'a2' },
    ]);
    expect(subtasksView(state, 'trip', true).heading).toEqual({ done: 1, total: 3 });
  });

  test('a task with no subtasks has no count in its heading', () => {
    expect(subtasksView(stateWith([]), 'trip', true)).toEqual({
      heading: null,
      rows: [],
      editable: true,
    });
  });

  test('the first row can only move down, the last only up', () => {
    const state = stateWith([
      { id: 's1', title: 'Toothbrush', position: 'a0', checked: true },
      { id: 's2', title: 'Charger', position: 'a1' },
      { id: 's3', title: 'Socks', position: 'a2' },
    ]);
    expect(subtasksView(state, 'trip', true).rows).toEqual([
      { id: 's1', title: 'Toothbrush', checked: true, canMoveUp: false, canMoveDown: true },
      { id: 's2', title: 'Charger', checked: false, canMoveUp: true, canMoveDown: true },
      { id: 's3', title: 'Socks', checked: false, canMoveUp: true, canMoveDown: false },
    ]);
  });

  test("not editable: the rows can't move", () => {
    const state = stateWith([
      { id: 's1', title: 'Toothbrush', position: 'a0' },
      { id: 's2', title: 'Charger', position: 'a1' },
    ]);
    const view = subtasksView(state, 'trip', false);
    expect(view.editable).toBe(false);
    expect(view.rows.map((row) => [row.canMoveUp, row.canMoveDown])).toEqual([
      [false, false],
      [false, false],
    ]);
  });
});

describe('subtaskCounts', () => {
  test("each task's checked and total subtasks; tasks without subtasks aren't there", () => {
    const state = stateWith([
      { id: 's1', title: 'Toothbrush', position: 'a0', checked: true },
      { id: 's2', title: 'Charger', position: 'a1' },
      { id: 's3', title: 'Socks', position: 'a2' },
      { id: 's4', taskId: 'paint', title: 'Sand', position: 'a0' },
    ]);
    const counts = subtaskCounts(state);
    expect(counts.get('trip')).toEqual({ done: 1, total: 3 });
    expect(counts.get('paint')).toEqual({ done: 0, total: 1 });
    expect(counts.get('milk')).toBeUndefined();
  });
});

describe('subtaskHistoryLabels', () => {
  let n = 0;
  const entry = (
    recordType: HistoryEntry['recordType'],
    recordId: Id,
    change: HistoryEntry['change'],
    { ms = 1000 + n, authorId = 'me' }: { ms?: number; authorId?: Id } = {},
  ): HistoryEntry => {
    n += 1;
    return {
      opId: `op${String(n)}`,
      hlc: `${String(ms).padStart(15, '0')}:${String(n).padStart(6, '0')}:device`,
      authorId,
      action: `action${String(n)}`,
      replaces: null,
      flag: null,
      change,
      recordType,
      recordId,
    };
  };
  const added = (id: Id, title: string, ms: number): HistoryEntry[] => [
    entry('subtask', id, { kind: 'createSubtask', taskId: 'trip' }, { ms }),
    entry('subtask', id, { field: 'title', value: title, replaces: null }, { ms }),
    entry('subtask', id, { field: 'position', value: 'a0', replaces: null }, { ms }),
  ];

  test('adding a subtask is one entry naming it', () => {
    const entries = added('s1', 'Toothbrush', 1000);
    const labels = subtaskHistoryLabels(entries);
    expect(labels.get(entries[0]?.opId ?? '')).toEqual({
      key: 'history.subtaskAdded',
      params: { title: 'Toothbrush' },
    });
    expect(labels.get(entries[1]?.opId ?? '')).toBe('skip');
    expect(labels.get(entries[2]?.opId ?? '')).toBe('skip');
  });

  test('checking, renaming, moving and removing name the subtask as it was called then', () => {
    const checked = entry(
      'subtask',
      's1',
      { field: 'checked', value: true, replaces: null },
      { ms: 2000 },
    );
    const unchecked = entry(
      'subtask',
      's1',
      { field: 'checked', value: false, replaces: null },
      { ms: 3000 },
    );
    const renamed = entry(
      'subtask',
      's1',
      { field: 'title', value: 'Brush', replaces: null },
      { ms: 4000 },
    );
    const moved = entry(
      'subtask',
      's1',
      { field: 'position', value: 'Zz', replaces: null },
      { ms: 5000 },
    );
    const removed = entry('subtask', 's1', { kind: 'removeSubtask' }, { ms: 6000 });
    const labels = subtaskHistoryLabels([
      ...added('s1', 'Toothbrush', 1000),
      checked,
      unchecked,
      renamed,
      moved,
      removed,
    ]);
    expect([checked, unchecked, renamed, moved, removed].map((e) => labels.get(e.opId))).toEqual([
      { key: 'history.subtaskChecked', params: { title: 'Toothbrush' } },
      { key: 'history.subtaskUnchecked', params: { title: 'Toothbrush' } },
      { key: 'history.subtaskRenamed', params: { title: 'Brush' } },
      { key: 'history.subtaskMoved', params: { title: 'Brush' } },
      { key: 'history.subtaskRemoved', params: { title: 'Brush' } },
    ]);
  });

  test('a move that gave its neighbours new keys too is one entry, for the moved subtask', () => {
    const neighbour = entry(
      'subtask',
      's2',
      { field: 'position', value: 'a2', replaces: null },
      { ms: 5000 },
    );
    const moved = entry(
      'subtask',
      's1',
      { field: 'position', value: 'a1', replaces: null },
      { ms: 5000 },
    );
    const labels = subtaskHistoryLabels([
      ...added('s1', 'Toothbrush', 1000),
      ...added('s2', 'Charger', 1001),
      neighbour,
      moved,
    ]);
    expect(labels.get(neighbour.opId)).toBe('skip');
    expect(labels.get(moved.opId)).toEqual({
      key: 'history.subtaskMoved',
      params: { title: 'Toothbrush' },
    });
  });

  test("task and link entries aren't labelled here", () => {
    const rename = entry('task', 'trip', { field: 'title', value: 'Pack', replaces: null });
    const link = entry('link', 'l1', { field: 'reason', value: 'x', replaces: null });
    const labels = subtaskHistoryLabels([rename, link]);
    expect(labels.size).toBe(0);
  });
});
