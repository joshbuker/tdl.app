import type { Me, TaskHit } from '@tdl/app-core';
import {
  DEFAULT_PRESET_VIEW,
  DEFAULT_SETTINGS,
  savedPresetId,
  tagPresetId,
  type BasePreset,
  type Id,
  type Person,
  type PresetId,
  type PresetView,
  type Settings,
} from '@tdl/domain';
import type { DeviceState } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import {
  initialTitle,
  CANT_LINK_KEYS,
  canAddHere,
  cantLinkKey,
  createDefaults,
  createListOptions,
  duplicateRows,
  linkCandidates,
  subtaskPrefill,
} from './create-display.ts';

const at = (n: number): string => new Date(Date.UTC(2026, 11, 15, 0, 0, n)).toISOString();

const me: Me = { userId: 'me', username: 'alice', defaultListId: 'inbox' };
const noPeople = new Map<Id, Person>();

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

function addTag(state: DeviceState, id: Id, title: string): void {
  state.tags.set(id, { id, ownerId: me.userId, title, color: '', icon: '', createdAt: at(0) });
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
      { kind: 'plain', presetId: 'list-groceries' },
      state,
      me,
      DEFAULT_SETTINGS,
    );

    expect(defaults).toEqual({ listId: 'groceries', tagIds: [] });
  });

  test('the default list when the preset has no list of its own', () => {
    const state = syncedState();

    expect(createDefaults({ kind: 'plain', presetId: null }, state, me, DEFAULT_SETTINGS)).toEqual({
      listId: 'inbox',
      tagIds: [],
    });
  });

  test("the default list when the user can't add to the preset's list", () => {
    const state = syncedState();
    addList(state, 'house', 'House', 'bob');
    shareList(state, 'house', 'viewer');

    expect(
      createDefaults({ kind: 'plain', presetId: 'list-house' }, state, me, DEFAULT_SETTINGS),
    ).toEqual({ listId: 'inbox', tagIds: [] });
  });

  test("the default list when the preset's list isn't on the device", () => {
    expect(
      createDefaults({ kind: 'plain', presetId: 'list-gone' }, syncedState(), me, DEFAULT_SETTINGS),
    ).toEqual({ listId: 'inbox', tagIds: [] });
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
    ).toEqual({ listId: 'house', tagIds: [] });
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
    ).toEqual({ listId: 'inbox', tagIds: [] });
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
    ).toEqual({ listId: 'inbox', tagIds: [] });
  });
});

describe("createDefaults from a tag's page", () => {
  const from = (tagId: Id | null, title?: string) =>
    ({
      kind: 'plain',
      presetId: tagId === null ? null : tagPresetId(tagId),
      ...(title === undefined ? {} : { title }),
    }) as const;

  test('chooses that tag, and the default list', () => {
    const state = syncedState();
    addTag(state, 'phone', 'Phone');
    expect(createDefaults(from('phone'), state, me, DEFAULT_SETTINGS)).toEqual({
      listId: 'inbox',
      tagIds: ['phone'],
    });
    // From search's "Add task ‹text›" too.
    expect(createDefaults(from('phone', 'Call'), state, me, DEFAULT_SETTINGS).tagIds).toEqual([
      'phone',
    ]);
  });

  test('chooses none for a tag that was deleted, or on any other page', () => {
    expect(createDefaults(from('gone'), syncedState(), me, DEFAULT_SETTINGS).tagIds).toEqual([]);
    expect(createDefaults(from(null), syncedState(), me, DEFAULT_SETTINGS).tagIds).toEqual([]);
  });
});

describe("createDefaults with the preset's filters", () => {
  /** What a new task starts with on `presetId`, filtered as `view` says. */
  function defaultsOn(
    state: DeviceState,
    presetId: PresetId,
    view: Partial<PresetView>,
    tagOrder: Id[] = [],
  ) {
    const settings: Settings = {
      ...DEFAULT_SETTINGS,
      tagOrder,
      presets: { [presetId]: { ...DEFAULT_PRESET_VIEW, ...view } },
    };
    return createDefaults({ kind: 'plain', presetId }, state, me, settings);
  }

  function withRecords(): DeviceState {
    const state = syncedState();
    addList(state, 'home', 'Home');
    addList(state, 'garden', 'Garden');
    addTag(state, 'phone', 'Phone');
    addTag(state, 'errands', 'Errands');
    return state;
  }

  test("a tag's page filtered to one list gives both", () => {
    expect(defaultsOn(withRecords(), 'tag-phone', { filterLists: ['home'] })).toEqual({
      listId: 'home',
      tagIds: ['phone'],
    });
  });

  test('several lists give none of them', () => {
    expect(defaultsOn(withRecords(), 'all', { filterLists: ['home', 'garden'] }).listId).toBe(
      'inbox',
    );
  });

  test("All tasks with tags on All gives them all, in the user's order", () => {
    const filterTags: PresetView['filterTags'] = { mode: 'all', tagIds: ['phone', 'errands'] };
    expect(defaultsOn(withRecords(), 'all', { filterTags }, ['errands', 'phone'])).toEqual({
      listId: 'inbox',
      tagIds: ['errands', 'phone'],
    });
  });

  test("a list the user can only view falls back to the default list, and one that's trashed is ignored", () => {
    const state = withRecords();
    addList(state, 'house', 'House', 'bob');
    shareList(state, 'house', 'viewer');
    expect(defaultsOn(state, 'all', { filterLists: ['house'] }).listId).toBe('inbox');

    const garden = state.lists.get('garden')!;
    state.lists.delete('garden');
    state.trash.lists.set('garden', { ...garden, trashed: { at: at(1), by: me.userId } });
    expect(defaultsOn(state, 'all', { filterLists: ['garden'] }).listId).toBe('inbox');
    // Only Home still counts, so it's the one list filtered for.
    expect(defaultsOn(state, 'all', { filterLists: ['garden', 'home'] }).listId).toBe('home');
  });

  test("a list's own page keeps its list, and adds the tags filtered for", () => {
    const view: Partial<PresetView> = {
      filterLists: ['garden'],
      filterTags: { mode: 'any', tagIds: ['phone'] },
    };
    expect(defaultsOn(withRecords(), 'list-home', view)).toEqual({
      listId: 'home',
      tagIds: ['phone'],
    });
  });

  test("a tag's page whose filter names the same title gives one tag, the page's own first", () => {
    const state = withRecords();
    // Someone else's tag, seen through a shared list.
    addTag(state, 'bobs-phone', 'phone');
    const filterTags: PresetView['filterTags'] = {
      mode: 'all',
      tagIds: ['errands', 'bobs-phone'],
    };
    expect(defaultsOn(state, 'tag-phone', { filterTags }).tagIds).toEqual(['phone', 'errands']);
  });

  test('an advanced filter gives what every match must have, and quick filters stored beside it nothing', () => {
    const view: Partial<PresetView> = {
      filterLists: ['garden'],
      filterTags: { mode: 'all', tagIds: ['phone'] },
      filterAdvanced: {
        match: 'all',
        items: [
          { field: 'list', op: 'any', listIds: ['home'] },
          { field: 'tags', op: 'all', tagIds: ['errands'] },
          {
            match: 'any',
            items: [
              { field: 'nextUp', op: 'yes' },
              { field: 'tags', op: 'any', tagIds: ['phone'] },
            ],
          },
        ],
      },
    };
    const wanted = { listId: 'home', tagIds: ['errands'] };
    expect(defaultsOn(withRecords(), 'all', view)).toEqual(wanted);
    expect(defaultsOn(withRecords(), 'tag-phone', view)).toEqual({
      listId: 'home',
      tagIds: ['phone', 'errands'],
    });
    // On, though nothing in it counts.
    const empty: Partial<PresetView> = { ...view, filterAdvanced: { match: 'all', items: [] } };
    expect(defaultsOn(withRecords(), 'all', empty)).toEqual({ listId: 'inbox', tagIds: [] });
  });

  test("Any with two kinds of filter gives nothing, but a tag's page still gives its tag", () => {
    const view: Partial<PresetView> = {
      filterMatch: 'any',
      filterLists: ['home'],
      filterTags: { mode: 'all', tagIds: ['errands'] },
    };
    expect(defaultsOn(withRecords(), 'all', view)).toEqual({ listId: 'inbox', tagIds: [] });
    expect(defaultsOn(withRecords(), 'tag-phone', view)).toEqual({
      listId: 'inbox',
      tagIds: ['phone'],
    });
  });
});

describe('initialTitle', () => {
  test('"Add task ‹text›" in search opens the dialog with the text; otherwise it starts empty', () => {
    expect(initialTitle({ kind: 'plain', presetId: null, title: 'Call plumber' })).toBe(
      'Call plumber',
    );
    expect(initialTitle({ kind: 'plain', presetId: null })).toBe('');
    expect(initialTitle({ kind: 'linked', taskId: 'x', side: 'prerequisite' })).toBe('');
  });
});

describe('converting a subtask', () => {
  function withSubtask(): DeviceState {
    const state = syncedState();
    addList(state, 'travel', 'Travel');
    addTask(state, 'trip', 'Pack for trip', 'travel');
    const trip = state.tasks.get('trip');
    if (trip !== undefined) Object.assign(trip, { deadline: '2026-12-30', duration: 'PT1H' });
    state.subtasks.set('adapter', {
      id: 'adapter',
      taskId: 'trip',
      title: 'Buy adapter',
      position: 'a0',
      checked: false,
      createdAt: at(1),
    });
    return state;
  }
  const context = { kind: 'fromSubtask', taskId: 'trip', subtaskId: 'adapter' } as const;

  test("starts with the subtask's title and the original's dates", () => {
    expect(subtaskPrefill(context, withSubtask())).toEqual({
      title: 'Buy adapter',
      dates: { schedule: null, duration: 'PT1H', deadline: '2026-12-30', prioritizeDate: null },
      tagIds: [],
    });
  });

  test("brings the original's tags that the user can see, each once", () => {
    const state = withSubtask();
    addTag(state, 'errands', 'Errands');
    for (const [id, tagId] of [
      ['g1', 'errands'],
      ['g2', 'errands'],
      ['g3', 'hidden'],
    ] as const) {
      state.taggings.set(id, { id, taskId: 'trip', tagId });
    }
    expect(subtaskPrefill(context, state)?.tagIds).toEqual(['errands']);
  });

  test('has no prefill for other contexts, or once the subtask is gone', () => {
    const state = withSubtask();
    expect(subtaskPrefill({ kind: 'plain', presetId: null }, state)).toBeNull();
    state.subtasks.clear();
    expect(subtaskPrefill(context, state)).toBeNull();
  });

  test("goes to the original's list, or the default list when the user can't add to it", () => {
    const state = withSubtask();
    expect(createDefaults(context, state, me, DEFAULT_SETTINGS)).toEqual({
      listId: 'travel',
      tagIds: [],
    });
    state.lists.get('travel')!.ownerId = 'bob';
    shareList(state, 'travel', 'viewer');
    expect(createDefaults(context, state, me, DEFAULT_SETTINGS)).toEqual({
      listId: 'inbox',
      tagIds: [],
    });
  });
});

/** Settings with a saved preset, "mine", made from `base`. */
const savedFrom = (base: BasePreset, view: Partial<PresetView> = {}): Settings => ({
  ...DEFAULT_SETTINGS,
  saved: new Map([
    ['mine', { id: 'mine', title: 'Mine', base, view: { ...DEFAULT_PRESET_VIEW, ...view } }],
  ]),
});

describe("createDefaults on a saved preset's page", () => {
  const defaults = (state: DeviceState, settings: Settings) =>
    createDefaults({ kind: 'plain', presetId: savedPresetId('mine') }, state, me, settings);

  test('starts in the list it was made from, or with its tag, and as its filters say', () => {
    const state = syncedState();
    addList(state, 'home', 'Home');
    addTag(state, 'phone', 'Phone');
    addTag(state, 'errands', 'Errands');
    const tagged = { filterTags: { mode: 'any' as const, tagIds: ['errands'] } };
    expect(defaults(state, savedFrom('list-home', tagged))).toEqual({
      listId: 'home',
      tagIds: ['errands'],
    });
    expect(defaults(state, savedFrom('tag-phone', { filterLists: ['home'] }))).toEqual({
      listId: 'home',
      tagIds: ['phone'],
    });
    // Inbox offers no list filter, so one stored for it doesn't count.
    expect(defaults(state, savedFrom('inbox', { filterLists: ['home'] })).listId).toBe('inbox');
  });

  test("starts in the default list on one that isn't there", () => {
    expect(defaults(syncedState(), DEFAULT_SETTINGS)).toEqual({ listId: 'inbox', tagIds: [] });
  });
});

describe('canAddHere', () => {
  const offered = (state: DeviceState, presetId: unknown, settings = DEFAULT_SETTINGS) =>
    canAddHere(state, me, settings, presetId);

  test('anywhere without a list of its own: tasks go to the default list', () => {
    for (const presetId of ['inbox', 'all', undefined, ['list-house']]) {
      expect(offered(syncedState(), presetId)).toBe(true);
    }
  });

  test('on a list the user can add to, but not one they only view', () => {
    const state = syncedState();
    addList(state, 'mine', 'Mine');
    addList(state, 'house', 'House', 'bob');
    shareList(state, 'house', 'viewer');
    addList(state, 'work', 'Work', 'bob');
    shareList(state, 'work', 'editor');

    expect(offered(state, 'list-mine')).toBe(true);
    expect(offered(state, 'list-work')).toBe(true);
    expect(offered(state, 'list-house')).toBe(false);
  });

  test('on a tag on the device, but not one deleted or not loaded yet', () => {
    const state = syncedState();
    addTag(state, 'phone', 'Phone');

    expect(offered(state, 'tag-phone')).toBe(true);
    expect(offered(state, 'tag-gone')).toBe(false);
  });

  test("on a saved preset as on what it was made from, but not on one that isn't there", () => {
    const state = syncedState();
    addTag(state, 'phone', 'Phone');
    addList(state, 'house', 'House', 'bob');
    shareList(state, 'house', 'viewer');

    const on = (base: BasePreset) => offered(state, 'saved-mine', savedFrom(base));
    expect(on('all')).toBe(true);
    expect(on('tag-phone')).toBe(true);
    expect(on('list-house')).toBe(false);
    expect(on('tag-gone')).toBe(false);
    expect(offered(state, 'saved-mine')).toBe(false);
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

function addLink(state: DeviceState, prerequisiteId: Id, postrequisiteId: Id): void {
  const id = `${prerequisiteId}->${postrequisiteId}`;
  state.links.set(id, {
    id,
    prerequisiteId,
    postrequisiteId,
    kind: 'hard',
    reason: '',
    createdAt: at(0),
  });
}

describe('linkCandidates', () => {
  const prerequisiteOf = (taskId: Id) => ({
    kind: 'linked' as const,
    taskId,
    side: 'prerequisite' as const,
  });
  const postrequisiteOf = (taskId: Id) => ({
    kind: 'linked' as const,
    taskId,
    side: 'postrequisite' as const,
  });

  /** "A" before "B", "B" before "C", and "D" on its own. */
  function chain(): DeviceState {
    const state = syncedState();
    for (const id of ['A', 'B', 'C', 'D']) addTask(state, id, id);
    addLink(state, 'A', 'B');
    addLink(state, 'B', 'C');
    return state;
  }
  const hits = (...ids: Id[]): TaskHit[] => ids.map((id) => hit(id));

  test('the task itself and one that would make a loop are disabled; the others can be chosen', () => {
    const candidates = linkCandidates(hits('A', 'B', 'D'), prerequisiteOf('A'), chain(), me);

    expect(candidates).toEqual([
      { taskId: 'A', disabled: 'self' },
      { taskId: 'B', disabled: 'cycle' },
      { taskId: 'D', disabled: null },
    ]);
  });

  test('one already linked, and one already before it through other tasks, are disabled', () => {
    const candidates = linkCandidates(hits('B', 'A', 'D'), prerequisiteOf('C'), chain(), me);

    expect(candidates).toEqual([
      { taskId: 'B', disabled: 'exists' },
      { taskId: 'A', disabled: 'redundant' },
      { taskId: 'D', disabled: null },
    ]);
  });

  test('as a postrequisite, the links go the other way', () => {
    const candidates = linkCandidates(hits('A', 'B', 'C', 'D'), postrequisiteOf('B'), chain(), me);

    expect(candidates).toEqual([
      { taskId: 'A', disabled: 'cycle' },
      { taskId: 'B', disabled: 'self' },
      { taskId: 'C', disabled: 'exists' },
      { taskId: 'D', disabled: null },
    ]);
  });

  test("a task the user can't edit is disabled; one no longer on the device is left out", () => {
    const state = chain();
    addList(state, 'house', 'House', 'bob');
    shareList(state, 'house', 'viewer');
    addTask(state, 'fence', 'Paint fence', 'house');

    const candidates = linkCandidates(hits('fence', 'gone', 'D'), prerequisiteOf('A'), state, me);

    expect(candidates).toEqual([
      { taskId: 'fence', disabled: 'not-editable' },
      { taskId: 'D', disabled: null },
    ]);
  });
  test('a recurring task is disabled, whichever side it would be on', () => {
    const state = chain();
    addTask(state, 'R', 'R');
    const r = state.tasks.get('R');
    if (r === undefined) throw new Error('no R');
    state.tasks.set('R', {
      ...r,
      schedule: '2026-12-21',
      recurrence: { kind: 'fixed', unit: 'day', every: 1, anchor: '2026-12-21' },
    });

    expect(linkCandidates(hits('R', 'D'), prerequisiteOf('A'), state, me)).toEqual([
      { taskId: 'R', disabled: 'recurring' },
      { taskId: 'D', disabled: null },
    ]);
    expect(linkCandidates(hits('R'), postrequisiteOf('D'), state, me)).toEqual([
      { taskId: 'R', disabled: 'recurring' },
    ]);
  });

  test("a trashed task's links still count for loops, and it counts as done for redundancy", () => {
    const state = chain();
    // "B" goes to the Trash, with both its links.
    const b = state.tasks.get('B');
    if (b === undefined) throw new Error('no B');
    state.tasks.delete('B');
    state.trash.tasks.set('B', { ...b, trashed: { at: '2026-12-24T00:00:00Z', by: me.userId } });
    for (const [id, l] of state.links) {
      state.trash.links.set(id, l);
      state.links.delete(id);
    }

    expect(linkCandidates(hits('C'), prerequisiteOf('A'), state, me)).toEqual([
      { taskId: 'C', disabled: 'cycle' },
    ]);
    expect(linkCandidates(hits('A'), prerequisiteOf('C'), state, me)).toEqual([
      { taskId: 'A', disabled: null },
    ]);
  });
});

describe('cantLinkKey', () => {
  test('says why, with which way a redundant link goes', () => {
    expect(cantLinkKey('cycle', 'prerequisite')).toBe('create.cantLink.cycle');
    expect(cantLinkKey('redundant', 'prerequisite')).toBe('create.cantLink.redundantBefore');
    expect(cantLinkKey('redundant', 'postrequisite')).toBe('create.cantLink.redundantAfter');
    expect(CANT_LINK_KEYS).toContain(cantLinkKey('not-editable', 'postrequisite'));
  });
});
