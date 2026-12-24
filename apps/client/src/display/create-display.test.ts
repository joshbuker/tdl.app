import type { Me, TaskHit } from '@tdl/app-core';
import { DEFAULT_SETTINGS, type Id, type Person } from '@tdl/domain';
import type { DeviceState } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import {
  canAddHere,
  createDefaults,
  createListOptions,
  duplicateRows,
  presetListIdOf,
} from './create-display.ts';

const at = (n: number): string => new Date(Date.UTC(2026, 11, 15, 0, 0, n)).toISOString();

const me: Me = { userId: 'me', username: 'alice', defaultListId: 'inbox' };
const noPeople = new Map<Id, Person>();

function syncedState(): DeviceState {
  const state: DeviceState = {
    lists: new Map(),
    tasks: new Map(),
    links: new Map(),
    grants: new Map(),
    settings: new Map(),
  };
  addList(state, 'inbox', 'Inbox');
  return state;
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

function addTask(state: DeviceState, id: Id, title: string, listId = 'inbox', done = false): void {
  state.tasks.set(id, {
    id,
    listId,
    title,
    notes: '',
    completedAt: done ? at(100) : null,
    createdAt: at(state.tasks.size),
  });
}

function shareList(state: DeviceState, listId: Id, role: 'editor' | 'viewer'): void {
  state.grants.set(`g-${listId}`, {
    id: `g-${listId}`,
    userId: me.userId,
    target: { kind: 'list', id: listId },
    role,
  });
}

const hit = (taskId: Id, done = false): TaskHit => ({
  taskId,
  titleMatch: true,
  excerpt: null,
  done,
});

describe('createDefaults', () => {
  test("the preset's list", () => {
    const state = syncedState();
    addList(state, 'groceries', 'Groceries');

    const defaults = createDefaults(
      { kind: 'plain', presetListId: 'groceries' },
      state,
      me,
      DEFAULT_SETTINGS,
    );

    expect(defaults).toEqual({ listId: 'groceries' });
  });

  test('the default list when the preset has no list of its own', () => {
    const state = syncedState();

    expect(
      createDefaults({ kind: 'plain', presetListId: null }, state, me, DEFAULT_SETTINGS),
    ).toEqual({ listId: 'inbox' });
  });

  test("the default list when the user can't add to the preset's list", () => {
    const state = syncedState();
    addList(state, 'house', 'House', 'bob');
    shareList(state, 'house', 'viewer');

    expect(
      createDefaults({ kind: 'plain', presetListId: 'house' }, state, me, DEFAULT_SETTINGS),
    ).toEqual({ listId: 'inbox' });
  });

  test("the default list when the preset's list isn't on the device", () => {
    expect(
      createDefaults({ kind: 'plain', presetListId: 'gone' }, syncedState(), me, DEFAULT_SETTINGS),
    ).toEqual({ listId: 'inbox' });
  });

  test("linked: the task's list", () => {
    const state = syncedState();
    addList(state, 'house', 'House');
    addTask(state, 'fence', 'Paint fence', 'house');

    expect(
      createDefaults(
        { kind: 'linked', taskId: 'fence', side: 'prerequisite' },
        state,
        me,
        DEFAULT_SETTINGS,
      ),
    ).toEqual({ listId: 'house' });
  });

  test("linked: the default list when the user can't add to the task's list", () => {
    const state = syncedState();
    addList(state, 'house', 'House', 'bob');
    shareList(state, 'house', 'viewer');
    addTask(state, 'fence', 'Paint fence', 'house');

    expect(
      createDefaults(
        { kind: 'linked', taskId: 'fence', side: 'postrequisite' },
        state,
        me,
        DEFAULT_SETTINGS,
      ),
    ).toEqual({ listId: 'inbox' });
  });

  test("linked: the default list for a task shared on its own, whose list isn't on the device", () => {
    const state = syncedState();
    addTask(state, 'fence', 'Paint fence', 'bobs');

    expect(
      createDefaults(
        { kind: 'linked', taskId: 'fence', side: 'prerequisite' },
        state,
        me,
        DEFAULT_SETTINGS,
      ),
    ).toEqual({ listId: 'inbox' });
  });
});

describe('presetListIdOf', () => {
  test("a list's preset is its list; other presets and pages have none", () => {
    expect(presetListIdOf('list-house')).toBe('house');
    expect(presetListIdOf('inbox')).toBeNull();
    expect(presetListIdOf('all')).toBeNull();
    expect(presetListIdOf(undefined)).toBeNull();
    expect(presetListIdOf(['list-house'])).toBeNull();
  });
});

describe('canAddHere', () => {
  test('anywhere without a list of its own: tasks go to the default list', () => {
    expect(canAddHere(syncedState(), me, null)).toBe(true);
  });

  test('on a list the user can add to, but not one they only view', () => {
    const state = syncedState();
    addList(state, 'mine', 'Mine');
    addList(state, 'house', 'House', 'bob');
    shareList(state, 'house', 'viewer');
    addList(state, 'work', 'Work', 'bob');
    shareList(state, 'work', 'editor');

    expect(canAddHere(state, me, 'mine')).toBe(true);
    expect(canAddHere(state, me, 'work')).toBe(true);
    expect(canAddHere(state, me, 'house')).toBe(false);
  });
});

describe('createListOptions', () => {
  test('the lists the user can add to, by title, with who owns the shared ones', () => {
    const state = syncedState();
    addList(state, 'work', 'Work', 'bob');
    shareList(state, 'work', 'editor');
    addList(state, 'house', 'House', 'bob');
    shareList(state, 'house', 'viewer');
    addList(state, 'garden', 'Garden');

    const options = createListOptions(state, me, noPeople);

    expect(options.map((list) => [list.title, list.owner])).toEqual([
      ['Garden', null],
      ['Inbox', null],
      ['Work', { id: 'bob', person: null }],
    ]);
  });
});

describe('duplicateRows', () => {
  test('each match with its title, list and whether it is done, in the order found', () => {
    const state = syncedState();
    addList(state, 'house', 'House');
    addTask(state, 'boiler', 'Call plumber about the boiler', 'house');
    addTask(state, 'leak', 'Call plumber about leak', 'house', true);

    const view = duplicateRows([hit('boiler'), hit('leak', true)], state, 5);

    expect(view).toEqual({
      rows: [
        { taskId: 'boiler', title: 'Call plumber about the boiler', done: false, list: 'House' },
        { taskId: 'leak', title: 'Call plumber about leak', done: true, list: 'House' },
      ],
      total: 2,
      more: 0,
    });
  });

  test('at most `limit`, counting the rest', () => {
    const state = syncedState();
    const hits = ['a', 'b', 'c', 'd', 'e'].map((id) => {
      addTask(state, id, `Buy ${id}`);
      return hit(id);
    });

    const view = duplicateRows(hits, state, 3);

    expect(view.rows.map((row) => row.taskId)).toEqual(['a', 'b', 'c']);
    expect(view).toMatchObject({ total: 5, more: 2 });
  });

  test("a task no longer on the device is left out; a list that isn't has no name", () => {
    const state = syncedState();
    addTask(state, 'shared', 'Buy milk', 'bobs');

    const view = duplicateRows([hit('gone'), hit('shared')], state, 5);

    expect(view.rows).toEqual([{ taskId: 'shared', title: 'Buy milk', done: false, list: null }]);
    expect(view.total).toBe(1);
  });
});
