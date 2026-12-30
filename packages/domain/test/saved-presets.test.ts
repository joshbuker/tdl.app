import { describe, expect, test } from 'vitest';
import type { FilterGroup } from '../src/filter-group.ts';
import { activeFilters, isChanged, sameViewValue, type FilterRecords } from '../src/filters.ts';
import type { Tag } from '../src/model.ts';
import { baseOf, savedPresetId } from '../src/saved-presets.ts';
import {
  DEFAULT_PRESET_VIEW,
  DEFAULT_SETTINGS,
  defaultPresetView,
  defaultViewOf,
  isAccountOnly,
  isPresetId,
  offersShowLater,
  openTarget,
  presetField,
  presetView,
  resolveSettings,
  savedField,
  savedIdOfPreset,
  validateSetting,
  type BasePreset,
  type PresetId,
  type PresetView,
  type SavedPresetField,
  type Settings,
} from '../src/settings.ts';
import { list } from './fixtures.ts';

const ID = '0190a1b2-c3d4-7e5f-8a6b-000000000001';
const OTHER = '0190a1b2-c3d4-7e5f-8a6b-000000000002';
const HOME = '0190a1b2-c3d4-7e5f-8a6b-00000000000a';
const WORK = '0190a1b2-c3d4-7e5f-8a6b-00000000000b';
const PHONE = '0190a1b2-c3d4-7e5f-8a6b-00000000000c';
const ERRANDS = '0190a1b2-c3d4-7e5f-8a6b-00000000000d';
const saved = savedPresetId(ID);

const tag = (id: string, title: string): [string, Tag] => [id, { id, ownerId: 'alice', title, color: '', icon: '' }];
const records: FilterRecords = {
  lists: new Map([HOME, WORK].map((id) => [id, list(id, 'alice')])),
  tags: new Map([tag(PHONE, 'Phone'), tag(ERRANDS, 'Errands')]),
};

type Fields = Partial<Record<SavedPresetField, unknown>>;
const stored = (fields: Fields, id = ID): [string, unknown][] =>
  Object.entries(fields).map(([property, value]) => [savedField(id, property as SavedPresetField), value]);
const resolve = (account: [string, unknown][], overrides: [string, unknown][] = []): Settings => resolveSettings(new Map(account), new Map(overrides));

/** The settings with one saved from `base`, and then changed on its page. */
function settingsOf(base: BasePreset, view: Partial<PresetView>, changes: Partial<PresetView> = {}): Settings {
  const changed = Object.entries(changes).map(([property, value]): [string, unknown] => [presetField(saved, property as keyof PresetView), value]);
  return resolve([...stored({ title: 'Quick calls', base, view: { ...defaultPresetView(base), ...view } }), ...changed]);
}

const changedIn = (settings: Settings): boolean => {
  const base = baseOf(settings, saved);
  if (base === null) throw new Error('not there');
  return isChanged(base, presetView(settings, saved), defaultViewOf(settings, saved), records);
};

describe('the fields of a saved preset', () => {
  test('are named after its ID, and account-only', () => {
    expect(savedField(ID, 'title')).toBe(`saved.${ID}.title`);
    for (const property of ['title', 'base', 'view', 'deleted'] as const) expect(isAccountOnly(savedField(ID, property))).toBe(true);
    expect(isAccountOnly(presetField(saved, 'page'))).toBe(false);
    expect(isAccountOnly('savedOrder')).toBe(false);
  });

  test('a title is checked as a list title is', () => {
    const title = savedField(ID, 'title');
    expect(validateSetting(title, '  Quick calls ')).toEqual({ ok: true, value: 'Quick calls' });
    expect(validateSetting(title, 'x'.repeat(500)).ok).toBe(true);
    for (const value of ['', '   ', 'x'.repeat(501), 7, null]) {
      expect(validateSetting(title, value)).toEqual({ ok: false, errors: [{ field: title, code: 'invalid' }] });
    }
  });

  test('a base is any preset but a saved one', () => {
    for (const base of ['inbox', 'today', 'upcoming', 'shared', 'all', `list-${HOME}`, `tag-${PHONE}`]) {
      expect(validateSetting(savedField(ID, 'base'), base)).toEqual({ ok: true, value: base });
    }
    for (const base of [saved, savedPresetId(OTHER), 'someday', 'list-home', null]) {
      expect(validateSetting(savedField(ID, 'base'), base).ok).toBe(false);
    }
  });

  test('a view keeps what it knows, one property at a time', () => {
    const view = savedField(ID, 'view');
    expect(validateSetting(view, { page: 'tree', showCompleted: 'yes', board: 1, filterFits: 'PT15M', sorts: [{ by: 'colour', direction: 'asc' }] })).toEqual({
      ok: true,
      value: { page: 'tree', filterFits: 'PT15M' },
    });
    const whole = { ...DEFAULT_PRESET_VIEW, filterLists: [HOME] };
    expect(validateSetting(view, whole)).toEqual({ ok: true, value: whole });
    expect(validateSetting(view, {})).toEqual({ ok: true, value: {} });
    for (const value of [null, 'tree', []]) expect(validateSetting(view, value).ok).toBe(false);
  });

  test('deleted is a boolean', () => {
    expect(validateSetting(savedField(ID, 'deleted'), true)).toEqual({ ok: true, value: true });
    expect(validateSetting(savedField(ID, 'deleted'), 1).ok).toBe(false);
  });

  test('any other field, or one of a bad ID, is unknown', () => {
    for (const field of [`saved.${ID}.colour`, `saved.${ID}`, 'saved.errands.title', `saved.${ID.toUpperCase()}.title`, 'saved', `saved.${ID}.toString`]) {
      expect(validateSetting(field, 'x')).toEqual({ ok: false, errors: [{ field, code: 'unknown-field' }] });
    }
  });

  test('the order holds distinct IDs, and is empty by default', () => {
    expect(DEFAULT_SETTINGS.savedOrder).toEqual([]);
    expect(resolve([['savedOrder', [OTHER, ID]]]).savedOrder).toEqual([OTHER, ID]);
    expect(validateSetting('savedOrder', [ID, ID]).ok).toBe(false);
  });
});

describe('which saved presets are there', () => {
  const whole = { title: 'Quick calls', base: 'all', view: { ...DEFAULT_PRESET_VIEW, filterFits: 'PT15M' } };

  test('one with a title and a base', () => {
    expect(resolve(stored(whole)).saved).toEqual(new Map([[ID, { id: ID, ...whole }]]));
    expect(resolve([]).saved.size).toBe(0);
  });

  test('not one without a valid title or base, or that is deleted', () => {
    const there = (fields: Fields): boolean => resolve(stored(fields)).saved.has(ID);
    expect(there({ base: whole.base, view: whole.view })).toBe(false);
    expect(there({ title: whole.title, view: whole.view })).toBe(false);
    expect(there({ ...whole, title: ' ' })).toBe(false);
    expect(there({ ...whole, base: saved })).toBe(false);
    expect(there({ ...whole, deleted: true })).toBe(false);
    expect(there({ deleted: true, ...whole })).toBe(false);
    expect(there({ ...whole, deleted: false })).toBe(true);
  });

  test("what its view lacks, or has wrong, is its base's default", () => {
    const viewFrom = (base: string, view?: unknown) => resolve(stored({ title: 'Mine', base, ...(view === undefined ? {} : { view }) })).saved.get(ID)?.view;
    expect(viewFrom('today')).toEqual(defaultPresetView('today'));
    expect(viewFrom('today', 'tree')).toEqual(defaultPresetView('today'));
    expect(viewFrom('today', { page: 'tree', showBlocked: 'no', sorts: 'title', board: 1 })).toEqual({ ...defaultPresetView('today'), page: 'tree' });
    expect(viewFrom('all', { showCompleted: true })).toEqual({ ...DEFAULT_PRESET_VIEW, showCompleted: true });
  });

  test("a device can't override any of it", () => {
    const settings = resolve(stored(whole), [...stored({ title: 'Mine', view: {}, deleted: true }), ...stored(whole, OTHER)]);
    expect(settings.saved).toEqual(new Map([[ID, { id: ID, ...whole }]]));
  });
});

describe('the ID of a saved preset', () => {
  test('is saved- and its ID, valid wherever a preset is', () => {
    expect(saved).toBe(`saved-${ID}`);
    expect(savedIdOfPreset(saved)).toBe(ID);
    for (const preset of ['inbox', `list-${HOME}`, `tag-${PHONE}`] as const) expect(savedIdOfPreset(preset)).toBeNull();
    expect(isPresetId(saved)).toBe(true);
    expect(isPresetId('saved-errands')).toBe(false);
    expect(isPresetId('saved-')).toBe(false);
    expect(validateSetting('start', { preset: saved, page: null }).ok).toBe(true);
    expect(validateSetting('tabs', [{ kind: 'preset', preset: saved, page: 'tree' }]).ok).toBe(true);
    expect(validateSetting(presetField(saved, 'page'), 'tree').ok).toBe(true);
    expect(validateSetting('preset.saved-errands.page', 'tree').ok).toBe(false);
  });

  test('its base is the preset it was made from; any other preset is its own', () => {
    const settings = settingsOf(`list-${HOME}`, {});
    expect(baseOf(settings, saved)).toBe(`list-${HOME}`);
    expect(baseOf(settings, savedPresetId(OTHER))).toBeNull();
    for (const preset of ['today', `list-${HOME}`, `tag-${PHONE}`] as const) expect(baseOf(settings, preset)).toBe(preset);
  });

  test('opening one that is not available gives Inbox', () => {
    const settings = settingsOf('all', { page: 'tree' });
    const available = (preset: PresetId): boolean => baseOf(settings, preset) !== null;
    expect(openTarget({ preset: saved, page: null }, settings, available)).toEqual({ preset: saved, page: 'tree' });
    expect(openTarget({ preset: savedPresetId(OTHER), page: null }, settings, available)).toEqual({ preset: 'inbox', page: 'list' });
  });
});

describe('what a saved preset shows', () => {
  const advanced: FilterGroup = { match: 'any', items: [{ field: 'list', op: 'any', listIds: [HOME, WORK] }, { field: 'nextUp', op: 'yes' }] };

  test('is what was saved, until it is changed', () => {
    const view: Partial<PresetView> = { page: 'tree', showCompleted: true, filterDeadline: 'week', sorts: [{ by: 'title', direction: 'asc' }] };
    const expected = { ...DEFAULT_PRESET_VIEW, ...view };
    expect(defaultViewOf(settingsOf('all', view), saved)).toEqual(expected);
    expect(presetView(settingsOf('all', view), saved)).toEqual(expected);
    // One property changed: the rest stays as saved.
    const changed = settingsOf('all', view, { filterDeadline: null });
    expect(presetView(changed, saved)).toEqual({ ...expected, filterDeadline: null });
    expect(defaultViewOf(changed, saved)).toEqual(expected);
  });

  test("any other preset's default is its own, and one that isn't there has the usual", () => {
    expect(defaultViewOf(DEFAULT_SETTINGS, 'today')).toEqual(defaultPresetView('today'));
    expect(defaultViewOf(DEFAULT_SETTINGS, saved)).toEqual(DEFAULT_PRESET_VIEW);
    expect(presetView(resolve([[presetField(saved, 'page'), 'tree']]), saved)).toEqual({ ...DEFAULT_PRESET_VIEW, page: 'tree' });
  });

  test('a device can have a value of its own for its page', () => {
    const settings = resolve(stored({ title: 'Mine', base: 'all', view: { page: 'tree' } }), [[presetField(saved, 'page'), 'graph']]);
    expect(presetView(settings, saved).page).toBe('graph');
    expect(defaultViewOf(settings, saved).page).toBe('tree');
  });

  const views: [string, Partial<PresetView>, Partial<PresetView>][] = [
    ['the page', { page: 'tree' }, { page: 'list' }],
    ['completed tasks', { showCompleted: true }, { showCompleted: false }],
    ['Next up', { showBlocked: false }, { showBlocked: true }],
    ['scheduled later', { showLater: false }, { showLater: true }],
    ['sorts', { sorts: [{ by: 'title', direction: 'asc' }] }, { sorts: [] }],
    ['the list filter', { filterLists: [HOME, WORK] }, { filterLists: [HOME] }],
    ['the tags filter', { filterTags: { mode: 'any', tagIds: [PHONE] } }, { filterTags: { mode: 'none', tagIds: [PHONE] } }],
    ['the deadline filter', { filterDeadline: 'today' }, { filterDeadline: 'week' }],
    ['the fits-in filter', { filterFits: 'PT15M' }, { filterFits: null }],
    ['All or Any', { filterMatch: 'any' }, { filterMatch: 'all' }],
    ['the advanced filter', { filterAdvanced: advanced }, { filterAdvanced: { ...advanced, match: 'all' } }],
    ['the advanced filter taken off', { filterAdvanced: advanced }, { filterAdvanced: null }],
  ];
  test.each(views)('it is changed only once %s differs from what was saved', (_, view, change) => {
    expect(changedIn(settingsOf('all', view))).toBe(false);
    expect(changedIn(settingsOf('all', view, view))).toBe(false);
    const changed = settingsOf('all', view, change);
    expect(changedIn(changed)).toBe(true);
    // Saved again as it is: no longer changed, with the changes still stored.
    expect(changedIn(settingsOf('all', presetView(changed, saved), change))).toBe(false);
  });

  test('the same lists and tags in another order are no change', () => {
    expect(changedIn(settingsOf('all', { filterLists: [HOME, WORK] }, { filterLists: [WORK] }))).toBe(true);
    expect(changedIn(settingsOf('all', { filterLists: [HOME, WORK] }, { filterLists: [WORK, HOME] }))).toBe(false);
    const tags = (tagIds: string[]): Partial<PresetView> => ({ filterTags: { mode: 'all', tagIds } });
    expect(changedIn(settingsOf('all', tags([PHONE, ERRANDS]), tags([ERRANDS, PHONE])))).toBe(false);
    const reticked: FilterGroup = { ...advanced, items: [{ field: 'list', op: 'any', listIds: [WORK, HOME] }, { field: 'nextUp', op: 'yes' }] };
    expect(changedIn(settingsOf('all', { filterAdvanced: advanced }, { filterAdvanced: reticked }))).toBe(false);
  });

  test("lists and tags that are gone don't count, as saved or as changed", () => {
    expect(changedIn(settingsOf('all', { filterLists: [HOME, OTHER] }, { filterLists: [HOME] }))).toBe(false);
    expect(changedIn(settingsOf('all', { filterLists: [OTHER] }, { filterLists: [] }))).toBe(false);
    expect(changedIn(settingsOf('all', { filterLists: [OTHER] }, { filterLists: [HOME] }))).toBe(true);
  });

  test('quick filters, Next up included, are ignored while the advanced filter is on', () => {
    const quick: Partial<PresetView> = { filterDeadline: 'today', filterMatch: 'any', showBlocked: false };
    expect(changedIn(settingsOf('all', { filterAdvanced: advanced }, quick))).toBe(false);
    expect(changedIn(settingsOf('all', { filterAdvanced: advanced }, { ...quick, filterAdvanced: null }))).toBe(true);
  });

  test('one made on Today has its rules: no "scheduled later", and its own default', () => {
    const settings = settingsOf('today', {}, { showLater: false });
    expect(changedIn(settings)).toBe(false);
    expect(offersShowLater(baseOf(settings, saved) as BasePreset)).toBe(false);
    expect(presetView(settings, saved).showBlocked).toBe(false);
  });

  test("filters are those its base offers", () => {
    const settings = settingsOf('inbox', { filterLists: [HOME], filterFits: 'PT15M' });
    expect(activeFilters('inbox', presetView(settings, saved), records)).toMatchObject({ filterLists: [], filterFits: 'PT15M' });
  });
});

describe('sameViewValue', () => {
  const view = (opts: Partial<PresetView>): PresetView => ({ ...DEFAULT_PRESET_VIEW, ...opts });

  test('compares one property, whatever the others are', () => {
    expect(sameViewValue('page', view({ page: 'tree' }), view({ page: 'tree', showCompleted: true }))).toBe(true);
    expect(sameViewValue('page', view({ page: 'tree' }), view({}))).toBe(false);
  });

  test('lists and tags are sets, but the order of sorts counts', () => {
    expect(sameViewValue('filterLists', view({ filterLists: [HOME, WORK] }), view({ filterLists: [WORK, HOME] }))).toBe(true);
    expect(sameViewValue('filterLists', view({ filterLists: [HOME, WORK] }), view({ filterLists: [WORK] }))).toBe(false);
    const sorts: PresetView['sorts'] = [
      { by: 'title', direction: 'asc' },
      { by: 'deadline', direction: 'asc' },
    ];
    expect(sameViewValue('sorts', view({ sorts }), view({ sorts: [...sorts] }))).toBe(true);
    expect(sameViewValue('sorts', view({ sorts }), view({ sorts: [...sorts].reverse() }))).toBe(false);
  });

  test('changes neither view', () => {
    const a = view({ filterLists: [WORK, HOME] });
    sameViewValue('filterLists', a, view({}));
    expect(a.filterLists).toEqual([WORK, HOME]);
  });
});
