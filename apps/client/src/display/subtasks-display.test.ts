import type { Id } from '@tdl/domain';
import type { DeviceState } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import { subtaskCounts, subtasksView } from './subtasks-display.ts';

const at = (n: number): string => new Date(Date.UTC(2026, 11, 24, 0, 0, n)).toISOString();

function stateWith(
  subtasks: { id: Id; taskId?: Id; title: string; position: string; checked?: boolean }[],
): DeviceState {
  const state: DeviceState = {
    lists: new Map(),
    tasks: new Map(),
    links: new Map(),
    subtasks: new Map(),
    tags: new Map(),
    taggings: new Map(),
    deletedTagTitles: new Map(),
    grants: new Map(),
    settings: new Map(),
    trash: {
      tasks: new Map(),
      lists: new Map(),
      links: new Map(),
      subtasks: new Map(),
      taggings: new Map(),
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
