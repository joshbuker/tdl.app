import type { Me } from '@tdl/app-core';
import {
  contrastText,
  DEFAULT_LIST_ICON,
  listColor,
  parseDateValue,
  type DateValue,
  type Id,
  type Person,
  type Recurrence,
  type Task,
} from '@tdl/domain';
import type { DeviceState } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import { listIcon } from '../shell/list-icons.ts';
import type { DateTextOptions } from './date-text.ts';
import type { ViewContext } from './task-display.ts';
import {
  canEditTask,
  canMoveToNewList,
  detailDateLines,
  overdueOn,
  taskDetailView,
  titleLists,
  type TaskDetailView,
} from './task-detail-display.ts';

const at = (n: number): string => new Date(Date.UTC(2026, 11, 15, 0, 0, n)).toISOString();

const me: Me = { userId: 'me', username: 'alice', defaultListId: 'inbox' };
const bob: Person = { id: 'bob', username: 'bob', givenName: 'Bob', familyName: 'Builder' };
const noPeople = new Map<Id, Person>();
// Monday 2026-11-16, in London.
const ctx: ViewContext = {
  timeZone: 'Europe/London',
  now: Temporal.Instant.from('2026-11-16T12:00:00Z'),
  tagOrder: [],
};

function syncedState(): DeviceState {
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
    recurrence: null,
    occurrence: null,
    outcome: null,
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

describe('taskDetailView with a recurring task', () => {
  function repeatingState(): DeviceState {
    const state = syncedState();
    addTask(state, 'trash', 'Take out trash');
    addTask(state, 'bin', 'Buy bin bags');
    addTask(state, 'plain', 'Plain');
    const t = state.tasks.get('trash');
    if (t === undefined) throw new Error('no task');
    state.tasks.set('trash', {
      ...t,
      schedule: '2026-11-16',
      recurrence: {
        kind: 'fixed',
        unit: 'week',
        every: 1,
        weekdays: ['mon'],
        anchor: '2026-11-16',
      },
    });
    link(state, 'l1', 'bin', 'trash');
    return state;
  }

  test('lists its links, marked ignored, and flags that it repeats with links', () => {
    const view = taskDetailView(repeatingState(), me, 'trash', noPeople, ctx);

    expect(view?.repeatsWithLinks).toBe(true);
    expect(view?.prerequisites).toMatchObject([{ linkId: 'l1', taskId: 'bin', ignored: true }]);
    // The link blocks nothing.
    expect(view?.openPrerequisites).toBe(0);
  });

  test('the task at the other end still lists the link, marked ignored, and is not blocked', () => {
    const view = taskDetailView(repeatingState(), me, 'bin', noPeople, ctx);

    expect(view?.repeatsWithLinks).toBe(false);
    expect(view?.postrequisites).toMatchObject([{ linkId: 'l1', taskId: 'trash', ignored: true }]);
  });

  test('Remove links is offered only when the user may remove one of the links', () => {
    const state = repeatingState();
    expect(taskDetailView(state, me, 'trash', noPeople, ctx)?.canRemoveLinks).toBe(true);
    // Their only link now goes to a task they can only view.
    addList(state, 'house', 'House', 'bob');
    shareList(state, 'house', 'viewer');
    addTask(state, 'fence', 'Paint fence', 'house');
    state.links.clear();
    link(state, 'l3', 'fence', 'trash');

    const view = taskDetailView(state, me, 'trash', noPeople, ctx);

    expect(view).toMatchObject({ repeatsWithLinks: true, canRemoveLinks: false });
  });

  test('a recurring task with no links, and a task with links but no rule, are not flagged', () => {
    const state = repeatingState();
    state.links.delete('l1');
    expect(taskDetailView(state, me, 'trash', noPeople, ctx)?.repeatsWithLinks).toBe(false);
    link(state, 'l2', 'bin', 'plain');
    const view = taskDetailView(state, me, 'plain', noPeople, ctx);
    expect(view?.repeatsWithLinks).toBe(false);
    expect(view?.prerequisites).toMatchObject([{ linkId: 'l2', ignored: false }]);
  });

  test('a link in the Trash does not count', () => {
    const state = repeatingState();
    const l = state.links.get('l1');
    if (l === undefined) throw new Error('no link');
    state.links.delete('l1');
    state.trash.links.set('l1', l);

    expect(taskDetailView(state, me, 'trash', noPeople, ctx)?.repeatsWithLinks).toBe(false);
  });
});

describe('taskDetailView', () => {
  test("the task's title, notes, completion and list", () => {
    const state = syncedState();
    addTask(state, 'fence', 'Paint fence');
    const fence = state.tasks.get('fence');
    if (fence !== undefined) state.tasks.set('fence', { ...fence, notes: 'Two coats' });
    const color = listColor({ id: 'inbox', color: '' });

    const view = taskDetailView(state, me, 'fence', noPeople, ctx);

    expect(view).toMatchObject({
      id: 'fence',
      title: 'Paint fence',
      notes: 'Two coats',
      done: false,
      editable: true,
      canShare: true,
      canDelete: true,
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

    const view = taskDetailView(state, me, 'fence', noPeople, ctx);

    expect(view?.prerequisites).toEqual([
      {
        linkId: 'l1',
        taskId: 'paint',
        title: 'Buy paint',
        kind: 'hard',
        reason: 'Need the right color first',
        done: false,
        nextUp: true,
        openPrerequisites: 0,
        inLoop: false,
        redundant: false,
        editable: true,
        ignored: false,
      },
      {
        linkId: 'l2',
        taskId: 'colour',
        title: 'Pick a colour',
        kind: 'hard',
        reason: '',
        done: true,
        nextUp: false,
        openPrerequisites: 0,
        inLoop: false,
        redundant: false,
        editable: true,
        ignored: false,
      },
    ]);
    expect(view?.postrequisites).toEqual([
      {
        linkId: 'l3',
        taskId: 'brushes',
        title: 'Sell old brushes',
        kind: 'hard',
        reason: '',
        done: false,
        nextUp: false,
        openPrerequisites: 1,
        inLoop: false,
        redundant: false,
        editable: true,
        ignored: false,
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

    const view = taskDetailView(state, me, 'remodel', noPeople, ctx);

    expect(view?.progress).toEqual({ total: 4, done: 2, nextUp: 2 });
    // Only "Fit cabinets": the soft link doesn't block.
    expect(view?.openPrerequisites).toBe(1);
    expect(taskDetailView(state, me, 'measure', noPeople, ctx)).toMatchObject({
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

    expect(taskDetailView(state, me, 'fence', noPeople, ctx)).toMatchObject({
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

    expect(taskDetailView(state, me, 'a', noPeople, ctx)?.postrequisites).toMatchObject([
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

    const view = taskDetailView(state, me, 'a', noPeople, ctx);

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

    const links = taskDetailView(state, me, 'fence', noPeople, ctx)?.prerequisites;
    expect(links?.map((l) => [l.title, l.editable])).toEqual([
      ['Buy paint', true],
      ['Fetch ladder', false],
    ]);
    // Nothing is editable from a task the user can only view.
    const fromLadder = taskDetailView(state, me, 'ladder', noPeople, ctx)?.postrequisites;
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

    expect(taskDetailView(state, me, 'fence', noPeople, ctx)?.prerequisites).toEqual([]);
  });

  test("null for a task the user can't see, or that isn't on the device", () => {
    const state = syncedState();
    addList(state, 'bobs', "Bob's", 'bob');
    addTask(state, 'paid', 'Get paid', 'bobs');

    expect(taskDetailView(state, me, 'paid', noPeople, ctx)).toBeNull();
    expect(taskDetailView(state, me, 'missing', noPeople, ctx)).toBeNull();
  });

  test("a viewer can't edit, move or share it", () => {
    const state = syncedState();
    addList(state, 'house', 'House', 'bob');
    shareList(state, 'house', 'viewer');
    addTask(state, 'fence', 'Paint fence', 'house');

    const view = taskDetailView(state, me, 'fence', new Map([['bob', bob]]), ctx);

    expect(view).toMatchObject({ editable: false, canShare: false, canDelete: false, moveTo: [] });
    expect(view?.list?.owner).toEqual({ id: 'bob', person: bob });
  });

  test("a list's editor can delete its tasks; an editor of the task alone can't", () => {
    const state = syncedState();
    addList(state, 'house', 'House', 'bob');
    shareList(state, 'house', 'editor');
    addTask(state, 'fence', 'Paint fence', 'house');
    addTask(state, 'roof', 'Fix roof', 'bobs');
    state.grants.set('g-roof', {
      id: 'g-roof',
      userId: me.userId,
      target: { kind: 'task', id: 'roof' },
      role: 'editor',
    });

    expect(taskDetailView(state, me, 'fence', noPeople, ctx)?.canDelete).toBe(true);
    expect(taskDetailView(state, me, 'roof', noPeople, ctx)).toMatchObject({
      editable: true,
      canDelete: false,
    });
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

    const view = taskDetailView(state, me, 'fence', new Map([['bob', bob]]), ctx);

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

    expect(taskDetailView(state, me, 'fence', noPeople, ctx)?.list?.owner).toEqual({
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

    const view = taskDetailView(state, me, 'fence', noPeople, ctx);

    expect(view).toMatchObject({ title: 'Paint fence', editable: true, list: null, moveTo: [] });
  });
});

describe('the lists a title being edited can name', () => {
  const titled = (state: DeviceState, taskId: Id): string[] =>
    titleLists(state, me, taskId, noPeople).map((list) => list.id);

  test("the task's own and those it can move to, and a new one, for its owner", () => {
    const state = syncedState();
    addList(state, 'work', 'Work');
    addList(state, 'viewed', 'Viewed', 'bob');
    shareList(state, 'viewed', 'viewer');
    addTask(state, 'fence', 'Paint fence');

    expect(titled(state, 'fence').sort()).toEqual(['inbox', 'work']);
    expect(canMoveToNewList(state, me, 'fence')).toBe(true);
  });

  test("in someone else's list, that one alone, and no new one", () => {
    const state = syncedState();
    addList(state, 'house', 'House', 'bob');
    shareList(state, 'house', 'editor');
    addTask(state, 'fence', 'Paint fence', 'house');

    expect(titled(state, 'fence')).toEqual(['house']);
    expect(canMoveToNewList(state, me, 'fence')).toBe(false);
  });

  test('those it could go to before too, as they are now, while they are on the device', () => {
    const state = syncedState();
    for (const id of ['work', 'garage', 'gone']) addList(state, id, id);
    addTask(state, 'fence', 'Paint fence');
    const before = titled(state, 'fence');
    const after = (): [Id, string][] =>
      titleLists(state, me, 'fence', noPeople, before).map((list) => [list.id, list.title]);
    // Each once, while it can still go there.
    expect(
      after()
        .map(([id]) => id)
        .sort(),
    ).toEqual(['garage', 'gone', 'inbox', 'work']);

    trashTask(state, 'fence', { at: '2026-12-24T12:00:00Z', by: me.userId });
    addList(state, 'garage', 'Shed');
    state.lists.delete('gone');
    expect(after().sort()).toEqual([
      ['garage', 'Shed'],
      ['inbox', 'Inbox'],
      ['work', 'work'],
    ]);
  });

  test('none for a task that has gone or is in the Trash', () => {
    const state = syncedState();
    addTask(state, 'fence', 'Paint fence');
    trashTask(state, 'fence', { at: '2026-12-24T12:00:00Z', by: me.userId });
    for (const id of ['fence', 'missing']) {
      expect(titled(state, id)).toEqual([]);
      expect(canMoveToNewList(state, me, id)).toBe(false);
    }
  });
});

/** Moves a live task to the Trash, as trashed by `by` at `at` (null: only through its list). */
function trashTask(state: DeviceState, id: Id, trashed: { at: string; by: Id } | null): void {
  const task = state.tasks.get(id);
  if (task === undefined) throw new Error(id);
  state.tasks.delete(id);
  state.trash.tasks.set(id, { ...task, trashed });
  for (const [linkId, l] of state.links) {
    if (l.prerequisiteId === id || l.postrequisiteId === id) {
      state.links.delete(linkId);
      state.trash.links.set(linkId, l);
    }
  }
}

describe('canEditTask', () => {
  test('a live task the user may edit, until it is trashed or no longer on the device', () => {
    const state = syncedState();
    addTask(state, 'fence', 'Paint fence');
    expect(canEditTask(state, me, 'fence')).toBe(true);
    trashTask(state, 'fence', { at: at(0), by: me.userId });
    expect(canEditTask(state, me, 'fence')).toBe(false);
    expect(canEditTask(state, me, 'gone')).toBe(false);
  });
});

describe('taskDetailView for a trashed task', () => {
  // Trashed three days before ctx.now.
  const threeDaysAgo = '2026-11-13T12:00:00Z';

  test('it shows read-only, with who trashed it, when, the days left and Restore', () => {
    const state = syncedState();
    addTask(state, 'fence', 'Paint fence');
    const fence = state.tasks.get('fence');
    if (fence !== undefined) state.tasks.set('fence', { ...fence, notes: 'Two coats' });
    trashTask(state, 'fence', { at: threeDaysAgo, by: me.userId });

    const view = taskDetailView(state, me, 'fence', noPeople, ctx);

    expect(view).toMatchObject({
      id: 'fence',
      title: 'Paint fence',
      notes: 'Two coats',
      done: false,
      editable: false,
      inTrash: true,
      canShare: false,
      canDelete: false,
      moveTo: [],
      list: { id: 'inbox', title: 'Inbox' },
      trash: {
        at: threeDaysAgo,
        trashedBy: { key: 'trash.you' },
        daysLeft: 27,
        restorable: true,
        deletable: true,
        listTitle: null,
      },
    });
  });

  test('a live task has no Trash notice, and is not in the Trash', () => {
    const state = syncedState();
    addTask(state, 'fence', 'Paint fence');
    expect(taskDetailView(state, me, 'fence', noPeople, ctx)).toMatchObject({
      inTrash: false,
      trash: null,
    });
  });

  test("in the Trash through a list that isn't on the device: read-only, with no notice to show", () => {
    // Shared on its own, from a list of bob's that isn't on the device and that bob trashed.
    const state = syncedState();
    addTask(state, 'fence', 'Paint fence', 'bobs');
    state.grants.set('g-fence', {
      id: 'g-fence',
      userId: me.userId,
      target: { kind: 'task', id: 'fence' },
      role: 'editor',
    });
    trashTask(state, 'fence', null);

    expect(taskDetailView(state, me, 'fence', noPeople, ctx)).toMatchObject({
      inTrash: true,
      trash: null,
      editable: false,
      canDelete: false,
    });
  });

  test("in the Trash with a list known only by its mark: the list's deleter and days left, without Restore", () => {
    const state = syncedState();
    addTask(state, 'fence', 'Paint fence', 'bobs');
    state.grants.set('g-fence', {
      id: 'g-fence',
      userId: me.userId,
      target: { kind: 'task', id: 'fence' },
      role: 'editor',
    });
    trashTask(state, 'fence', null);
    state.trash.listMarks.set('bobs', { at: threeDaysAgo, by: 'bob' });

    expect(taskDetailView(state, me, 'fence', new Map([['bob', bob]]), ctx)).toMatchObject({
      inTrash: true,
      editable: false,
      list: null,
      trash: {
        at: threeDaysAgo,
        trashedBy: { text: 'Bob Builder' },
        daysLeft: 27,
        restorable: false,
        deletable: false,
        listTitle: null,
      },
    });
  });

  test('its links are listed, read-only, whether the other end is live or trashed too', () => {
    const state = syncedState();
    addTask(state, 'fence', 'Paint fence');
    addTask(state, 'paint', 'Buy paint');
    addTask(state, 'brush', 'Buy a brush');
    addTask(state, 'stain', 'Stain fence');
    link(state, 'l1', 'paint', 'fence');
    link(state, 'l2', 'brush', 'fence');
    link(state, 'l3', 'fence', 'stain');
    trashTask(state, 'brush', { at: threeDaysAgo, by: me.userId });
    trashTask(state, 'fence', { at: threeDaysAgo, by: me.userId });

    const view = taskDetailView(state, me, 'fence', noPeople, ctx);

    expect(view?.prerequisites.map((l) => [l.title, l.done, l.editable])).toEqual([
      ['Buy a brush', false, false],
      ['Buy paint', false, false],
    ]);
    expect(view?.postrequisites.map((l) => [l.title, l.done, l.editable])).toEqual([
      ['Stain fence', false, false],
    ]);
  });

  test("named by whoever trashed it, once known; someone else's when only a list editor", () => {
    const state = syncedState();
    addList(state, 'house', 'House', 'bob');
    shareList(state, 'house', 'editor');
    addTask(state, 'fence', 'Paint fence', 'house');
    trashTask(state, 'fence', { at: threeDaysAgo, by: 'bob' });

    expect(taskDetailView(state, me, 'fence', noPeople, ctx)?.trash).toMatchObject({
      trashedBy: { key: 'trash.someone' },
      restorable: true,
      deletable: true,
    });
    expect(
      taskDetailView(state, me, 'fence', new Map([['bob', bob]]), ctx)?.trash?.trashedBy,
    ).toEqual({ text: 'Bob Builder' });
  });

  test("a viewer sees it in the Trash but can't restore or delete it", () => {
    const state = syncedState();
    addList(state, 'house', 'House', 'bob');
    shareList(state, 'house', 'viewer');
    addTask(state, 'fence', 'Paint fence', 'house');
    trashTask(state, 'fence', { at: threeDaysAgo, by: 'bob' });

    expect(taskDetailView(state, me, 'fence', noPeople, ctx)?.trash).toMatchObject({
      restorable: false,
      deletable: false,
    });
  });

  test("in a trashed list: the list's mark, restored with the list, never deleted on its own", () => {
    const state = syncedState();
    addList(state, 'house', 'House');
    addTask(state, 'fence', 'Paint fence', 'house');
    const house = state.lists.get('house');
    if (house === undefined) throw new Error('house');
    state.lists.delete('house');
    state.trash.lists.set('house', { ...house, trashed: { at: threeDaysAgo, by: me.userId } });
    trashTask(state, 'fence', null);

    expect(taskDetailView(state, me, 'fence', noPeople, ctx)).toMatchObject({
      list: { id: 'house', title: 'House' },
      trash: {
        at: threeDaysAgo,
        trashedBy: { key: 'trash.you' },
        daysLeft: 27,
        restorable: true,
        deletable: false,
        listTitle: 'House',
      },
    });
  });

  test("in a list someone else trashed, only the list's owner can restore it", () => {
    const state = syncedState();
    addList(state, 'house', 'House', 'bob');
    shareList(state, 'house', 'editor');
    addTask(state, 'fence', 'Paint fence', 'house');
    const house = state.lists.get('house');
    if (house === undefined) throw new Error('house');
    state.lists.delete('house');
    state.trash.lists.set('house', { ...house, trashed: { at: threeDaysAgo, by: 'bob' } });
    trashTask(state, 'fence', null);

    expect(taskDetailView(state, me, 'fence', noPeople, ctx)?.trash).toMatchObject({
      restorable: false,
      deletable: false,
    });
  });
});

describe('taskDetailView dates', () => {
  function setDates(
    state: DeviceState,
    id: Id,
    dates: Partial<Pick<Task, 'schedule' | 'duration' | 'deadline' | 'prioritizeDate'>>,
  ): void {
    const task = state.tasks.get(id);
    if (task !== undefined) state.tasks.set(id, { ...task, ...dates });
  }

  test("the task's own dates and none implied", () => {
    const state = syncedState();
    addTask(state, 'dentist', 'Dentist');
    setDates(state, 'dentist', {
      schedule: '2026-11-19T15:00+00:00[Europe/London]',
      duration: 'PT1H',
      deadline: '2026-11-20',
      prioritizeDate: '2026-11-18',
    });

    expect(taskDetailView(state, me, 'dentist', noPeople, ctx)?.dates).toEqual({
      schedule: '2026-11-19T15:00+00:00[Europe/London]',
      recurrence: null,
      occurrence: null,
      recurring: false,
      duration: 'PT1H',
      deadline: '2026-11-20',
      prioritizeDate: '2026-11-18',
      impliedDeadline: null,
      impliedPrioritizeDate: null,
      overdue: false,
      overdueOn: null,
      highPriority: false,
      scheduledAfter: [],
    });
  });

  test('an implied deadline and prioritize date name the task they come from', () => {
    const state = syncedState();
    addTask(state, 'a', 'A');
    addTask(state, 'b', 'Paint fence');
    link(state, 'l1', 'a', 'b');
    setDates(state, 'b', { deadline: '2026-11-20', prioritizeDate: '2026-11-18' });

    const { dates } = taskDetailView(state, me, 'a', noPeople, ctx) ?? {};

    expect(dates).toMatchObject({
      deadline: null,
      impliedDeadline: {
        value: { kind: 'date', date: Temporal.PlainDate.from('2026-11-20') },
        fromTaskId: 'b',
        fromTitle: 'Paint fence',
      },
      impliedPrioritizeDate: {
        value: { kind: 'date', date: Temporal.PlainDate.from('2026-11-18') },
        fromTaskId: 'b',
        fromTitle: 'Paint fence',
      },
    });
  });

  test('a prerequisite scheduled after the task is listed by title', () => {
    const state = syncedState();
    addTask(state, 'fence', 'Paint fence');
    addTask(state, 'paint', 'Buy paint');
    link(state, 'l1', 'paint', 'fence');
    setDates(state, 'fence', { schedule: '2026-11-16' });
    setDates(state, 'paint', { schedule: '2026-11-18' });

    expect(taskDetailView(state, me, 'fence', noPeople, ctx)?.dates.scheduledAfter).toEqual([
      { taskId: 'paint', title: 'Buy paint' },
    ]);
  });

  test('a completed task is not overdue, whatever its deadlines', () => {
    const state = syncedState();
    addTask(state, 'a', 'A', 'inbox', true);
    addTask(state, 'b', 'B');
    link(state, 'l1', 'a', 'b');
    setDates(state, 'b', { deadline: '2026-11-10' });
    expect(taskDetailView(state, me, 'a', noPeople, ctx)?.dates.overdueOn).toBeNull();
  });

  test('task detail names the implied deadline for an incomplete task past it', () => {
    const state = syncedState();
    addTask(state, 'a', 'A');
    addTask(state, 'b', 'B');
    link(state, 'l1', 'a', 'b');
    setDates(state, 'a', { deadline: '2026-11-20' });
    setDates(state, 'b', { deadline: '2026-11-10' });
    expect(taskDetailView(state, me, 'a', noPeople, ctx)?.dates).toMatchObject({
      overdue: true,
      overdueOn: 'implied',
    });
  });

  test('overdue and high priority are flagged', () => {
    const state = syncedState();
    addTask(state, 'late', 'Late');
    setDates(state, 'late', { deadline: '2026-11-10', prioritizeDate: '2026-11-12' });

    expect(taskDetailView(state, me, 'late', noPeople, ctx)?.dates).toMatchObject({
      overdue: true,
      highPriority: true,
    });
  });
});

describe('overdueOn: which deadline is the overdue one', () => {
  const v = (text: string) => parseDateValue(text);
  const own = (date: string) => ({ deadline: date, impliedDeadline: null });
  const implied = (date: string) => ({
    value: v(date) as DateValue,
    fromTaskId: 'b',
    fromTitle: 'B',
  });

  test('the own deadline, when it is the effective one and past', () => {
    expect(
      overdueOn({ overdue: true, ...own('2026-11-10'), effectiveDeadline: v('2026-11-10') }),
    ).toBe('deadline');
  });

  test('the implied deadline, when the task has no deadline of its own', () => {
    expect(
      overdueOn({
        overdue: true,
        deadline: null,
        impliedDeadline: implied('2026-11-10'),
        effectiveDeadline: v('2026-11-10'),
      }),
    ).toBe('implied');
  });

  test('the implied deadline when it is earlier than a later own one: not the own chip', () => {
    expect(
      overdueOn({
        overdue: true,
        deadline: '2026-11-20',
        impliedDeadline: implied('2026-11-10'),
        effectiveDeadline: v('2026-11-10'),
      }),
    ).toBe('implied');
  });

  test('the own deadline when it is the earlier one', () => {
    expect(
      overdueOn({
        overdue: true,
        deadline: '2026-11-10',
        impliedDeadline: implied('2026-11-12'),
        effectiveDeadline: v('2026-11-10'),
      }),
    ).toBe('deadline');
  });

  test('nothing overdue', () => {
    expect(
      overdueOn({ overdue: false, ...own('2026-11-20'), effectiveDeadline: v('2026-11-20') }),
    ).toBeNull();
  });
});

describe('detailDateLines', () => {
  const o: DateTextOptions = {
    locale: 'en-GB',
    timeZone: 'Europe/London',
    hour12: false,
    today: Temporal.PlainDate.from('2026-11-16'),
  };
  const none: TaskDetailView['dates'] = {
    schedule: null,
    recurrence: null,
    occurrence: null,
    recurring: false,
    duration: null,
    deadline: null,
    prioritizeDate: null,
    impliedDeadline: null,
    impliedPrioritizeDate: null,
    overdue: false,
    overdueOn: null,
    highPriority: false,
    scheduledAfter: [],
  };

  test('nothing set says nothing', () => {
    expect(detailDateLines(none, o)).toEqual({
      schedule: [],
      deadline: null,
      prioritizeDate: null,
      impliedDeadline: null,
      impliedPrioritizeDate: null,
      full: { schedule: null, deadline: null, prioritizeDate: null },
      repeat: null,
    });
  });

  test('a repeating schedule says how it repeats; a rule without a schedule says nothing', () => {
    const rule: Recurrence = {
      kind: 'fixed',
      unit: 'week',
      every: 1,
      weekdays: ['sat'],
      anchor: '2026-11-21',
    };
    const lines = detailDateLines(
      { ...none, schedule: '2026-11-21', recurrence: rule, recurring: true },
      o,
    );
    expect(lines.schedule).toEqual([{ text: 'Saturday' }]);
    expect(lines.repeat).toMatchObject({ key: 'repeat.weekly', params: { weekdays: 'Sat' } });
    expect(detailDateLines({ ...none, recurrence: rule }, o).repeat).toBeNull();
  });

  test('a date and time with a duration read as one range', () => {
    const lines = detailDateLines(
      { ...none, schedule: '2026-11-19T15:00+00:00[Europe/London]', duration: 'PT1H' },
      o,
    );

    expect(lines.schedule).toEqual([
      { key: 'dates.dayAtTo', params: { day: 'Thursday', start: '15:00', end: '16:00' } },
    ]);
    expect(lines.full.schedule).toBe('Thursday, 19 November 2026, 15:00');
  });

  test('a date alone shows the weekday, and its duration beside it', () => {
    const lines = detailDateLines({ ...none, schedule: '2026-11-19', duration: 'P2D' }, o);

    expect(lines.schedule).toEqual([
      { text: 'Thursday' },
      { key: 'dates.days', params: { count: '2' } },
    ]);
  });

  test('a duration with no date shows alone', () => {
    expect(detailDateLines({ ...none, duration: 'PT2H' }, o).schedule).toEqual([
      { key: 'dates.hours', params: { count: '2' } },
    ]);
  });

  test('deadline, prioritize date and implied values', () => {
    const friday = { kind: 'date', date: Temporal.PlainDate.from('2026-11-20') } as const;
    const lines = detailDateLines(
      {
        ...none,
        deadline: '2026-11-17',
        prioritizeDate: '2026-11-16',
        impliedDeadline: { value: friday, fromTaskId: 'b', fromTitle: 'Paint fence' },
      },
      o,
    );

    expect(lines.deadline).toEqual({ key: 'dates.tomorrow' });
    expect(lines.prioritizeDate).toEqual({ key: 'dates.today' });
    expect(lines.impliedDeadline).toEqual({
      when: { text: 'Friday' },
      fromTaskId: 'b',
      fromTitle: 'Paint fence',
    });
  });
});

describe('a repeating task', () => {
  const rule = { kind: 'fixed', unit: 'day', every: 1, anchor: '2026-11-16' } as const;

  test('is recurring only with a rule and a schedule, and shows its rule either way', () => {
    const state = syncedState();
    addTask(state, 'water', 'Water plants');
    const task = state.tasks.get('water');
    if (task === undefined) throw new Error('no task');

    state.tasks.set('water', { ...task, recurrence: rule });
    const unscheduled = taskDetailView(state, me, 'water', noPeople, ctx);
    expect([unscheduled?.recurring, unscheduled?.dates.recurrence]).toEqual([false, rule]);
    expect(unscheduled?.dates.recurring).toBe(false);
    expect(unscheduled).not.toHaveProperty('recurrence');

    state.tasks.set('water', { ...task, recurrence: rule, schedule: '2026-11-17' });
    const repeating = taskDetailView(state, me, 'water', noPeople, ctx);
    expect([repeating?.recurring, repeating?.dates.recurrence]).toEqual([true, rule]);
    expect(repeating?.dates.recurring).toBe(true);
  });

  test("can't be linked: no adding prerequisites or postrequisites while it repeats", () => {
    const state = syncedState();
    addTask(state, 'water', 'Water plants');
    const task = state.tasks.get('water');
    if (task === undefined) throw new Error('no task');
    expect(taskDetailView(state, me, 'water', noPeople, ctx)?.canAddLinks).toBe(true);

    state.tasks.set('water', { ...task, recurrence: rule, schedule: '2026-11-17' });
    const repeating = taskDetailView(state, me, 'water', noPeople, ctx);
    expect(repeating).toMatchObject({ editable: true, canAddLinks: false });

    // A rule without a schedule doesn't repeat, so it can be linked again.
    state.tasks.set('water', { ...task, recurrence: rule });
    expect(taskDetailView(state, me, 'water', noPeople, ctx)?.canAddLinks).toBe(true);
  });

  test('a task the user can only view offers no adding links', () => {
    const state = syncedState();
    addList(state, 'shed', 'Shed', 'bob');
    shareList(state, 'shed', 'viewer');
    addTask(state, 'oil', 'Oil hinges', 'shed');
    expect(taskDetailView(state, me, 'oil', noPeople, ctx)?.canAddLinks).toBe(false);
  });
});

describe("taskDetailView's tags", () => {
  test("the task's tags that the user can see, in their order, in the Trash too", () => {
    const state = syncedState();
    addTask(state, 'fence', 'Paint fence');
    for (const [id, title] of [
      ['house', 'House'],
      ['weekend', 'Weekend'],
    ] as const) {
      state.tags.set(id, {
        id,
        ownerId: me.userId,
        title,
        color: '',
        icon: '',
        createdAt: at(0),
      });
    }
    for (const tagId of ['house', 'weekend', 'hidden']) {
      state.taggings.set(tagId, { id: tagId, taskId: 'fence', tagId });
    }
    const tagsOf = (): Id[] | undefined =>
      taskDetailView(state, me, 'fence', noPeople, {
        ...ctx,
        tagOrder: ['weekend', 'house'],
      })?.tags.map((tag) => tag.id);
    expect(tagsOf()).toEqual(['weekend', 'house']);

    const task = state.tasks.get('fence');
    if (task === undefined) throw new Error('no task');
    state.tasks.delete('fence');
    state.trash.tasks.set('fence', { ...task, trashed: { at: at(1), by: me.userId } });
    state.trash.taggings = state.taggings;
    state.taggings = new Map();
    // A new state, as the replica makes for each change.
    const trashed = taskDetailView({ ...state }, me, 'fence', noPeople, ctx);
    expect(trashed).toMatchObject({ editable: false, tags: [{ id: 'house' }, { id: 'weekend' }] });
  });
});

describe('taskDetailView with soft links', () => {
  /** "Paint fence" after soft "Borrow ladder" and "Buy paint" and hard "Ask Sam". */
  function softState(): DeviceState {
    const state = syncedState();
    addTask(state, 'fence', 'Paint fence');
    addTask(state, 'paint', 'Buy paint');
    addTask(state, 'ladder', 'Borrow ladder');
    addTask(state, 'sam', 'Ask Sam');
    link(state, 'l1', 'paint', 'fence', { kind: 'soft' });
    link(state, 'l2', 'ladder', 'fence', { kind: 'soft' });
    link(state, 'l3', 'sam', 'fence');
    return state;
  }

  test('each row says whether its link is hard or soft, from either end', () => {
    const state = softState();

    expect(
      taskDetailView(state, me, 'fence', noPeople, ctx)?.prerequisites.map((l) => [
        l.title,
        l.kind,
      ]),
    ).toEqual([
      ['Ask Sam', 'hard'],
      ['Borrow ladder', 'soft'],
      ['Buy paint', 'soft'],
    ]);
    expect(taskDetailView(state, me, 'paint', noPeople, ctx)?.postrequisites).toMatchObject([
      { title: 'Paint fence', kind: 'soft' },
    ]);
  });

  test('the hint names the first soft prerequisite of the rows, and counts the others', () => {
    const view = taskDetailView(softState(), me, 'fence', noPeople, ctx);

    expect(view?.idealAfter).toEqual({
      title: view?.prerequisites.find((l) => l.kind === 'soft')?.title,
      more: 1,
    });
    // Only the hard one blocks.
    expect(view?.openPrerequisites).toBe(1);
  });

  test('of two with one title, the hint is of the one still open', () => {
    const state = softState();
    addTask(state, 'ladder-done', 'Borrow ladder', 'inbox', true);
    link(state, 'l0', 'ladder-done', 'fence', { kind: 'soft' });

    expect(taskDetailView(state, me, 'fence', noPeople, ctx)?.idealAfter).toEqual({
      title: 'Borrow ladder',
      more: 1,
    });
  });

  test("a prerequisite the user can't see is neither named nor counted", () => {
    const state = softState();
    addTask(state, 'secret', 'A secret', 'elsewhere');
    link(state, 'l4', 'secret', 'fence', { kind: 'soft' });

    expect(taskDetailView(state, me, 'fence', noPeople, ctx)?.idealAfter).toEqual({
      title: 'Borrow ladder',
      more: 1,
    });
  });

  test('no hint on a completed or trashed task, nor from a trashed prerequisite', () => {
    const done = softState();
    const fence = done.tasks.get('fence');
    if (fence === undefined) throw new Error('no task');
    done.tasks.set('fence', { ...fence, completedAt: at(50) });
    expect(taskDetailView(done, me, 'fence', noPeople, ctx)?.idealAfter).toBeNull();

    const trashed = softState();
    trashed.tasks.delete('fence');
    trashed.trash.tasks.set('fence', { ...fence, trashed: { at: at(60), by: me.userId } });
    expect(taskDetailView(trashed, me, 'fence', noPeople, ctx)?.idealAfter).toBeNull();

    const without = softState();
    const ladder = without.tasks.get('ladder');
    const ladderLink = without.links.get('l2');
    if (ladder === undefined || ladderLink === undefined) throw new Error('no ladder');
    without.tasks.delete('ladder');
    without.links.delete('l2');
    without.trash.tasks.set('ladder', { ...ladder, trashed: { at: at(60), by: me.userId } });
    without.trash.links.set('l2', ladderLink);
    expect(taskDetailView(without, me, 'fence', noPeople, ctx)?.idealAfter).toEqual({
      title: 'Buy paint',
      more: 0,
    });
  });
});
