import type { Me } from '@tdl/app-core';
import {
  contrastText,
  DEFAULT_LIST_ICON,
  DEFAULT_PRESET_VIEW,
  listColor,
  listPresetId,
  type Id,
} from '@tdl/domain';
import type { DeviceState } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import { listIcon } from '../shell/list-icons.ts';
import { presetHeaderView, presetPageView, type ListedPreset } from './preset-display.ts';

const ctx = { timeZone: 'UTC', now: Temporal.Instant.from('2026-12-15T12:00:00Z') };

const at = (n: number): string => new Date(Date.UTC(2026, 11, 15, 0, 0, n)).toISOString();

/** A list's preset. */
const listPreset = (listId: Id): ListedPreset => listPresetId(listId) as ListedPreset;

const me: Me = { userId: 'me', username: 'alice', defaultListId: 'inbox' };

function emptyState(): DeviceState {
  return {
    lists: new Map(),
    tasks: new Map(),
    links: new Map(),
    grants: new Map(),
    settings: new Map(),
  };
}

function addList(state: DeviceState, id: Id, title: string, ownerId: Id = me.userId): void {
  state.lists.set(id, {
    id,
    title,
    ownerId,
    color: '',
    icon: '',
    editorsCanShare: false,
    createdAt: at(0),
  });
}

function addTask(state: DeviceState, id: Id, title: string, listId: Id, completed = false): void {
  state.tasks.set(id, {
    id,
    listId,
    title,
    notes: '',
    completedAt: completed ? at(100) : null,
    schedule: null,
    duration: null,
    deadline: null,
    prioritizeDate: null,
    createdAt: at(state.tasks.size),
  });
}

/** After the first sync: the user's default list is on the device. */
function syncedState(): DeviceState {
  const state = emptyState();
  addList(state, 'inbox', 'Inbox');
  return state;
}

describe('presetPageView', () => {
  test('a list not on the device is loading before the first sync, and not found after it', () => {
    const preset = listPreset('house');
    expect(presetPageView(emptyState(), me, preset, DEFAULT_PRESET_VIEW, ctx).content).toBe(
      'loading',
    );
    expect(presetPageView(syncedState(), me, preset, DEFAULT_PRESET_VIEW, ctx).content).toBe(
      'not-found',
    );
  });

  test('built-in presets are loading until the first sync', () => {
    expect(presetPageView(emptyState(), me, 'all', DEFAULT_PRESET_VIEW, ctx).content).toBe(
      'loading',
    );
    expect(presetPageView(syncedState(), me, 'all', DEFAULT_PRESET_VIEW, ctx).content).toBe(
      'found',
    );
  });

  test('Inbox is named by its key, and new tasks go to the default list', () => {
    const view = presetPageView(syncedState(), me, 'inbox', DEFAULT_PRESET_VIEW, ctx);
    expect(view.titleKey).toBe('presets.inbox');
    expect(view.title).toBeNull();
    expect(view.addToListId).toBe(me.defaultListId);
  });

  test("a list preset is named by the list's title, and new tasks go to the list", () => {
    const state = syncedState();
    addList(state, 'house', 'House');
    const view = presetPageView(state, me, listPreset('house'), DEFAULT_PRESET_VIEW, ctx);
    expect(view.titleKey).toBeNull();
    expect(view.title).toBe('House');
    expect(view.addToListId).toBe('house');
    expect(view.sharedBy).toBeNull();
  });

  test("All tasks and Shared with me don't take new tasks", () => {
    expect(
      presetPageView(syncedState(), me, 'all', DEFAULT_PRESET_VIEW, ctx).addToListId,
    ).toBeNull();
    expect(
      presetPageView(syncedState(), me, 'shared', DEFAULT_PRESET_VIEW, ctx).addToListId,
    ).toBeNull();
  });

  test("a viewer's list doesn't take new tasks, and says who shares it", () => {
    const state = syncedState();
    addList(state, 'house', 'House', 'bob');
    state.grants.set('g1', {
      id: 'g1',
      userId: me.userId,
      target: { kind: 'list', id: 'house' },
      role: 'viewer',
    });
    const view = presetPageView(state, me, listPreset('house'), DEFAULT_PRESET_VIEW, ctx);
    expect(view.addToListId).toBeNull();
    expect(view.sharedBy).toBe('bob');
  });

  test('All tasks rows carry their list, with its icon and colours, when the tasks span two lists', () => {
    const state = syncedState();
    addList(state, 'groceries', 'Groceries');
    addList(state, 'house', 'House');
    const house = state.lists.get('house');
    if (house !== undefined) state.lists.set('house', { ...house, color: '#ffee58', icon: 'home' });
    addTask(state, 'milk', 'Buy milk', 'groceries');
    addTask(state, 'fence', 'Paint fence', 'house');
    expect(presetPageView(state, me, 'all', DEFAULT_PRESET_VIEW, ctx).rows).toEqual([
      {
        id: 'milk',
        title: 'Buy milk',
        completed: false,
        completedAt: null,
        nextUp: true,
        list: {
          id: 'groceries',
          title: 'Groceries',
          icon: listIcon(DEFAULT_LIST_ICON),
          color: listColor({ id: 'groceries', color: '' }),
          textColor: contrastText(listColor({ id: 'groceries', color: '' })),
        },
      },
      {
        id: 'fence',
        title: 'Paint fence',
        completed: false,
        completedAt: null,
        nextUp: true,
        list: {
          id: 'house',
          title: 'House',
          icon: listIcon('home'),
          color: '#ffee58',
          textColor: '#000000',
        },
      },
    ]);
  });

  test("rows don't carry their list when the tasks are all in one", () => {
    const state = syncedState();
    addList(state, 'house', 'House');
    addTask(state, 'paint', 'Buy paint', 'house');
    addTask(state, 'fence', 'Paint fence', 'house');
    const rows = presetPageView(state, me, 'all', DEFAULT_PRESET_VIEW, ctx).rows;
    expect(rows.map((row) => row.list)).toEqual([null, null]);
  });

  test('rows mark next-up and completed tasks, with when they were completed', () => {
    const state = syncedState();
    addTask(state, 'paint', 'Buy paint', 'inbox');
    addTask(state, 'fence', 'Paint fence', 'inbox');
    addTask(state, 'done', 'Done', 'inbox', true);
    state.links.set('l1', {
      id: 'l1',
      prerequisiteId: 'paint',
      postrequisiteId: 'fence',
      kind: 'hard',
      reason: '',
      createdAt: at(0),
    });
    const shown = { ...DEFAULT_PRESET_VIEW, showCompleted: true };
    const rows = presetPageView(state, me, 'inbox', shown, ctx).rows;
    expect(
      rows.map(({ id, completed, completedAt, nextUp }) => ({
        id,
        completed,
        completedAt,
        nextUp,
      })),
    ).toEqual([
      { id: 'paint', completed: false, completedAt: null, nextUp: true },
      { id: 'fence', completed: false, completedAt: null, nextUp: false },
      { id: 'done', completed: true, completedAt: at(100), nextUp: false },
    ]);
  });

  test('with no tasks, the empty state says what belongs here', () => {
    expect(presetPageView(syncedState(), me, 'inbox', DEFAULT_PRESET_VIEW, ctx).empty).toEqual({
      kind: 'nothing',
      messageKey: 'empty.inbox',
    });
    const state = syncedState();
    addList(state, 'house', 'House');
    expect(presetPageView(state, me, listPreset('house'), DEFAULT_PRESET_VIEW, ctx).empty).toEqual({
      kind: 'nothing',
      messageKey: 'empty.list',
    });
  });

  test('when the toggles hide every task, the empty state says how many', () => {
    const state = syncedState();
    addTask(state, 'done', 'Done', 'inbox', true);
    // Completed tasks are hidden by default.
    const view = presetPageView(state, me, 'inbox', DEFAULT_PRESET_VIEW, ctx);
    expect(view.rows).toEqual([]);
    expect(view.empty).toEqual({ kind: 'filtered', hiddenCount: 1 });
    const shown = { ...DEFAULT_PRESET_VIEW, showCompleted: true };
    expect(presetPageView(state, me, 'inbox', shown, ctx).empty).toBeNull();
  });
});

describe('presetHeaderView', () => {
  test('Inbox and lists offer sharing their list; other presets offer nothing', () => {
    const state = syncedState();
    addList(state, 'house', 'House');
    expect(presetHeaderView(state, me, 'inbox')).toEqual({ shareListId: 'inbox', sharedBy: null });
    expect(presetHeaderView(state, me, listPresetId('house'))).toEqual({
      shareListId: 'house',
      sharedBy: null,
    });
    expect(presetHeaderView(state, me, 'all')).toEqual({ shareListId: null, sharedBy: null });
    expect(presetHeaderView(state, me, 'today')).toEqual({ shareListId: null, sharedBy: null });
  });

  test("a list that isn't on the device offers nothing", () => {
    expect(presetHeaderView(syncedState(), me, listPresetId('gone'))).toEqual({
      shareListId: null,
      sharedBy: null,
    });
  });

  test('a list someone else owns says who shares it', () => {
    const state = syncedState();
    addList(state, 'house', 'House', 'bob');
    state.grants.set('g1', {
      id: 'g1',
      userId: me.userId,
      target: { kind: 'list', id: 'house' },
      role: 'editor',
    });
    expect(presetHeaderView(state, me, listPresetId('house'))).toEqual({
      shareListId: 'house',
      sharedBy: 'bob',
    });
  });
});
