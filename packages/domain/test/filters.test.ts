import { describe, expect, test } from 'vitest';
import { activeFilters, activeKinds, filterDefaults, isChanged, offeredFilters, type FilterRecords } from '../src/filters.ts';
import type { CreatedTask, Tag, Tagging } from '../src/model.ts';
import { presetTasks, upcomingTasks, type PresetInput } from '../src/presets.ts';
import { DEFAULT_PRESET_VIEW, defaultPresetView, type PresetFilters, type BasePreset, type PresetView } from '../src/settings.ts';
import { isHiddenHere } from '../src/tree.ts';
import { created, link, list } from './fixtures.ts';

const view = (opts: Partial<PresetView> = {}): PresetView => ({ ...DEFAULT_PRESET_VIEW, showCompleted: true, ...opts });
const filters = (opts: Partial<PresetFilters> = {}): PresetFilters => ({
  filterLists: [],
  filterTags: null,
  filterDeadline: null,
  filterFits: null,
  filterMatch: 'all',
  ...opts,
});

const tag = (id: string, title: string): Tag => ({ id, ownerId: 'alice', title, color: '', icon: '' });
const tagging = (taskId: string, tagId: string): Tagging => ({ id: `${taskId}#${tagId}`, taskId, tagId });

const lists = new Map(['Inbox', 'Home', 'Garden', 'Work'].map((id) => [id, list(id, 'alice')]));
const tags = new Map([tag('phone', 'Phone'), tag('errands', 'Errands'), tag('errands2', 'errands')].map((t) => [t.id, t]));
const records: FilterRecords = { lists, tags };

const t = (id: string, opts: Partial<CreatedTask> = {}): CreatedTask => created(id, '2026-01-01T00:00:00Z', { listId: 'Inbox', ...opts });

/** Today is Wednesday 2026-11-18 in London. */
const input = (tasks: CreatedTask[], opts: Partial<PresetInput> = {}): PresetInput => ({
  access: { lists, tasks: new Map(tasks.map((task) => [task.id, task])), grants: [] },
  lists,
  tasks,
  links: [],
  userId: 'alice',
  defaultListId: 'Inbox',
  timeZone: 'Europe/London',
  now: Temporal.Instant.from('2026-11-18T12:00:00Z'),
  tags,
  taggings: [],
  ...opts,
});

/** The IDs of the tasks All Tasks shows, sorted. */
const shown = (from: PresetInput, opts: Partial<PresetView>, preset: Exclude<BasePreset, 'upcoming'> = 'all'): string[] =>
  presetTasks(from, preset, view(opts))
    .tasks.map((task) => task.id)
    .sort();
/** The IDs of the tasks Upcoming shows, sorted. */
const upcoming = (from: PresetInput, opts: Partial<PresetView>): string[] =>
  upcomingTasks(from, view(opts))
    .days.flatMap((day) => day.entries.map((entry) => entry.task.id))
    .sort();

describe('the list filter', () => {
  const tasks = ['Home', 'Garden', 'Work'].map((listId) => t(listId.toLowerCase(), { listId, schedule: '2026-11-20' }));

  test('shows the tasks in any of its lists, on every page', () => {
    expect(shown(input(tasks), { filterLists: ['Home'] })).toEqual(['home']);
    expect(shown(input(tasks), { filterLists: ['Home', 'Garden'] })).toEqual(['garden', 'home']);
    expect(upcoming(input(tasks), { filterLists: ['Home', 'Garden'] })).toEqual(['garden', 'home']);
  });

  test('counts what it hides', () => {
    expect(presetTasks(input(tasks), 'all', view({ filterLists: ['Home'] })).hiddenCount).toBe(2);
    expect(upcomingTasks(input(tasks), view({ filterLists: ['Home'] })).hiddenCount).toBe(2);
  });

  test('is ignored where it is not offered', () => {
    const all = [t('milk')];
    expect(shown(input(all), { filterLists: ['Home'] }, 'inbox')).toEqual(['milk']);
    expect(isChanged('inbox', { ...DEFAULT_PRESET_VIEW, filterLists: ['Home'] }, defaultPresetView('inbox'), records)).toBe(false);
  });
});

describe('the tags filter', () => {
  const tasks = ['both', 'phone', 'errands', 'errands2', 'none'].map((id) => t(id, { schedule: '2026-11-20' }));
  const tagged = input(tasks, {
    taggings: [
      tagging('both', 'phone'),
      tagging('both', 'errands2'),
      tagging('phone', 'phone'),
      tagging('errands', 'errands'),
      tagging('errands2', 'errands2'),
      // A tag the user can't see doesn't count for their filters.
      tagging('none', 'unseen'),
    ],
  });

  test('any: at least one of them, by title whatever its case', () => {
    expect(shown(tagged, { filterTags: { mode: 'any', tagIds: ['errands'] } })).toEqual(['both', 'errands', 'errands2']);
    expect(shown(tagged, { filterTags: { mode: 'any', tagIds: ['errands', 'phone'] } })).toEqual(['both', 'errands', 'errands2', 'phone']);
  });

  test('all: every one, where two tags with the same title are one', () => {
    expect(shown(tagged, { filterTags: { mode: 'all', tagIds: ['errands', 'phone'] } })).toEqual(['both']);
    expect(shown(tagged, { filterTags: { mode: 'all', tagIds: ['errands', 'errands2'] } })).toEqual(['both', 'errands', 'errands2']);
  });

  test('none: not one of them', () => {
    expect(shown(tagged, { filterTags: { mode: 'none', tagIds: ['errands'] } })).toEqual(['none', 'phone']);
    expect(shown(tagged, { filterTags: { mode: 'none', tagIds: ['errands', 'phone'] } })).toEqual(['none']);
  });

  test("narrows a tag's page, with taggings that can be walked only once, as the app gives them", () => {
    // Made anew each time: a map's values are used up by walking them.
    const once = () => ({ ...tagged, taggings: new Map([...(tagged.taggings ?? [])].map((one) => [one.id, one])).values() });
    expect(shown(once(), { filterTags: { mode: 'any', tagIds: ['errands'] } }, 'tag-phone')).toEqual(['both']);
    expect(shown(once(), { filterTags: { mode: 'none', tagIds: ['errands'] } }, 'tag-phone')).toEqual(['phone']);
    expect(isHiddenHere(once(), 'tag-phone', view({ filterTags: { mode: 'any', tagIds: ['errands'] } }), 'both', 'list')).toBe(false);
  });

  test('untagged: no tag the user can see', () => {
    expect(shown(tagged, { filterTags: { mode: 'untagged' } })).toEqual(['none']);
    expect(upcoming(tagged, { filterTags: { mode: 'untagged' } })).toEqual(['none']);
  });
});

describe('the deadline filter', () => {
  const tasks = [
    t('yesterday', { deadline: '2026-11-17' }),
    t('today', { deadline: '2026-11-18' }),
    t('in 7 days', { deadline: '2026-11-25' }),
    t('in 8 days', { deadline: '2026-11-26' }),
    t('none'),
    t('done late', { deadline: '2026-11-17', completedAt: '2026-11-18T09:00:00Z' }),
  ];

  test('goes by the day of the deadline, and never calls a completed task overdue', () => {
    expect(shown(input(tasks), { filterDeadline: 'overdue' })).toEqual(['yesterday']);
    expect(shown(input(tasks), { filterDeadline: 'today' })).toEqual(['today', 'yesterday']);
    expect(shown(input(tasks), { filterDeadline: 'week' })).toEqual(['in 7 days', 'today', 'yesterday']);
    expect(shown(input(tasks), { filterDeadline: 'any' })).toEqual(['done late', 'in 7 days', 'in 8 days', 'today', 'yesterday']);
    expect(shown(input(tasks), { filterDeadline: 'none' })).toEqual(['none']);
  });

  test('applies on Upcoming', () => {
    expect(upcoming(input(tasks), { filterDeadline: 'week' })).toEqual(['in 7 days']);
  });

  test("reads a deadline with a time in the account's zone", () => {
    // 00:30 on Thursday in Tokyo is still Wednesday in London.
    const timed = [t('call', { deadline: '2026-11-19T00:30+09:00[Asia/Tokyo]' })];
    expect(shown(input(timed), { filterDeadline: 'today' })).toEqual(['call']);
    expect(shown(input(timed, { timeZone: 'Asia/Tokyo' }), { filterDeadline: 'today' })).toEqual([]);
    expect(shown(input(timed, { timeZone: 'Asia/Tokyo' }), { filterDeadline: 'week' })).toEqual(['call']);
  });

  test('a time that has passed today is both overdue and today', () => {
    const timed = [t('call', { deadline: '2026-11-18T09:00+00:00[Europe/London]' })];
    expect(shown(input(timed), { filterDeadline: 'overdue' })).toEqual(['call']);
    expect(shown(input(timed), { filterDeadline: 'today' })).toEqual(['call']);
  });

  test('counts an implied deadline', () => {
    const linked = input([t('paint'), t('fence', { deadline: '2026-11-18' })], { links: [link('paint', 'fence')] });
    expect(shown(linked, { filterDeadline: 'today' })).toEqual(['fence', 'paint']);
    expect(shown(linked, { filterDeadline: 'none' })).toEqual([]);
  });

  test('moves on when midnight passes', () => {
    const after = input(tasks, { now: Temporal.Instant.from('2026-11-19T00:00:00Z') });
    expect(shown(after, { filterDeadline: 'today' })).toEqual(['today', 'yesterday']);
    expect(shown(after, { filterDeadline: 'week' })).toEqual(['in 7 days', 'in 8 days', 'today', 'yesterday']);
    expect(shown(after, { filterDeadline: 'overdue' })).toEqual(['today', 'yesterday']);
  });
});

describe('the fits-in filter', () => {
  const tasks = [t('10m', { duration: 'PT10M' }), t('60m', { duration: 'PT60M' }), t('24h', { duration: 'PT24H' }), t('none')].map((task) => ({
    ...task,
    schedule: '2026-11-20',
  }));

  test('shows tasks that take that long or less, and none without a duration', () => {
    expect(shown(input(tasks), { filterFits: 'PT9M' })).toEqual([]);
    expect(shown(input(tasks), { filterFits: 'PT10M' })).toEqual(['10m']);
    expect(shown(input(tasks), { filterFits: 'PT1H' })).toEqual(['10m', '60m']);
    expect(upcoming(input(tasks), { filterFits: 'PT1H' })).toEqual(['10m', '60m']);
  });

  test('a day is 24 hours', () => {
    expect(shown(input(tasks), { filterFits: 'P1D' })).toEqual(['10m', '24h', '60m']);
    expect(shown(input(tasks), { filterFits: 'PT23H' })).toEqual(['10m', '60m']);
  });
});

describe('All or Any', () => {
  const tasks = [
    t('home due', { listId: 'Home', deadline: '2026-11-18' }),
    t('home', { listId: 'Home' }),
    t('work due', { listId: 'Work', deadline: '2026-11-18' }),
    t('work', { listId: 'Work' }),
  ];
  const two: Partial<PresetView> = { filterLists: ['Home'], filterDeadline: 'today' };

  test('all: a task must pass every filter; any: one is enough', () => {
    expect(shown(input(tasks), two)).toEqual(['home due']);
    expect(shown(input(tasks), { ...two, filterMatch: 'any' })).toEqual(['home', 'home due', 'work due']);
  });

  test('makes no difference with one filter, or none', () => {
    expect(shown(input(tasks), { filterLists: ['Home'], filterMatch: 'any' })).toEqual(['home', 'home due']);
    expect(shown(input(tasks), { filterMatch: 'any' })).toHaveLength(4);
  });

  test('any never adds a task from outside the preset', () => {
    expect(shown(input(tasks), { ...two, filterMatch: 'any' }, 'today')).toEqual(['home due', 'work due']);
    expect(upcoming(input(tasks), { ...two, filterMatch: 'any' })).toEqual([]);
  });

  test('any never brings back what Next up or the toggles hide', () => {
    const hidden = input(
      [
        t('open', { listId: 'Home', schedule: '2026-11-18' }),
        t('blocked', { listId: 'Home', deadline: '2026-11-18' }),
        t('done', { listId: 'Home', completedAt: '2026-11-18T09:00:00Z' }),
        t('later', { listId: 'Home', schedule: '2026-11-20' }),
      ],
      { links: [link('open', 'blocked')] },
    );
    const any: Partial<PresetView> = { ...two, filterMatch: 'any' };
    expect(shown(hidden, any)).toEqual(['blocked', 'done', 'later', 'open']);
    expect(shown(hidden, { ...any, showBlocked: false })).toEqual(['done', 'later', 'open']);
    expect(shown(hidden, { ...any, showCompleted: false })).toEqual(['blocked', 'later', 'open']);
    expect(shown(hidden, { ...any, showLater: false })).toEqual(['blocked', 'done', 'open']);
  });

  test('a task hidden by a filter and a toggle is counted once', () => {
    const done = t('done', { listId: 'Work', completedAt: '2026-11-18T09:00:00Z' });
    const result = presetTasks(input([...tasks, done]), 'all', view({ filterLists: ['Home'], showCompleted: false }));
    expect(result.hiddenCount).toBe(3);
  });
});

describe('lists and tags that are gone', () => {
  const tasks = [t('home', { listId: 'Home' }), t('work', { listId: 'Work' })];
  const tagged = input(tasks, { taggings: [tagging('home', 'phone')] });

  test('are ignored while another is left', () => {
    expect(shown(tagged, { filterLists: ['gone', 'Home'] })).toEqual(['home']);
    expect(shown(tagged, { filterTags: { mode: 'all', tagIds: ['gone', 'phone'] } })).toEqual(['home']);
  });

  test('turn the filter off when none is left', () => {
    for (const off of [{ filterLists: ['gone'] }, { filterTags: { mode: 'all', tagIds: ['gone'] } }] satisfies Partial<PresetView>[]) {
      expect(shown(tagged, off)).toEqual(['home', 'work']);
      expect(isChanged('all', { ...DEFAULT_PRESET_VIEW, ...off }, defaultPresetView('all'), records)).toBe(false);
    }
  });

  test('a filter that is off this way matches nothing under Any', () => {
    expect(shown(tagged, { filterLists: ['gone'], filterTags: { mode: 'any', tagIds: ['phone'] }, filterMatch: 'any' })).toEqual(['home']);
  });

  test("a trashed list is gone, though the user's access still knows it", () => {
    const live = new Map([...lists].filter(([id]) => id !== 'Garden'));
    const trashed = { ...tagged, lists: live };
    expect(trashed.access.lists.has('Garden')).toBe(true);
    expect(shown(trashed, { filterLists: ['Garden'] })).toEqual(['home', 'work']);
  });
});

describe('which filters count', () => {
  test('the list filter is not offered where there is one list, or none to see', () => {
    for (const preset of ['inbox', 'shared', 'list-Home'] as const) expect(offeredFilters(preset)).toEqual(['tags', 'deadline', 'fits']);
    for (const preset of ['all', 'today', 'upcoming', 'tag-phone'] as const) expect(offeredFilters(preset)).toEqual(['list', 'tags', 'deadline', 'fits']);
  });

  test('activeFilters leaves the stored view as it is, and drops only what is gone', () => {
    const stored = view({ filterLists: ['gone', 'Home'], filterTags: { mode: 'any', tagIds: ['phone', 'gone'] }, filterMatch: 'any' });
    expect(activeFilters('all', stored, records)).toEqual(
      filters({ filterLists: ['Home'], filterTags: { mode: 'any', tagIds: ['phone'] }, filterMatch: 'any' }),
    );
    expect(stored.filterLists).toEqual(['gone', 'Home']);
  });

  test('activeKinds names the filters that are on', () => {
    expect(activeKinds(filters({ filterMatch: 'any' }))).toEqual([]);
    expect(activeKinds(filters({ filterLists: ['Home'], filterTags: { mode: 'untagged' }, filterDeadline: 'none', filterFits: 'PT5M' }))).toEqual([
      'list',
      'tags',
      'deadline',
      'fits',
    ]);
  });
});

describe('isChanged', () => {
  test("is false for a preset's defaults, Today's own included", () => {
    expect(isChanged('today', defaultPresetView('today'), defaultPresetView('today'), records)).toBe(false);
    expect(isChanged('all', defaultPresetView('all'), defaultPresetView('all'), records)).toBe(false);
    expect(isChanged('today', DEFAULT_PRESET_VIEW, defaultPresetView('today'), records)).toBe(true);
  });

  test.each<Partial<PresetView>>([
    { page: 'tree' },
    { showCompleted: true },
    { showBlocked: false },
    { showLater: false },
    { filterLists: ['Home'] },
    { filterTags: { mode: 'untagged' } },
    { filterDeadline: 'none' },
    { filterFits: 'PT15M' },
    { filterMatch: 'any' },
    { sorts: [{ by: 'title', direction: 'asc' }] },
  ])('is true with only %o', (change) => {
    expect(isChanged('all', { ...DEFAULT_PRESET_VIEW, ...change }, defaultPresetView('all'), records)).toBe(true);
  });
});

describe('isChanged and sorts', () => {
  const today = defaultPresetView('today');

  test('is false for the same sorts as by default, and true for others, none, one turned round or another order', () => {
    const changed = (sorts: PresetView['sorts']) => isChanged('today', { ...today, sorts }, defaultPresetView('today'), records);
    expect(changed(today.sorts.map((sort) => ({ ...sort })))).toBe(false);
    expect(changed([])).toBe(true);
    expect(changed(today.sorts.slice(0, 2))).toBe(true);
    expect(changed([...today.sorts].reverse())).toBe(true);
    expect(changed(today.sorts.map(({ by }) => ({ by, direction: 'asc' })))).toBe(true);
  });
});

describe('isChanged and "scheduled later"', () => {
  test('counts only where the toggle is offered', () => {
    for (const preset of ['today', 'upcoming'] as const) {
      expect(isChanged(preset, { ...defaultPresetView(preset), showLater: false }, defaultPresetView(preset), records)).toBe(false);
    }
  });
});

describe('isHiddenHere', () => {
  const from = input([t('home', { listId: 'Home' }), t('work', { listId: 'Work', schedule: '2026-11-20' }), t('done', { completedAt: '2026-11-18T09:00:00Z' })]);

  test('says whether the filters or toggles hide a task the preset has', () => {
    expect(isHiddenHere(from, 'all', view({ filterLists: ['Home'] }), 'work', 'list')).toBe(true);
    expect(isHiddenHere(from, 'all', view({ filterLists: ['Home'] }), 'home', 'list')).toBe(false);
    expect(isHiddenHere(from, 'all', view({ showCompleted: false }), 'done', 'list')).toBe(true);
    expect(isHiddenHere(from, 'upcoming', view({ filterLists: ['Home'] }), 'work', 'list')).toBe(true);
    expect(isHiddenHere(from, 'upcoming', view(), 'work', 'list')).toBe(false);
  });

  test('is false for a task outside the preset, and for one that is not there', () => {
    const overdue = view({ filterDeadline: 'overdue' });
    expect(isHiddenHere(from, 'inbox', overdue, 'home', 'list')).toBe(false);
    expect(isHiddenHere(from, 'upcoming', overdue, 'home', 'list')).toBe(false);
    expect(isHiddenHere(from, 'all', overdue, 'unknown', 'list')).toBe(false);
  });
});

describe('filterDefaults', () => {
  const defaults = (opts: Partial<PresetFilters>, tagOrder: string[] = []) => filterDefaults(filters(opts), tagOrder, records);

  test('gives the list only when there is exactly one', () => {
    expect(defaults({ filterLists: ['Home'] })).toEqual({ listId: 'Home', tagIds: [] });
    expect(defaults({ filterLists: ['Home', 'Garden'] })).toEqual({ listId: null, tagIds: [] });
    expect(defaults({})).toEqual({ listId: null, tagIds: [] });
  });

  test('gives every tag of All, the one tag of Any, and otherwise none', () => {
    const both = { mode: 'all' as const, tagIds: ['phone', 'errands'] };
    // In the user's order, not the filter's.
    expect(defaults({ filterTags: both }, ['errands', 'phone']).tagIds).toEqual(['errands', 'phone']);
    expect(defaults({ filterTags: both }, ['phone', 'errands']).tagIds).toEqual(['phone', 'errands']);
    expect(defaults({ filterTags: { mode: 'any', tagIds: ['phone'] } }).tagIds).toEqual(['phone']);
    expect(defaults({ filterTags: { mode: 'any', tagIds: ['phone', 'errands'] } }).tagIds).toEqual([]);
    expect(defaults({ filterTags: { mode: 'none', tagIds: ['phone'] } }).tagIds).toEqual([]);
    expect(defaults({ filterTags: { mode: 'untagged' } }).tagIds).toEqual([]);
  });

  test("takes the first in the user's order of tags with the same title, which count as one", () => {
    for (const mode of ['all', 'any'] as const) {
      const filterTags = { mode, tagIds: ['errands', 'errands2'] };
      expect(defaults({ filterTags }, ['errands2', 'phone', 'errands']).tagIds).toEqual(['errands2']);
      expect(defaults({ filterTags }, ['errands', 'errands2']).tagIds).toEqual(['errands']);
    }
  });

  test('gives nothing under Any with two filters on, and the only one otherwise', () => {
    const filterTags = { mode: 'all' as const, tagIds: ['phone'] };
    expect(defaults({ filterLists: ['Home'], filterTags, filterMatch: 'any' })).toEqual({ listId: null, tagIds: [] });
    expect(defaults({ filterLists: ['Home'], filterDeadline: 'today', filterMatch: 'any' })).toEqual({ listId: null, tagIds: [] });
    expect(defaults({ filterLists: ['Home'], filterMatch: 'any' })).toEqual({ listId: 'Home', tagIds: [] });
    expect(defaults({ filterTags, filterMatch: 'any' })).toEqual({ listId: null, tagIds: ['phone'] });
    expect(defaults({ filterLists: ['Home'], filterTags })).toEqual({ listId: 'Home', tagIds: ['phone'] });
  });
});
