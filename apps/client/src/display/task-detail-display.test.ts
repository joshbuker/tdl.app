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
    schedule: null,
    duration: null,
    deadline: null,
    prioritizeDate: null,
    createdAt: at(state.tasks.size),
  });
}

function link(
  state: DeviceState,
  id: Id,
  prerequisiteId: Id,
  postrequisiteId: Id,
  { kind = 'hard', reason = '' }: { kind?: 'hard' | 'soft'; reason?: string } = {},
): void {
  state.links.set(id, {
    id,
    prerequisiteId,
    postrequisiteId,
    kind,
    reason,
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
    link(state, 'l1', 'paint', 'fence', { reason: 'Need the right color first' });
    link(state, 'l2', 'colour', 'fence');
    link(state, 'l3', 'fence', 'brushes');

    const view = taskDetailView(state, me, 'fence', noPeople);

    expect(view?.prerequisites).toEqual([
      {
        linkId: 'l1',
        taskId: 'paint',
        title: 'Buy paint',
        reason: 'Need the right color first',
        done: false,
        nextUp: true,
        openPrerequisites: 0,
        inLoop: false,
        redundant: false,
        editable: true,
      },
      {
        linkId: 'l2',
        taskId: 'colour',
        title: 'Pick a colour',
        reason: '',
        done: true,
        nextUp: false,
        openPrerequisites: 0,
        inLoop: false,
        redundant: false,
        editable: true,
      },
    ]);
    expect(view?.postrequisites).toEqual([
      {
        linkId: 'l3',
        taskId: 'brushes',
        title: 'Sell old brushes',
        reason: '',
        done: false,
        nextUp: false,
        openPrerequisites: 1,
        inLoop: false,
        redundant: false,
        editable: true,
      },
    ]);
  });

  test("progress of the task's prerequisites, directly or through others", () => {
    const state = syncedState();
    addTask(state, 'remodel', 'Kitchen remodel done');
    addTask(state, 'cabinets', 'Fit cabinets');
    addTask(state, 'order', 'Order cabinets', 'inbox', true);
    addTask(state, 'measure', 'Measure', 'inbox', true);
    addTask(state, 'tiles', 'Pick tiles');
    link(state, 'l1', 'cabinets', 'remodel');
    link(state, 'l2', 'order', 'cabinets');
    link(state, 'l3', 'measure', 'order');
    link(state, 'l4', 'tiles', 'remodel', { kind: 'soft' });

    const view = taskDetailView(state, me, 'remodel', noPeople);

    expect(view?.progress).toEqual({ total: 4, done: 2, nextUp: 2 });
    // Only "Fit cabinets": the soft link doesn't block.
    expect(view?.openPrerequisites).toBe(1);
    expect(taskDetailView(state, me, 'measure', noPeople)).toMatchObject({
      progress: null,
      openPrerequisites: 0,
    });
  });

  test('progress counts only prerequisites the user can see', () => {
    const state = syncedState();
    addList(state, 'house', 'House', 'bob');
    shareList(state, 'house', 'editor');
    addList(state, 'bobs', "Bob's", 'bob');
    addTask(state, 'fence', 'Paint fence', 'house');
    addTask(state, 'paid', 'Get paid', 'bobs');
    link(state, 'l1', 'paid', 'fence');

    expect(taskDetailView(state, me, 'fence', noPeople)).toMatchObject({
      progress: null,
      openPrerequisites: 0,
    });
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

  test('a link can be changed only when the user may edit the tasks at both ends', () => {
    const state = syncedState();
    addList(state, 'house', 'House', 'bob');
    shareList(state, 'house', 'editor');
    addList(state, 'shed', 'Shed', 'bob');
    state.grants.set('g-shed', {
      id: 'g-shed',
      userId: me.userId,
      target: { kind: 'list', id: 'shed' },
      role: 'viewer',
    });
    addTask(state, 'fence', 'Paint fence', 'house');
    addTask(state, 'paint', 'Buy paint');
    addTask(state, 'ladder', 'Fetch ladder', 'shed');
    link(state, 'l1', 'paint', 'fence');
    link(state, 'l2', 'ladder', 'fence');

    const links = taskDetailView(state, me, 'fence', noPeople)?.prerequisites;
    expect(links?.map((l) => [l.title, l.editable])).toEqual([
      ['Buy paint', true],
      ['Fetch ladder', false],
    ]);
    // Nothing is editable from a task the user can only view.
    const fromLadder = taskDetailView(state, me, 'ladder', noPeople)?.postrequisites;
    expect(fromLadder?.map((l) => l.editable)).toEqual([false]);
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
