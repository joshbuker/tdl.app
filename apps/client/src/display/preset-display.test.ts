import type { Me } from '@tdl/app-core';
import {
  contrastText,
  DEFAULT_LIST_ICON,
  DEFAULT_PRESET_VIEW,
  DEFAULT_SETTINGS,
  savedPresetId,
  listColor,
  listPresetId,
  tagPresetId,
  type Id,
  type BasePreset,
  type Page,
  type PresetId,
  type PresetView,
  type Settings,
} from '@tdl/domain';
import type { DeviceState } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import { listIcon, tagIcon } from '../shell/list-icons.ts';
import {
  hiddenOnPreset,
  presetHeaderView,
  presetPageView,
  presetTagIcon,
} from './preset-display.ts';

const ctx = {
  timeZone: 'UTC',
  now: Temporal.Instant.from('2026-12-15T12:00:00Z'),
  tagOrder: [] as Id[],
};

const at = (n: number): string => new Date(Date.UTC(2026, 11, 15, 0, 0, n)).toISOString();

/** A list's preset. */
const listPreset = (listId: Id): PresetId => listPresetId(listId);

const me: Me = { userId: 'me', username: 'alice', defaultListId: 'inbox' };

function emptyState(): DeviceState {
  return {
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
    recurrence: null,
    occurrence: null,
    outcome: null,
    createdAt: at(state.tasks.size),
  });
}

function addTag(state: DeviceState, id: Id, title: string, style = { color: '', icon: '' }): void {
  state.tags.set(id, { id, ownerId: me.userId, title, ...style, createdAt: at(0) });
}

function tagTask(state: DeviceState, taskId: Id, tagId: Id): void {
  const id = `${taskId}-${tagId}`;
  state.taggings.set(id, { id, taskId, tagId });
}

/** After the first sync: the user's default list is on the device. */
function syncedState(): DeviceState {
  const state = emptyState();
  addList(state, 'inbox', 'Inbox');
  return state;
}

const withView = (preset: PresetId, view: PresetView): Settings => ({
  ...DEFAULT_SETTINGS,
  presets: { [preset]: view },
});

/** A preset's page as `view` has it. */
const pageView = (
  state: DeviceState,
  user: Me,
  preset: PresetId,
  view: PresetView,
  context: typeof ctx,
) => presetPageView(state, user, withView(preset, view), preset, context);

/** Settings with a saved preset, "Mine", made from `base`. */
const savedFrom = (base: BasePreset, view: Partial<PresetView> = {}): Settings => ({
  ...DEFAULT_SETTINGS,
  saved: new Map([
    ['mine', { id: 'mine', title: 'Mine', base, view: { ...DEFAULT_PRESET_VIEW, ...view } }],
  ]),
});
const mine = savedPresetId('mine');

describe('hiddenOnPreset', () => {
  test("a task the preset has but its filters or toggles hide, by the lists the page's filters count", () => {
    const state = syncedState();
    addList(state, 'home', 'Home');
    addTask(state, 'milk', 'Buy milk', 'inbox');
    const hidden = (preset: PresetId, view: Partial<typeof DEFAULT_PRESET_VIEW>): boolean =>
      hiddenOnPreset(
        state,
        me,
        withView(preset, { ...DEFAULT_PRESET_VIEW, ...view }),
        preset,
        ctx,
        'milk',
        'list',
      );

    expect(hidden('all', {})).toBe(false);
    expect(hidden('all', { filterLists: ['home'] })).toBe(true);
    // Not one of the page's own tasks, so it isn't the filters that hide it.
    expect(hidden(listPreset('home'), { filterDeadline: 'any' })).toBe(false);

    const home = state.lists.get('home')!;
    state.lists.delete('home');
    state.trash.lists.set('home', { ...home, trashed: { at: at(1), by: me.userId } });
    expect(hidden('all', { filterLists: ['home'] })).toBe(false);
  });

  test('a blocked task that the tree has under another is hidden on List only', () => {
    const state = syncedState();
    addTask(state, 'paint', 'Buy paint', 'inbox');
    addTask(state, 'fence', 'Paint fence', 'inbox');
    state.links.set('l1', {
      id: 'l1',
      prerequisiteId: 'paint',
      postrequisiteId: 'fence',
      kind: 'hard',
      reason: '',
      createdAt: at(3),
    });
    const settings = withView('all', { ...DEFAULT_PRESET_VIEW, showBlocked: false });
    const hidden = (page: Page) => hiddenOnPreset(state, me, settings, 'all', ctx, 'fence', page);
    expect(hidden('list')).toBe(true);
    expect(hidden('tree')).toBe(false);
  });
});

describe('presetPageView', () => {
  test('a list not on the device is loading before the first sync, and not found after it', () => {
    const preset = listPreset('house');
    expect(pageView(emptyState(), me, preset, DEFAULT_PRESET_VIEW, ctx).content).toBe('loading');
    expect(pageView(syncedState(), me, preset, DEFAULT_PRESET_VIEW, ctx).content).toBe('not-found');
  });

  test('built-in presets are loading until the first sync', () => {
    expect(pageView(emptyState(), me, 'all', DEFAULT_PRESET_VIEW, ctx).content).toBe('loading');
    expect(pageView(syncedState(), me, 'all', DEFAULT_PRESET_VIEW, ctx).content).toBe('found');
  });

  test('Inbox is named by its key, and new tasks go to the default list', () => {
    const view = pageView(syncedState(), me, 'inbox', DEFAULT_PRESET_VIEW, ctx);
    expect(view.titleKey).toBe('presets.inbox');
    expect(view.title).toBeNull();
    expect(view.addToListId).toBe(me.defaultListId);
  });

  test("a list preset is named by the list's title, and new tasks go to the list", () => {
    const state = syncedState();
    addList(state, 'house', 'House');
    const view = pageView(state, me, listPreset('house'), DEFAULT_PRESET_VIEW, ctx);
    expect(view.titleKey).toBeNull();
    expect(view.title).toBe('House');
    expect(view.addToListId).toBe('house');
    expect(view.sharedBy).toBeNull();
  });

  test("All tasks and Shared with me don't take new tasks", () => {
    expect(pageView(syncedState(), me, 'all', DEFAULT_PRESET_VIEW, ctx).addToListId).toBeNull();
    expect(pageView(syncedState(), me, 'shared', DEFAULT_PRESET_VIEW, ctx).addToListId).toBeNull();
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
    const view = pageView(state, me, listPreset('house'), DEFAULT_PRESET_VIEW, ctx);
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
    expect(pageView(state, me, 'all', DEFAULT_PRESET_VIEW, ctx).rows).toEqual([
      {
        id: 'milk',
        title: 'Buy milk',
        completed: false,
        completedAt: null,
        nextUp: true,
        schedule: null,
        deadline: null,
        highPriority: false,
        subtasks: null,
        repeats: false,
        tags: [],
        idealAfter: null,
        hasNotes: false,
        blocks: 0,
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
        schedule: null,
        deadline: null,
        highPriority: false,
        subtasks: null,
        repeats: false,
        tags: [],
        idealAfter: null,
        hasNotes: false,
        blocks: 0,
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

  test('rows carry their subtask progress; a task without subtasks has none', () => {
    const state = syncedState();
    addTask(state, 'trip', 'Pack for trip', 'inbox');
    addTask(state, 'milk', 'Buy milk', 'inbox');
    for (const [id, checked] of [
      ['s1', true],
      ['s2', false],
      ['s3', false],
    ] as const) {
      state.subtasks.set(id, {
        id,
        taskId: 'trip',
        title: id,
        position: `a${id.slice(1)}`,
        checked,
        createdAt: at(0),
      });
    }
    const rows = pageView(state, me, 'inbox', DEFAULT_PRESET_VIEW, ctx).rows;
    expect(rows.map(({ id, subtasks }) => ({ id, subtasks }))).toEqual([
      { id: 'trip', subtasks: { done: 1, total: 3 } },
      { id: 'milk', subtasks: null },
    ]);
  });

  test('a row repeats when its task has a rule and a schedule', () => {
    const state = syncedState();
    addTask(state, 'water', 'Water plants', 'inbox');
    addTask(state, 'milk', 'Buy milk', 'inbox');
    addTask(state, 'ruled', 'Rule only', 'inbox');
    const rule = { kind: 'fixed', unit: 'day', every: 1, anchor: '2026-11-16' } as const;
    for (const [id, extra] of [
      ['water', { recurrence: rule, schedule: '2026-11-17' }],
      ['ruled', { recurrence: rule }],
    ] as const) {
      const task = state.tasks.get(id);
      if (task !== undefined) state.tasks.set(id, { ...task, ...extra });
    }
    const rows = pageView(state, me, 'inbox', DEFAULT_PRESET_VIEW, ctx).rows;
    expect(Object.fromEntries(rows.map((row) => [row.id, row.repeats]))).toEqual({
      water: true,
      milk: false,
      ruled: false,
    });
  });

  test('rows hint at the soft prerequisites still open, which block nothing', () => {
    const state = syncedState();
    addTask(state, 'fence', 'Paint fence', 'inbox');
    // Not on the page: it's in another list.
    addList(state, 'shop', 'Shop');
    addTask(state, 'paint', 'Buy paint', 'shop');
    addTask(state, 'ladder', 'Borrow ladder', 'inbox');
    for (const id of ['paint', 'ladder']) {
      state.links.set(id, {
        id,
        prerequisiteId: id,
        postrequisiteId: 'fence',
        kind: 'soft',
        reason: '',
        createdAt: at(0),
      });
    }

    const { rows } = pageView(state, me, 'inbox', DEFAULT_PRESET_VIEW, ctx);

    expect(rows).toMatchObject([
      { id: 'fence', nextUp: true, idealAfter: { title: 'Borrow ladder', more: 1 } },
      { id: 'ladder', nextUp: true, idealAfter: null },
    ]);
  });

  test('a row says when its task has notes, which spaces and empty lines are not', () => {
    const state = syncedState();
    for (const [id, notes] of [
      ['none', ''],
      ['blank', '  \n'],
      ['some', 'Ask about the colour'],
    ] as const) {
      addTask(state, id, id, 'inbox');
      const task = state.tasks.get(id);
      if (task !== undefined) state.tasks.set(id, { ...task, notes });
    }
    const { rows } = pageView(state, me, 'inbox', DEFAULT_PRESET_VIEW, ctx);
    expect(Object.fromEntries(rows.map((row) => [row.id, row.hasNotes]))).toEqual({
      none: false,
      blank: false,
      some: true,
    });
  });

  test('a row counts the tasks that wait on it, through others and in other lists too', () => {
    const state = syncedState();
    addList(state, 'shop', 'Shop');
    addTask(state, 'a', 'A', 'inbox');
    addTask(state, 'b', 'B', 'inbox');
    addTask(state, 'c', 'C', 'shop');
    addTask(state, 'liked', 'Liked', 'inbox');
    const link = (prerequisiteId: Id, postrequisiteId: Id, kind: 'hard' | 'soft'): void => {
      const id = `${prerequisiteId}-${postrequisiteId}`;
      state.links.set(id, {
        id,
        prerequisiteId,
        postrequisiteId,
        kind,
        reason: '',
        createdAt: at(0),
      });
    };
    link('a', 'b', 'hard');
    link('b', 'c', 'hard');
    link('a', 'liked', 'soft');
    const blocks = (): Record<Id, number> => {
      const view = { ...DEFAULT_PRESET_VIEW, showCompleted: true };
      const { rows } = pageView(state, me, 'inbox', view, ctx);
      return Object.fromEntries(rows.map((row) => [row.id, row.blocks]));
    };
    expect(blocks()).toEqual({ a: 2, b: 1, liked: 0 });

    const a = state.tasks.get('a');
    if (a !== undefined) state.tasks.set('a', { ...a, completedAt: at(50) });
    expect(blocks()).toEqual({ a: 0, b: 1, liked: 0 });
  });

  test("rows don't carry their list when the tasks are all in one", () => {
    const state = syncedState();
    addList(state, 'house', 'House');
    addTask(state, 'paint', 'Buy paint', 'house');
    addTask(state, 'fence', 'Paint fence', 'house');
    const rows = pageView(state, me, 'all', DEFAULT_PRESET_VIEW, ctx).rows;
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
    const rows = pageView(state, me, 'inbox', shown, ctx).rows;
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
    expect(pageView(syncedState(), me, 'inbox', DEFAULT_PRESET_VIEW, ctx).empty).toEqual({
      kind: 'nothing',
      messageKey: 'empty.inbox',
    });
    const state = syncedState();
    addList(state, 'house', 'House');
    expect(pageView(state, me, listPreset('house'), DEFAULT_PRESET_VIEW, ctx).empty).toEqual({
      kind: 'nothing',
      messageKey: 'empty.list',
    });
  });

  test('when the toggles hide every task, the empty state says how many', () => {
    const state = syncedState();
    addTask(state, 'done', 'Done', 'inbox', true);
    // Completed tasks are hidden by default.
    const view = pageView(state, me, 'inbox', DEFAULT_PRESET_VIEW, ctx);
    expect(view.rows).toEqual([]);
    expect(view.empty).toEqual({ kind: 'filtered', hiddenCount: 1 });
    const shown = { ...DEFAULT_PRESET_VIEW, showCompleted: true };
    expect(pageView(state, me, 'inbox', shown, ctx).empty).toBeNull();
  });
});

function dated(
  state: DeviceState,
  id: Id,
  dates: { schedule?: string; duration?: string; deadline?: string; prioritizeDate?: string },
): void {
  const task = state.tasks.get(id);
  if (task === undefined) throw new Error('no task');
  state.tasks.set(id, {
    ...task,
    schedule: dates.schedule ?? null,
    duration: dates.duration ?? null,
    deadline: dates.deadline ?? null,
    prioritizeDate: dates.prioritizeDate ?? null,
  });
}

const today = (state: DeviceState, view = DEFAULT_PRESET_VIEW) =>
  pageView(state, me, 'today', view, ctx);

describe("a tag's page", () => {
  const phone = tagPresetId('phone');

  test('is loading before the first sync, and not found after it once the tag is gone', () => {
    const contentOf = (state: DeviceState) =>
      pageView(state, me, phone, DEFAULT_PRESET_VIEW, ctx).content;
    expect(contentOf(emptyState())).toBe('loading');
    expect(contentOf(syncedState())).toBe('not-found');
  });

  test("is named by the tag's title, never by a translation key, found or not", () => {
    const state = syncedState();
    const gone = pageView(state, me, phone, DEFAULT_PRESET_VIEW, ctx);
    expect([gone.titleKey, gone.title]).toEqual([null, null]);
    addTag(state, 'phone', 'Phone');
    const view = pageView(state, me, phone, DEFAULT_PRESET_VIEW, ctx);
    expect([view.titleKey, view.title, view.content]).toEqual([null, 'Phone', 'found']);
  });

  test('with no tasks, says so in its own words, and new tasks go to the default list', () => {
    const state = syncedState();
    addTag(state, 'phone', 'Phone');
    const view = pageView(state, me, phone, DEFAULT_PRESET_VIEW, ctx);
    expect(view.empty).toEqual({ kind: 'nothing', messageKey: 'empty.tag' });
    expect(view.addToListId).toBe(me.defaultListId);
    expect(view.sharedBy).toBeNull();
  });

  test('shows the tasks with a tag of its title, naming their lists when they span several', () => {
    const state = syncedState();
    addTag(state, 'phone', 'Phone');
    addTag(state, 'phone2', 'phone');
    addTag(state, 'errands', 'Errands');
    addList(state, 'house', 'House');
    addTask(state, 'plumber', 'Call plumber', 'house');
    addTask(state, 'bank', 'Call bank', 'inbox');
    addTask(state, 'milk', 'Buy milk', 'inbox');
    tagTask(state, 'plumber', 'phone');
    tagTask(state, 'milk', 'errands');
    const titles = (preset: PresetId) =>
      pageView(state, me, preset, DEFAULT_PRESET_VIEW, ctx).rows.map((row) => [
        row.title,
        row.list?.title ?? null,
      ]);
    expect(titles(phone)).toEqual([['Call plumber', null]]);

    tagTask(state, 'bank', 'phone2');
    const both = [
      ['Call plumber', 'House'],
      ['Call bank', 'Inbox'],
    ];
    expect(titles(phone)).toEqual(both);
    expect(titles(tagPresetId('phone2'))).toEqual(both);
  });

  test("a row shows its task's tags in the user's order, except those with the page's title", () => {
    const state = syncedState();
    addTag(state, 'phone', 'Phone');
    addTag(state, 'phone2', 'phone');
    addTag(state, 'errands', 'Errands');
    addTag(state, 'weekend', 'Weekend');
    addTask(state, 'plumber', 'Call plumber', 'inbox');
    for (const tagId of ['phone', 'phone2', 'errands', 'weekend']) tagTask(state, 'plumber', tagId);
    const order = { ...ctx, tagOrder: ['weekend', 'phone2'] };
    const tagsOn = (preset: PresetId): Id[][] =>
      pageView(state, me, preset, DEFAULT_PRESET_VIEW, order).rows.map((row) =>
        row.tags.map((tag) => tag.id),
      );

    expect(tagsOn('inbox')).toEqual([['weekend', 'phone2', 'errands', 'phone']]);
    expect(tagsOn(tagPresetId('phone'))).toEqual([['weekend', 'errands']]);
  });

  test("has no Share, and shows the tag's icon in its colour; other presets have no icon", () => {
    const state = syncedState();
    addTag(state, 'phone', 'Phone', { color: '#ab47bc', icon: 'bell' });
    addTag(state, 'plain', 'Plain');
    expect(presetHeaderView(state, me, phone)).toEqual({ shareListId: null, sharedBy: null });
    expect(presetTagIcon(state, phone)).toEqual({ icon: tagIcon('bell'), color: '#ab47bc' });
    expect(presetTagIcon(state, tagPresetId('plain'))).toEqual({
      icon: tagIcon(''),
      color: listColor({ id: 'plain', color: '' }),
    });
    expect(presetTagIcon(state, tagPresetId('gone'))).toBeNull();
    expect(presetTagIcon(state, 'inbox')).toBeNull();
    expect(presetTagIcon(state, listPreset('inbox'))).toBeNull();
  });
});

describe('rows with dates', () => {
  test('a plan for an earlier day is missed, shown as its date and never as overdue', () => {
    const state = syncedState();
    addTask(state, 'old', 'Old plan', 'inbox');
    dated(state, 'old', { schedule: '2026-12-10' });
    const [row] = today(state).rows;
    expect(row?.schedule?.missed).toBe(true);
    expect(row?.schedule?.value.kind).toBe('date');
    expect(row?.deadline).toBeNull();
  });

  test("a plan for today isn't missed, and carries its duration", () => {
    const state = syncedState();
    addTask(state, 'now', 'Today plan', 'inbox');
    dated(state, 'now', { schedule: '2026-12-15T15:00+00:00[UTC]', duration: 'PT2H' });
    const [row] = today(state).rows;
    expect(row?.schedule?.missed).toBe(false);
    expect(row?.schedule?.duration?.hours).toBe(2);
  });

  test('an overdue task has its deadline marked overdue', () => {
    const state = syncedState();
    addTask(state, 'late', 'Late', 'inbox');
    dated(state, 'late', { deadline: '2026-12-14' });
    const [row] = today(state).rows;
    expect(row?.deadline).toMatchObject({ implied: false, overdue: true, asDeadline: false });
  });

  test("a prerequisite's row shows the deadline it implies", () => {
    const state = syncedState();
    addTask(state, 'paint', 'Buy paint', 'inbox');
    addTask(state, 'fence', 'Paint fence', 'inbox');
    dated(state, 'fence', { deadline: '2026-12-15' });
    state.links.set('l1', {
      id: 'l1',
      prerequisiteId: 'paint',
      postrequisiteId: 'fence',
      kind: 'hard',
      reason: '',
      createdAt: at(0),
    });
    const rows = today(state).rows;
    const paint = rows.find((r) => r.id === 'paint');
    expect(paint?.deadline).toMatchObject({ implied: true, asDeadline: false });
    expect(paint?.deadline?.value.kind).toBe('date');
    expect(rows.find((r) => r.id === 'fence')?.deadline).toMatchObject({ implied: false });
  });

  test('a flagged task is high priority', () => {
    const state = syncedState();
    addTask(state, 'flag', 'Flagged', 'inbox');
    dated(state, 'flag', { prioritizeDate: '2026-12-15' });
    expect(today(state).rows[0]?.highPriority).toBe(true);
  });

  test('Upcoming groups rows by day; one listed under its deadline says so', () => {
    const state = syncedState();
    addTask(state, 'plan', 'Plan', 'inbox');
    addTask(state, 'due', 'Due', 'inbox');
    dated(state, 'plan', { schedule: '2026-12-17' });
    dated(state, 'due', { deadline: '2026-12-16' });
    const view = pageView(syncedState(), me, 'upcoming', DEFAULT_PRESET_VIEW, ctx);
    expect(view.days).toEqual([]);
    const full = pageView(state, me, 'upcoming', DEFAULT_PRESET_VIEW, ctx);
    expect(full.rows).toEqual([]);
    expect(full.days?.map((d) => [d.date.toString(), d.rows.map((r) => r.id)])).toEqual([
      ['2026-12-16', ['due']],
      ['2026-12-17', ['plan']],
    ]);
    expect(full.days?.[0]?.rows[0]?.deadline).toMatchObject({ asDeadline: true });
    expect(full.days?.[1]?.rows[0]?.schedule?.missed).toBe(false);
    expect(full.empty).toBeNull();
  });

  test('other presets have no days', () => {
    expect(pageView(syncedState(), me, 'inbox', DEFAULT_PRESET_VIEW, ctx).days).toBeNull();
  });

  test('Today and Upcoming have their own empty messages', () => {
    expect(today(syncedState()).empty).toEqual({ kind: 'nothing', messageKey: 'empty.today' });
    expect(pageView(syncedState(), me, 'upcoming', DEFAULT_PRESET_VIEW, ctx).empty).toEqual({
      kind: 'nothing',
      messageKey: 'empty.upcoming',
    });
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

describe("a saved preset's page", () => {
  function withTasks(): DeviceState {
    const state = syncedState();
    addList(state, 'home', 'Home');
    addTask(state, 'milk', 'Buy milk', 'home');
    addTask(state, 'fence', 'Paint fence', 'home', true);
    addTask(state, 'call', 'Call Anna', 'inbox');
    return state;
  }
  const page = (state: DeviceState, settings: Settings) =>
    presetPageView(state, me, settings, mine, ctx);

  test("shows its base's tasks through its own view, under its own title", () => {
    const view = page(withTasks(), savedFrom(listPresetId('home')));
    expect([view.titleKey, view.title, view.content]).toEqual([null, 'Mine', 'found']);
    expect(view.rows.map((row) => row.id)).toEqual(['milk']);
    const all = page(withTasks(), savedFrom(listPresetId('home'), { showCompleted: true }));
    expect(all.rows.map((row) => row.id)).toEqual(['milk', 'fence']);
  });

  test('made from Upcoming, it shows days; from Inbox, the default list', () => {
    const state = withTasks();
    state.tasks.get('call')!.schedule = '2026-12-17';
    expect(page(state, savedFrom('upcoming')).days).toMatchObject([{ rows: [{ id: 'call' }] }]);
    expect(page(state, savedFrom('inbox')).rows.map((row) => row.id)).toEqual(['call']);
  });

  test("adds to its base's list, but doesn't say who shares that list, or offer Share", () => {
    const state = withTasks();
    addList(state, 'house', 'House', 'bob');
    state.grants.set('g', {
      id: 'g',
      userId: me.userId,
      target: { kind: 'list', id: 'house' },
      role: 'editor',
    });
    const view = page(state, savedFrom(listPresetId('house')));
    expect(view.addToListId).toBe('house');
    expect(view.sharedBy).toBeNull();
    expect(view.empty).toEqual({ kind: 'nothing', messageKey: 'empty.list' });
    expect(presetHeaderView(state, me, mine)).toEqual({ shareListId: null, sharedBy: null });
    expect(presetTagIcon(state, mine)).toBeNull();
  });

  test('says when the list or tag it was made from is gone', () => {
    const state = withTasks();
    const gone = page(state, savedFrom(listPresetId('gone')));
    expect([gone.content, gone.title]).toEqual(['not-found', 'Mine']);
    expect(gone.notFoundKey).toBe('errors.saved-list-gone');
    expect(page(state, savedFrom(tagPresetId('gone'))).notFoundKey).toBe('errors.saved-tag-gone');
    // Not until the first sync has brought the user's lists.
    expect(page(emptyState(), savedFrom(listPresetId('gone'))).content).toBe('loading');
  });

  test("one that isn't there is not found, once the first sync is done", () => {
    const view = page(withTasks(), DEFAULT_SETTINGS);
    expect([view.content, view.title]).toEqual(['not-found', null]);
    expect(view.notFoundKey).toBe('errors.not-found');
    expect(page(emptyState(), DEFAULT_SETTINGS).content).toBe('loading');
  });

  test("hides a task its base has by its own view, and not one that isn't its base's", () => {
    const settings = savedFrom(listPresetId('home'), { filterDeadline: 'today' });
    const hidden = (taskId: Id) =>
      hiddenOnPreset(withTasks(), me, settings, mine, ctx, taskId, 'list');
    expect(hidden('milk')).toBe(true);
    expect(hidden('call')).toBe(false);
    expect(hiddenOnPreset(withTasks(), me, DEFAULT_SETTINGS, mine, ctx, 'milk', 'list')).toBe(
      false,
    );
  });
});
