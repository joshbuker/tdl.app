import type { Me } from '@tdl/app-core';
import type { Id, Recurrence, Role, ShareTarget } from '@tdl/domain';
import type { DeviceState } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import { rowActions, type RowAction } from './row-actions.ts';
import { taskDetailView } from './task-detail-display.ts';

const me: Me = { userId: 'me', username: 'alice', defaultListId: 'inbox' };
const ctx = {
  timeZone: 'UTC',
  now: Temporal.Instant.from('2026-12-31T12:00:00Z'),
  tagOrder: [] as Id[],
};
const AT = '2026-12-31T00:00:00.000Z';
const daily: Recurrence = { kind: 'fixed', unit: 'day', every: 1, anchor: '2026-12-31' };

/** "Water plants" (`water`, every day), its completed twin (`done`) and "Buy milk" (`milk`), in a list of `ownerId`. */
function stateOf(
  ownerId: Id,
  grant?: { role: Exclude<Role, 'owner'>; target: ShareTarget },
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
  state.lists.set('home', {
    id: 'home',
    title: 'Home',
    ownerId,
    color: '',
    icon: '',
    editorsCanShare: false,
    createdAt: AT,
  });
  const add = (id: Id, recurrence: Recurrence | null, completedAt: string | null = null): void => {
    state.tasks.set(id, {
      id,
      listId: 'home',
      title: id,
      notes: '',
      completedAt,
      schedule: recurrence === null ? null : '2026-12-31',
      duration: null,
      deadline: null,
      prioritizeDate: null,
      recurrence,
      occurrence: null,
      outcome: null,
      createdAt: AT,
    });
  };
  add('milk', null);
  add('water', daily);
  add('done', daily, AT);
  if (grant !== undefined) state.grants.set('g', { id: 'g', userId: me.userId, ...grant });
  return state;
}

/** What task detail's ⋯ menu offers of the same actions, with Open, which needs no right. */
function inTaskDetail(state: DeviceState, taskId: Id): RowAction[] {
  const view = taskDetailView(state, me, taskId, new Map(), ctx);
  if (view === null) throw new Error('not seen');
  const repeating = view.recurring && view.editable && !view.done;
  return [
    'open',
    ...(repeating ? (['skip', 'completeForever'] as const) : []),
    ...(view.canDelete ? (['delete'] as const) : []),
  ];
}

describe('rowActions', () => {
  test('the owner can open and delete a task, and skip or complete forever one that repeats', () => {
    const state = stateOf(me.userId);
    expect(rowActions(state, me.userId, 'milk')).toEqual(['open', 'delete']);
    expect(rowActions(state, me.userId, 'water')).toEqual([
      'open',
      'skip',
      'completeForever',
      'delete',
    ]);
  });

  test('one that is completed has no occurrence to skip or complete', () => {
    expect(rowActions(stateOf(me.userId), me.userId, 'done')).toEqual(['open', 'delete']);
  });

  test('a viewer can only open it', () => {
    const state = stateOf('bob', { role: 'viewer', target: { kind: 'list', id: 'home' } });
    for (const id of ['milk', 'water', 'done']) {
      expect(rowActions(state, me.userId, id)).toEqual(['open']);
    }
  });

  test.each([
    ['of the list', { kind: 'list', id: 'home' }],
    ['of one task', { kind: 'task', id: 'water' }],
  ] as const)('an editor %s has what task detail gives them', (_, target) => {
    const state = stateOf('bob', { role: 'editor', target });
    const actions = rowActions(state, me.userId, 'water');
    expect(actions).toEqual(inTaskDetail(state, 'water'));
    expect(actions).toContain('skip');
  });
});
