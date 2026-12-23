import type { Me } from '@tdl/app-core';
import { contrastText, DEFAULT_LIST_ICON, listColor, type Id, type Person } from '@tdl/domain';
import type { DeviceState } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import { listIcon } from '../shell/list-icons.ts';
import { taskDetailView } from './task-detail-display.ts';

const at = (n: number): string => new Date(Date.UTC(2026, 11, 15, 0, 0, n)).toISOString();

const me: Me = { userId: 'me', username: 'alice', defaultListId: 'inbox' };
const bob: Person = { id: 'bob', username: 'bob', givenName: 'Bob', familyName: 'Builder' };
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

function link(state: DeviceState, id: Id, prerequisiteId: Id, postrequisiteId: Id): void {
  state.links.set(id, {
    id,
    prerequisiteId,
    postrequisiteId,
    kind: 'hard',
    reason: '',
    createdAt: at(0),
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

describe('taskDetailView', () => {
  test("the task's title, notes, completion and list", () => {
    const state = syncedState();
    addTask(state, 'fence', 'Paint fence');
    const fence = state.tasks.get('fence');
    if (fence !== undefined) state.tasks.set('fence', { ...fence, notes: 'Two coats' });
    const color = listColor({ id: 'inbox', color: '' });

    const view = taskDetailView(state, me, 'fence', noPeople);

    expect(view).toMatchObject({
      id: 'fence',
      title: 'Paint fence',
      notes: 'Two coats',
      done: false,
      editable: true,
      canShare: true,
      list: {
        id: 'inbox',
        title: 'Inbox',
        icon: listIcon(DEFAULT_LIST_ICON),
        color,
        textColor: contrastText(color),
        owner: null,
      },
    });
  });

  test('prerequisites and postrequisites by title, with done ones flagged', () => {
    const state = syncedState();
    addTask(state, 'fence', 'Paint fence');
    addTask(state, 'paint', 'Buy paint');
    addTask(state, 'colour', 'Pick a colour', 'inbox', true);
    addTask(state, 'brushes', 'Sell old brushes');
    link(state, 'l1', 'paint', 'fence');
    link(state, 'l2', 'colour', 'fence');
    link(state, 'l3', 'fence', 'brushes');

    const view = taskDetailView(state, me, 'fence', noPeople);

    expect(view?.prerequisites).toEqual([
      {
        linkId: 'l1',
        taskId: 'paint',
        title: 'Buy paint',
        done: false,
        inLoop: false,
        redundant: false,
      },
      {
        linkId: 'l2',
        taskId: 'colour',
        title: 'Pick a colour',
        done: true,
        inLoop: false,
        redundant: false,
      },
    ]);
    expect(view?.postrequisites).toEqual([
      {
        linkId: 'l3',
        taskId: 'brushes',
        title: 'Sell old brushes',
        done: false,
        inLoop: false,
        redundant: false,
      },
    ]);
  });

  test('flags redundant links', () => {
    const state = syncedState();
    for (const [id, title] of [
      ['a', 'A'],
      ['b', 'B'],
      ['c', 'C'],
    ])
      addTask(state, id ?? '', title ?? '');
    link(state, 'ab', 'a', 'b');
    link(state, 'bc', 'b', 'c');
    link(state, 'ac', 'a', 'c');

    expect(taskDetailView(state, me, 'a', noPeople)?.postrequisites).toMatchObject([
      { linkId: 'ab', redundant: false },
      { linkId: 'ac', redundant: true },
    ]);
  });

  test('flags links in a loop', () => {
    const state = syncedState();
    addTask(state, 'a', 'A');
    addTask(state, 'b', 'B');
    link(state, 'ab', 'a', 'b');
    link(state, 'ba', 'b', 'a');

    const view = taskDetailView(state, me, 'a', noPeople);

    expect(view?.prerequisites).toMatchObject([{ linkId: 'ba', inLoop: true }]);
    expect(view?.postrequisites).toMatchObject([{ linkId: 'ab', inLoop: true }]);
  });

  test("linked tasks the user can't see aren't listed", () => {
    const state = syncedState();
    addList(state, 'house', 'House', 'bob');
    shareList(state, 'house', 'editor');
    addList(state, 'bobs', "Bob's", 'bob');
    addTask(state, 'fence', 'Paint fence', 'house');
    addTask(state, 'paid', 'Get paid', 'bobs');
    link(state, 'l1', 'paid', 'fence');

    expect(taskDetailView(state, me, 'fence', noPeople)?.prerequisites).toEqual([]);
  });

  test("null for a task the user can't see, or that isn't on the device", () => {
    const state = syncedState();
    addList(state, 'bobs', "Bob's", 'bob');
    addTask(state, 'paid', 'Get paid', 'bobs');

    expect(taskDetailView(state, me, 'paid', noPeople)).toBeNull();
    expect(taskDetailView(state, me, 'missing', noPeople)).toBeNull();
  });

  test("a viewer can't edit, move or share it", () => {
    const state = syncedState();
    addList(state, 'house', 'House', 'bob');
    shareList(state, 'house', 'viewer');
    addTask(state, 'fence', 'Paint fence', 'house');

    const view = taskDetailView(state, me, 'fence', new Map([['bob', bob]]));

    expect(view).toMatchObject({ editable: false, canShare: false, moveTo: [] });
    expect(view?.list?.owner).toEqual({ id: 'bob', person: bob });
  });

  test('the lists it can move to, by title, each with its owner when not the user', () => {
    const state = syncedState();
    addList(state, 'work', 'Work');
    addList(state, 'groceries', 'Groceries');
    addList(state, 'house', 'House', 'bob');
    shareList(state, 'house', 'editor');
    addList(state, 'viewed', 'Viewed', 'bob');
    shareList(state, 'viewed', 'viewer');
    addTask(state, 'fence', 'Paint fence');

    const view = taskDetailView(state, me, 'fence', new Map([['bob', bob]]));

    expect(view?.moveTo.map((list) => [list.id, list.owner])).toEqual([
      ['groceries', null],
      ['house', { id: 'bob', person: bob }],
      ['work', null],
    ]);
  });

  test('an owner not known yet has no person', () => {
    const state = syncedState();
    addList(state, 'house', 'House', 'bob');
    shareList(state, 'house', 'editor');
    addTask(state, 'fence', 'Paint fence', 'house');

    expect(taskDetailView(state, me, 'fence', noPeople)?.list?.owner).toEqual({
      id: 'bob',
      person: null,
    });
  });

  test("a task shared on its own, in a list that isn't on the device, has no list", () => {
    const state = syncedState();
    addTask(state, 'fence', 'Paint fence', 'bobs');
    state.grants.set('g1', {
      id: 'g1',
      userId: me.userId,
      target: { kind: 'task', id: 'fence' },
      role: 'editor',
    });

    const view = taskDetailView(state, me, 'fence', noPeople);

    expect(view).toMatchObject({ title: 'Paint fence', editable: true, list: null, moveTo: [] });
  });
});
