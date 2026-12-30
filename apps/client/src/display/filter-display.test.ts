import type { Me } from '@tdl/app-core';
import {
  activeFilters,
  DEFAULT_SETTINGS,
  defaultPresetView,
  filterDefaults,
  listPresetId,
  presetView,
  type BasePreset,
  type Id,
  type PresetId,
  type PresetView,
  type Settings,
} from '@tdl/domain';
import type { DeviceState } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import { toggleTagFilter } from '../forms/setting-changes.ts';
import {
  chipsWithOpen,
  deadlineFilterRows,
  filterRowView,
  fitsFilterRows,
  itemAfter,
  listFilterRows,
  listRows,
  tagFilterRows,
  tagRows,
} from './filter-display.ts';

const me: Me = { userId: 'me', username: 'alice', defaultListId: 'inbox' };

/** A device with these lists and tags, as titles by ID. */
function device(lists: Record<Id, string>, tags: Record<Id, string> = {}): DeviceState {
  const common = { color: '', icon: '', createdAt: '2026-12-15T00:00:00.000Z' };
  return {
    lists: new Map(
      Object.entries(lists).map(([id, title]) => [
        id,
        { id, title, ownerId: 'me', editorsCanShare: false, ...common },
      ]),
    ),
    tasks: new Map(),
    links: new Map(),
    subtasks: new Map(),
    tags: new Map(
      Object.entries(tags).map(([id, title]) => [id, { id, title, ownerId: 'me', ...common }]),
    ),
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

const state = device(
  { inbox: 'Inbox', home: 'Home', garden: 'Garden', work: 'Work' },
  { errands: 'Errands', phone: 'Phone', weekend: 'Weekend' },
);

function settingsWith(
  preset: BasePreset,
  view: Partial<PresetView>,
  more: Partial<Settings> = {},
): Settings {
  const presets = { [preset]: { ...defaultPresetView(preset), ...view } };
  return { ...DEFAULT_SETTINGS, ...more, presets };
}

const row = (view: Partial<PresetView>, preset: BasePreset = 'all', more: Partial<Settings> = {}) =>
  filterRowView(state, settingsWith(preset, view, more), preset);

/** The label of a filter's chip on All tasks. */
const label = (kind: string, view: Partial<PresetView>, more: Partial<Settings> = {}) =>
  row(view, 'all', more).chips.find((chip) => chip.kind === kind)?.label;

describe('filterRowView', () => {
  test('with nothing on: List, Deadline and Next up, all off, and the rest under + Filter', () => {
    expect(row({})).toEqual({
      chips: [
        { kind: 'list', on: false, label: { key: 'quickFilters.list' }, removeLabel: null },
        { kind: 'deadline', on: false, label: { key: 'quickFilters.deadline' }, removeLabel: null },
        { kind: 'nextUp', on: false, label: { key: 'quickFilters.nextUp' }, removeLabel: null },
      ],
      more: ['tags', 'fits'],
      match: null,
      changed: false,
      advanced: null,
    });
  });

  describe('with the advanced filter', () => {
    const filterAdvanced: PresetView['filterAdvanced'] = {
      match: 'all',
      items: [
        { field: 'highPriority', op: 'yes' },
        {
          match: 'any',
          items: [
            { field: 'repeats', op: 'yes' },
            { field: 'nextUp', op: 'no' },
          ],
        },
      ],
    };
    const building = (view: Partial<PresetView>, preset: BasePreset = 'all') =>
      filterRowView(state, settingsWith(preset, view), preset, true);

    test('one chip with how many conditions it has, and no quick filters', () => {
      const view = row({ filterAdvanced, filterDeadline: 'today', filterMatch: 'any' });
      expect(view).toEqual({
        chips: [],
        more: [],
        match: null,
        changed: true,
        advanced: { label: { key: 'quickFilters.advancedOn', count: 3 }, on: true },
      });
      expect(chipsWithOpen(view, 'tags')).toEqual([]);
    });

    test('while the builder is open, its chip is there whatever is stored', () => {
      expect(building({ filterAdvanced }).advanced).toEqual(row({ filterAdvanced }).advanced);
      expect(building({})).toEqual({
        chips: [],
        more: [],
        match: null,
        changed: false,
        advanced: { label: { key: 'quickFilters.advancedNone' }, on: false },
      });
      // The quick filters it shows as conditions.
      expect(building({ filterDeadline: 'today', filterMatch: 'any' }, 'today').advanced).toEqual({
        label: { key: 'quickFilters.advancedOn', count: 2 },
        on: false,
      });
    });
  });

  test('Tags and Fits in get a chip after Next up while on, and leave + Filter', () => {
    const { chips, more } = row({ filterFits: 'PT15M', filterTags: { mode: 'untagged' } });
    expect(chips.map((chip) => chip.kind)).toEqual(['list', 'deadline', 'nextUp', 'tags', 'fits']);
    expect(chips.map((chip) => chip.on)).toEqual([false, false, false, true, true]);
    expect(more).toEqual([]);
    expect(row({ filterFits: 'PT15M' }).more).toEqual(['tags']);
  });

  test('a chip that is on can be removed; Next up is a plain toggle', () => {
    const { chips } = row({ filterLists: ['home'], showBlocked: false });
    expect(chips.map((chip) => chip.removeLabel)).toEqual([
      { key: 'quickFilters.remove.list' },
      null,
      null,
    ]);
    expect(chips[2]?.on).toBe(true);
  });

  test('Next up starts on for Today', () => {
    const { chips, changed } = filterRowView(state, DEFAULT_SETTINGS, 'today');
    expect(chips.find((chip) => chip.kind === 'nextUp')?.on).toBe(true);
    expect(changed).toBe(false);
  });

  test("no List chip on Inbox, a list's page or Shared with me", () => {
    for (const preset of ['inbox', listPresetId('home'), 'shared'] as const) {
      const { chips } = row({ filterLists: ['home'] }, preset);
      expect(chips.map((chip) => chip.kind)).toEqual(['deadline', 'nextUp']);
    }
  });

  test("List says the first list in the user's order, and how many more", () => {
    expect(label('list', { filterLists: ['home'] })).toEqual({
      key: 'quickFilters.listOn',
      params: { title: 'Home' },
    });
    expect(
      label('list', { filterLists: ['garden', 'work', 'home'] }, { listOrder: ['home', 'garden'] }),
    ).toEqual({ key: 'quickFilters.listOnMore', params: { title: 'Home' }, count: 2 });
  });

  test('a list or tag that is gone is left out, and with none left the filter is off', () => {
    expect(label('list', { filterLists: ['gone', 'home'] })).toMatchObject({
      key: 'quickFilters.listOn',
      params: { title: 'Home' },
    });
    const view = row({
      filterLists: ['gone'],
      filterTags: { mode: 'any', tagIds: ['gone'] },
      filterDeadline: 'any',
    });
    expect(view.chips.map((chip) => chip.on)).toEqual([false, true, false]);
    expect(view.more).toEqual(['tags', 'fits']);
    expect(view.match).toBeNull();
  });

  test("Tags says how they combine and which, in the user's order, a title once", () => {
    for (const mode of ['any', 'all', 'none'] as const) {
      expect(
        label(
          'tags',
          { filterTags: { mode, tagIds: ['phone', 'errands'] } },
          { tagOrder: ['errands'] },
        ),
      ).toEqual({ key: `quickFilters.tagsOn.${mode}`, params: { titles: 'Errands, Phone' } });
    }
    expect(label('tags', { filterTags: { mode: 'untagged' } })).toEqual({
      key: 'quickFilters.tagsOn.untagged',
    });
    const twice = device({ inbox: 'Inbox' }, { a: 'Phone', b: 'phone' });
    const settings = settingsWith('all', { filterTags: { mode: 'any', tagIds: ['b', 'a'] } });
    expect(filterRowView(twice, settings, 'all').chips.at(-1)?.label.params).toEqual({
      titles: 'Phone',
    });
  });

  test('Deadline and Fits in say what they filter', () => {
    expect(label('deadline', { filterDeadline: 'week' })).toEqual({
      key: 'quickFilters.deadlineOn.week',
    });
    const fits = (filterFits: string) => label('fits', { filterFits });
    expect(fits('PT15M')).toEqual({ key: 'quickFilters.fitsOn.minutes', count: 15 });
    expect(fits('PT2H')).toEqual({ key: 'quickFilters.fitsOn.hours', count: 2 });
    expect(fits('P1D')).toEqual({ key: 'quickFilters.fitsOn.days', count: 1 });
    // The same length as a choice in the menu, so it says the same.
    expect(fits('PT60M')).toEqual({ key: 'quickFilters.fitsOn.hours', count: 1 });
  });

  test('All or Any shows with two of the filters it combines on, or while it says Any', () => {
    expect(row({ filterDeadline: 'any' }).match).toBeNull();
    // Next up isn't one of them.
    expect(row({ filterDeadline: 'any', showBlocked: false }).match).toBeNull();
    expect(row({ filterDeadline: 'any', filterFits: 'PT5M' }).match).toBe('all');
    expect(row({ filterMatch: 'any' }).match).toBe('any');
  });

  test('changed: whether the preset differs from its defaults', () => {
    expect(row({ filterDeadline: 'any' }).changed).toBe(true);
    expect(row({ showCompleted: true }).changed).toBe(true);
    expect(row({ filterLists: ['gone'] }).changed).toBe(false);
  });
});

describe('chipsWithOpen', () => {
  const kinds = (view: Partial<PresetView>, open: Parameters<typeof chipsWithOpen>[1]) =>
    chipsWithOpen(row(view), open).map((chip) => `${chip.kind}${chip.on ? ' on' : ''}`);

  test('a filter that is off has its chip while its menu is open, in its place', () => {
    expect(kinds({}, 'tags')).toEqual(['list', 'deadline', 'nextUp', 'tags']);
    expect(kinds({ filterFits: 'PT5M' }, 'tags')).toEqual([
      'list',
      'deadline',
      'nextUp',
      'tags',
      'fits on',
    ]);
    expect(kinds({ filterTags: { mode: 'untagged' } }, 'fits')).toEqual([
      'list',
      'deadline',
      'nextUp',
      'tags on',
      'fits',
    ]);
  });

  test('otherwise the chips are as they are', () => {
    expect(kinds({}, null)).toEqual(['list', 'deadline', 'nextUp']);
    expect(kinds({}, 'more')).toEqual(['list', 'deadline', 'nextUp']);
    expect(kinds({}, 'list')).toEqual(['list', 'deadline', 'nextUp']);
  });
});

describe('itemAfter', () => {
  test('stays on an item that is still there, else goes to the next, else the last', () => {
    expect(itemAfter(['list', 'tags', 'more'], ['list', 'tags'], 'tags')).toBe('tags');
    expect(itemAfter(['list', 'tags', 'fits', 'match'], ['list', 'fits', 'more'], 'tags')).toBe(
      'fits',
    );
    expect(itemAfter(['list', 'more', 'match'], ['list', 'more'], 'match')).toBe('more');
    expect(itemAfter(['list'], [], 'list')).toBeNull();
  });
});

describe('listFilterRows', () => {
  test("Inbox, then the other lists in the user's order, shared ones too", () => {
    const shared = device({ home: 'Home', theirs: 'Bake sale', inbox: 'Inbox', work: 'Work' });
    shared.lists.get('theirs')!.ownerId = 'bob';
    const settings = settingsWith(
      'all',
      { filterLists: ['home', 'gone'] },
      { listOrder: ['work'] },
    );
    const rows = listFilterRows(shared, settings, me, 'all');
    expect(rows.map(({ title, ticked }) => [title, ticked])).toEqual([
      ['Inbox', false],
      ['Work', false],
      ['Bake sale', false],
      ['Home', true],
    ]);
  });
});

describe('listRows and tagRows', () => {
  test('tick the IDs given, whatever the quick filters are', () => {
    const settings = settingsWith('all', { filterLists: ['work'] });
    const ticked = (rows: { title: string; ticked: boolean }[]) =>
      rows.filter((r) => r.ticked).map((r) => r.title);
    expect(ticked(listRows(state, settings, me, ['home', 'gone']))).toEqual(['Home']);
    expect(ticked(tagRows(state, settings, ['phone', 'errands']))).toEqual(['Errands', 'Phone']);
  });
});

describe('tagFilterRows', () => {
  const twice = device({ inbox: 'Inbox' }, { errands: 'Errands', mine: 'Phone', theirs: 'phone' });

  test("one row for each title, in the user's order, ticked if any of its tags is", () => {
    const settings = settingsWith(
      'all',
      { filterTags: { mode: 'all', tagIds: ['mine'] } },
      { tagOrder: ['theirs'] },
    );
    expect(
      tagFilterRows(twice, settings, 'all').map(({ ids, title, ticked }) => [ids, title, ticked]),
    ).toEqual([
      [['theirs', 'mine'], 'phone', true],
      [['errands'], 'Errands', false],
    ]);
  });

  test('none is ticked under "No tags"', () => {
    const settings = settingsWith('all', { filterTags: { mode: 'untagged' } });
    expect(tagFilterRows(twice, settings, 'all').some((r) => r.ticked)).toBe(false);
  });

  test("a new task gets the first in the user's order of a ticked row's tags", () => {
    const order = { tagOrder: ['theirs', 'mine'] };
    const phone = tagFilterRows(twice, settingsWith('all', {}, order), 'all')[0]!;
    const filterTags = toggleTagFilter(null, phone.ids);
    // Even once the user has put the other one first.
    for (const tagOrder of [order.tagOrder, ['mine', 'theirs']]) {
      const settings = settingsWith('all', { filterTags }, { tagOrder });
      const filters = activeFilters('all', presetView(settings, 'all'), twice);
      expect(filterDefaults(filters, tagOrder, twice).tagIds).toEqual([tagOrder[0]]);
    }
  });
});

describe('deadlineFilterRows', () => {
  test('every choice, with the one that is on', () => {
    const rows = deadlineFilterRows(settingsWith('all', { filterDeadline: 'week' }), 'all');
    expect(rows.map(({ value, chosen }) => [value, chosen])).toEqual([
      ['overdue', false],
      ['today', false],
      ['week', true],
      ['any', false],
      ['none', false],
    ]);
  });
});

describe('fitsFilterRows', () => {
  const rows = (filterFits: string | null) =>
    fitsFilterRows(settingsWith('all', { filterFits }), 'all');
  const values = (filterFits: string | null) => rows(filterFits).map((r) => r.value);
  const chosen = (filterFits: string | null) =>
    rows(filterFits).flatMap((r) => (r.chosen ? [r.value] : []));

  test('the usual lengths, and one typed in its place by length', () => {
    expect(values(null)).toEqual(['PT5M', 'PT15M', 'PT30M', 'PT1H', 'PT2H', 'PT4H']);
    expect(chosen(null)).toEqual([]);
    expect(values('PT45M')).toEqual(['PT5M', 'PT15M', 'PT30M', 'PT45M', 'PT1H', 'PT2H', 'PT4H']);
    expect(chosen('PT45M')).toEqual(['PT45M']);
  });

  test('one typed that is as long as a choice is that choice', () => {
    expect(values('PT60M')).toHaveLength(6);
    expect(chosen('PT60M')).toEqual(['PT1H']);
  });
});

describe('the row of a saved preset', () => {
  const saved: PresetId = 'saved-mine';
  const own = { filterLists: ['home', 'work'], filterMatch: 'any' as const };
  const settings = (base: BasePreset, changes: Partial<PresetView> = {}): Settings => {
    const view = { ...defaultPresetView(base), ...own };
    return {
      ...DEFAULT_SETTINGS,
      saved: new Map([['mine', { id: 'mine', title: 'Mine', base, view }]]),
      presets: { [saved]: { ...view, ...changes } },
    };
  };
  const rowOf = (from: Settings) => filterRowView(state, from, saved);

  test('has the filters saved in it, and is changed only once they differ', () => {
    const view = rowOf(settings('all'));
    expect(view.chips[0]).toMatchObject({ kind: 'list', on: true });
    expect([view.match, view.changed]).toEqual(['any', false]);
    expect(rowOf(settings('all', { filterLists: ['work', 'home'] })).changed).toBe(false);
    expect(rowOf(settings('all', { filterLists: ['home'] })).changed).toBe(true);
  });

  test('offers the filters of what it was made from', () => {
    expect(rowOf(settings('inbox')).chips.map((chip) => chip.kind)).toEqual(['deadline', 'nextUp']);
  });

  test("is empty for one that isn't there", () => {
    expect(rowOf(DEFAULT_SETTINGS)).toEqual({
      advanced: null,
      chips: [],
      more: [],
      match: null,
      changed: false,
    });
  });
});
