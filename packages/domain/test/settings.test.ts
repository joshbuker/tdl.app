import { describe, expect, test } from 'vitest';
import { MAX_FILTER_IDS } from '../src/filter-group.ts';
import {
  DEFAULT_PRESET_VIEW,
  ACCOUNT_ONLY_SETTINGS,
  DEFAULT_SETTINGS,
  defaultDirection,
  defaultPresetView,
  deviceField,
  deviceInfos,
  isAccountOnly,
  noticeDurationMs,
  openTarget,
  presetField,
  presetView,
  resolveSettings,
  resolveTimeZone,
  shownPages,
  SORT_KEYS,
  validateSetting,
  type BasePreset,
  type PresetId,
  type Settings,
} from '../src/settings.ts';

const LIST_ID = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b';
const listPreset = `list-${LIST_ID}` as BasePreset;
const none: ReadonlyMap<string, unknown> = new Map();
const resolve = (account: [string, unknown][] = [], overrides: [string, unknown][] = []): Settings =>
  resolveSettings(new Map(account), new Map(overrides));
/** What a preset's filters are when all of them are off. */
const NO_FILTERS = { filterLists: [], filterTags: null, filterDeadline: null, filterFits: null, filterMatch: 'all', filterAdvanced: null };
/** Today's own sorts: the most urgent first. */
const TODAY_SORTS = [
  { by: 'highPriority', direction: 'desc' },
  { by: 'effectiveDeadline', direction: 'asc' },
  { by: 'blocksTotal', direction: 'desc' },
];

describe('validateSetting', () => {
  test('accepts valid values and rejects invalid and unknown ones', () => {
    expect(validateSetting('theme', 'dark')).toEqual({ ok: true, value: 'dark' });
    expect(validateSetting('theme', 'blue')).toEqual({ ok: false, errors: [{ field: 'theme', code: 'invalid' }] });
    expect(validateSetting('nope', 1)).toEqual({ ok: false, errors: [{ field: 'nope', code: 'unknown-field' }] });
    expect(validateSetting('presets', {})).toEqual({ ok: false, errors: [{ field: 'presets', code: 'unknown-field' }] });
  });

  test('validates the other simple fields', () => {
    expect(validateSetting('textScale', 1.25).ok).toBe(true);
    expect(validateSetting('textScale', 2).ok).toBe(false);
    expect(validateSetting('timeFormat', '24h').ok).toBe(true);
    expect(validateSetting('timeFormat', 'x').ok).toBe(false);
    expect(validateSetting('background', 'photo').ok).toBe(true);
    expect(validateSetting('background', 'red').ok).toBe(false);
    expect(validateSetting('noticeDuration', 'fast').ok).toBe(true);
    expect(validateSetting('noticeDuration', 'never').ok).toBe(false);
    expect(validateSetting('sounds', false).ok).toBe(true);
    expect(validateSetting('sounds', 'yes').ok).toBe(false);
  });

  test('pagesShown always contains List, has no duplicates and is normalized', () => {
    expect(validateSetting('pagesShown', ['calendar'])).toEqual({ ok: false, errors: [{ field: 'pagesShown', code: 'invalid' }] });
    expect(validateSetting('pagesShown', ['list', 'list']).ok).toBe(false);
    expect(validateSetting('pagesShown', ['graph', 'list'])).toEqual({ ok: true, value: ['list', 'graph'] });
    expect(validateSetting('pagesShown', ['list', 'kanban']).ok).toBe(false);
  });

  test('tabs accept up to four and reject five or a bad page', () => {
    const tab = { kind: 'preset', preset: 'inbox', page: null };
    expect(validateSetting('tabs', [tab, tab, tab, { kind: 'search' }]).ok).toBe(true);
    expect(validateSetting('tabs', [tab, tab, tab, tab, tab]).ok).toBe(false);
    expect(validateSetting('tabs', [{ kind: 'preset', preset: 'inbox', page: 'kanban' }]).ok).toBe(false);
    expect(validateSetting('tabs', [{ kind: 'preset', preset: 'nope', page: null }]).ok).toBe(false);
    expect(validateSetting('tabs', [{ kind: 'preset', preset: listPreset, page: 'tree' }]).ok).toBe(true);
    expect(validateSetting('tabs', [])).toEqual({ ok: true, value: [] });
  });

  test('start needs a preset and a page or null', () => {
    expect(validateSetting('start', { preset: 'upcoming', page: 'calendar' }).ok).toBe(true);
    expect(validateSetting('start', { preset: 'upcoming', page: null }).ok).toBe(true);
    expect(validateSetting('start', { preset: 'upcoming', page: 'x' }).ok).toBe(false);
    expect(validateSetting('start', { preset: 'x', page: null }).ok).toBe(false);
  });

  test('per-preset fields', () => {
    expect(validateSetting(`preset.${listPreset}.page`, 'tree').ok).toBe(true);
    expect(validateSetting('preset.inbox.showCompleted', false)).toEqual({ ok: true, value: false });
    expect(validateSetting('preset.inbox.showBlocked', 'no').ok).toBe(false);
    expect(validateSetting('preset.inbox.page', 'kanban')).toEqual({ ok: false, errors: [{ field: 'preset.inbox.page', code: 'invalid' }] });
    expect(validateSetting('preset.bogus.page', 'list')).toEqual({ ok: false, errors: [{ field: 'preset.bogus.page', code: 'unknown-field' }] });
    expect(validateSetting('preset.inbox.colour', 'red')).toEqual({ ok: false, errors: [{ field: 'preset.inbox.colour', code: 'unknown-field' }] });
  });

  test("a list preset's ID is list- and a list's ID", () => {
    expect(validateSetting('preset.list-foo.page', 'list')).toEqual({ ok: false, errors: [{ field: 'preset.list-foo.page', code: 'unknown-field' }] });
    expect(validateSetting(`preset.list-${LIST_ID.toUpperCase()}.page`, 'list').ok).toBe(false);
    expect(validateSetting('start', { preset: 'list-foo', page: null })).toEqual({ ok: false, errors: [{ field: 'start', code: 'invalid' }] });
    expect(validateSetting('start', { preset: listPreset, page: null }).ok).toBe(true);
    expect(validateSetting('tabs', [{ kind: 'preset', preset: 'list-foo', page: null }]).ok).toBe(false);
    expect(validateSetting('tabs', [{ kind: 'preset', preset: listPreset, page: null }]).ok).toBe(true);
  });
});

describe('presetField', () => {
  test("names a preset's stored field, which validates", () => {
    expect(presetField('inbox', 'page')).toBe('preset.inbox.page');
    expect(presetField(listPreset, 'showBlocked')).toBe(`preset.${listPreset}.showBlocked`);
    expect(validateSetting(presetField('all', 'showCompleted'), false)).toEqual({ ok: true, value: false });
  });
});

describe('resolveSettings', () => {
  test('defaults when nothing is stored', () => {
    expect(resolveSettings(none, none)).toEqual(DEFAULT_SETTINGS);
    expect(resolve().theme).toBe('device');
    expect(DEFAULT_SETTINGS.tabs).toEqual([
      { kind: 'preset', preset: 'today', page: null },
      { kind: 'preset', preset: 'inbox', page: null },
      { kind: 'preset', preset: 'upcoming', page: null },
      { kind: 'search' },
    ]);
  });

  test('the defaults cannot be changed through a resolved value', () => {
    const s = resolve();
    expect(() => s.pagesShown.push('list')).toThrow(TypeError);
    expect(() => s.tabs.pop()).toThrow(TypeError);
    expect(() => { s.start.preset = 'inbox'; }).toThrow(TypeError);
    expect(() => { presetView(s, 'inbox').page = 'tree'; }).toThrow(TypeError);
    expect(resolve()).toEqual(DEFAULT_SETTINGS);
    expect(presetView(resolve(), 'inbox')).toEqual({ page: 'list', showCompleted: false, showBlocked: true, showLater: true, ...NO_FILTERS, sorts: [] });
  });

  test('completed tasks are hidden by default (Complete a task spec)', () => {
    expect(DEFAULT_PRESET_VIEW.showCompleted).toBe(false);
    expect(presetView(resolve([['preset.inbox.showCompleted', true]]), 'inbox').showCompleted).toBe(true);
  });

  test('an override wins over the account value', () => {
    expect(resolve([['theme', 'light']], [['theme', 'dark']]).theme).toBe('dark');
    expect(resolve([['theme', 'light']]).theme).toBe('light');
  });

  test('an invalid value falls back for that field only', () => {
    const s = resolve([['theme', 'neon'], ['sounds', false]]);
    expect(s.theme).toBe('device');
    expect(s.sounds).toBe(false);
    expect(resolve([['theme', 'light']], [['theme', 'neon']]).theme).toBe('light');
  });

  test('per-preset fields merge over the default view', () => {
    const s = resolve([['preset.inbox.page', 'tree']]);
    expect(presetView(s, 'inbox')).toEqual({ page: 'tree', showCompleted: false, showBlocked: true, showLater: true, ...NO_FILTERS, sorts: [] });
    expect(presetView(s, 'today')).toEqual({ page: 'list', showCompleted: false, showBlocked: false, showLater: true, ...NO_FILTERS, sorts: TODAY_SORTS });
  });

  test('one field per preset view: fields from different sources combine', () => {
    const s = resolve([['preset.inbox.page', 'tree']], [['preset.inbox.showCompleted', false], ['preset.bogus.page', 'tree']]);
    expect(presetView(s, 'inbox')).toEqual({ page: 'tree', showCompleted: false, showBlocked: true, showLater: true, ...NO_FILTERS, sorts: [] });
    expect(Object.keys(s.presets)).toEqual(['inbox']);
  });
});

describe('shownPages and openTarget', () => {
  test('shownPages is in PAGES order', () => {
    expect(shownPages(resolve([['pagesShown', ['graph', 'list', 'calendar']]]))).toEqual(['list', 'calendar', 'graph']);
  });

  test('uses the remembered page, unless a fixed page is given', () => {
    const s = resolve([['preset.inbox.page', 'tree']]);
    expect(openTarget({ preset: 'inbox', page: null }, s, () => true)).toEqual({ preset: 'inbox', page: 'tree' });
    expect(openTarget({ preset: 'inbox', page: 'calendar' }, s, () => true)).toEqual({ preset: 'inbox', page: 'calendar' });
  });

  test('a page that is not shown gives List', () => {
    const s = resolve([['pagesShown', ['list', 'graph']], ['preset.inbox.page', 'tree']]);
    expect(openTarget({ preset: 'inbox', page: null }, s, () => true).page).toBe('list');
    expect(openTarget({ preset: 'inbox', page: 'calendar' }, s, () => true).page).toBe('list');
  });

  test('an unavailable preset falls back to Inbox', () => {
    const s = resolve([['preset.inbox.page', 'tree']]);
    const gone = (p: PresetId): boolean => p !== listPreset;
    expect(openTarget({ preset: listPreset, page: null }, s, gone)).toEqual({ preset: 'inbox', page: 'tree' });
    expect(openTarget({ preset: 'today', page: null }, s, (p) => p !== 'today')).toEqual({ preset: 'inbox', page: 'tree' });
  });
});

describe('noticeDurationMs', () => {
  test('slow, medium and fast last 4.5, 3 and 1.5 seconds', () => {
    expect(noticeDurationMs('slow')).toBe(4500);
    expect(noticeDurationMs('medium')).toBe(3000);
    expect(noticeDurationMs('fast')).toBe(1500);
  });
});

describe('tag order', () => {
  const A = '0197b1a2-0000-7000-8000-00000000000a';
  const B = '0197b1a2-0000-7000-8000-00000000000b';

  test('is empty by default, and holds distinct IDs', () => {
    expect(DEFAULT_SETTINGS.tagOrder).toEqual([]);
    expect(validateSetting('tagOrder', [B, A])).toEqual({ ok: true, value: [B, A] });
    expect(validateSetting('tagOrder', [A, A]).ok).toBe(false);
    expect(validateSetting('tagOrder', ['Home']).ok).toBe(false);
  });

  test('is resolved like the list order', () => {
    expect(resolveSettings(new Map([['tagOrder', [B, A]]]), new Map()).tagOrder).toEqual([B, A]);
    expect(resolveSettings(new Map([['tagOrder', 'x']]), new Map()).tagOrder).toEqual([]);
  });
});

describe('list order and keep-create-open settings', () => {
  const A = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b';
  const B = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2c';

  test('default to no order and keeping the create dialog open', () => {
    expect(DEFAULT_SETTINGS.listOrder).toEqual([]);
    expect(DEFAULT_SETTINGS.keepCreateOpen).toBe(true);
  });

  test('listOrder holds distinct IDs', () => {
    expect(validateSetting('listOrder', [B, A])).toEqual({ ok: true, value: [B, A] });
    expect(validateSetting('listOrder', [A, A]).ok).toBe(false);
    expect(validateSetting('listOrder', ['Home']).ok).toBe(false);
    expect(validateSetting('listOrder', 'x').ok).toBe(false);
  });

  test('bad stored values fall back to the defaults', () => {
    const settings = resolve([
      ['listOrder', [A, A]],
      ['keepCreateOpen', 'no'],
    ]);
    expect(settings.listOrder).toEqual([]);
    expect(settings.keepCreateOpen).toBe(true);
    expect(resolve([['listOrder', [B, A]], ['keepCreateOpen', false]])).toMatchObject({ listOrder: [B, A], keepCreateOpen: false });
  });

  test('details in titles are recognized unless turned off, and each device can differ', () => {
    expect(DEFAULT_SETTINGS.recognizeInTitles).toBe(true);
    expect(resolve([['recognizeInTitles', false]]).recognizeInTitles).toBe(false);
    expect(resolve([['recognizeInTitles', 'no']]).recognizeInTitles).toBe(true);
    expect(resolve([['recognizeInTitles', true]], [['recognizeInTitles', false]]).recognizeInTitles).toBe(false);
  });

  test('repeated tasks expand in one place unless set otherwise, and each device can differ', () => {
    expect(DEFAULT_SETTINGS.expandEverywhere).toBe(false);
    expect(resolve([['expandEverywhere', true]]).expandEverywhere).toBe(true);
    expect(resolve([['expandEverywhere', 'yes']]).expandEverywhere).toBe(false);
    expect(validateSetting('expandEverywhere', 1).ok).toBe(false);
    expect(resolve([['expandEverywhere', false]], [['expandEverywhere', true]]).expandEverywhere).toBe(true);
  });

  test('timeZone is an account-only setting: a device override is ignored', () => {
    expect(ACCOUNT_ONLY_SETTINGS).toEqual(['timeZone']);
    expect(resolve().timeZone).toBe('UTC');
    expect(resolve([['timeZone', 'Asia/Tokyo']]).timeZone).toBe('Asia/Tokyo');
    expect(resolve([['timeZone', 'Asia/Tokyo']], [['timeZone', 'Europe/Paris']]).timeZone).toBe('Asia/Tokyo');
    expect(resolve([], [['timeZone', 'Europe/Paris']]).timeZone).toBe('UTC');
  });

  test('presets resolve from the preset-specific defaults', () => {
    expect(defaultPresetView('today')).toEqual({ page: 'list', showCompleted: false, showBlocked: false, showLater: true, ...NO_FILTERS, sorts: TODAY_SORTS });
    expect(defaultPresetView('inbox')).toEqual({ page: 'list', showCompleted: false, showBlocked: true, showLater: true, ...NO_FILTERS, sorts: [] });
    expect(presetView(resolve(), 'today').showBlocked).toBe(false);
    expect(presetView(resolve(), 'inbox').showBlocked).toBe(true);
    expect(resolve([['preset.today.page', 'tree']]).presets.today).toEqual({ page: 'tree', showCompleted: false, showBlocked: false, showLater: true, ...NO_FILTERS, sorts: TODAY_SORTS });
    expect(resolve([['preset.today.showBlocked', true]]).presets.today?.showBlocked).toBe(true);
    expect(DEFAULT_PRESET_VIEW.showLater).toBe(true);
  });
});

describe('time zone and week start settings', () => {
  test('timeZone accepts a known zone, canonicalised, and refuses others', () => {
    expect(validateSetting('timeZone', 'Europe/Paris')).toEqual({ ok: true, value: 'Europe/Paris' });
    expect(validateSetting('timeZone', 'europe/paris')).toEqual({ ok: true, value: 'Europe/Paris' });
    expect(validateSetting('timeZone', 'Mars/Olympus')).toEqual({ ok: false, errors: [{ field: 'timeZone', code: 'invalid' }] });
    expect(validateSetting('timeZone', '+09:00').ok).toBe(false);
    expect(validateSetting('timeZone', 5).ok).toBe(false);
  });

  test('weekStart accepts region and the ISO weekdays 1 to 7', () => {
    expect(validateSetting('weekStart', 'region').ok).toBe(true);
    for (const day of [1, 2, 3, 4, 5, 6, 7]) expect(validateSetting('weekStart', day)).toEqual({ ok: true, value: day });
    expect(validateSetting('weekStart', 0).ok).toBe(false);
    expect(validateSetting('weekStart', 8).ok).toBe(false);
    expect(validateSetting('weekStart', 'monday').ok).toBe(false);
    expect(resolve().weekStart).toBe('region');
    expect(resolve([['weekStart', 7]]).weekStart).toBe(7);
  });

  test('showLater is a boolean preset field', () => {
    expect(validateSetting('preset.inbox.showLater', false)).toEqual({ ok: true, value: false });
    expect(validateSetting('preset.inbox.showLater', 'no').ok).toBe(false);
    expect(presetField('inbox', 'showLater')).toBe('preset.inbox.showLater');
  });
});

describe('device fields', () => {
  const DEVICE = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b';
  const OTHER = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2c';
  const field = deviceField(DEVICE);
  const invalid = { ok: false, errors: [{ field, code: 'invalid' }] };

  test('a device field is named after the device, and holds what it is', () => {
    expect(field).toBe(`device.${DEVICE}`);
    for (const info of [{ kind: 'android' }, { kind: 'desktop', os: 'Linux' }, { kind: 'browser', browser: 'Firefox', os: 'Linux' }]) {
      expect(validateSetting(field, info)).toEqual({ ok: true, value: info });
    }
  });

  test('other shapes are refused', () => {
    const shapes = [
      null,
      'Firefox on Linux',
      [],
      {},
      { kind: 'watch' },
      { kind: 'desktop' },
      { kind: 'desktop', os: 5 },
      { kind: 'desktop', os: '' },
      { kind: 'browser', browser: 'Firefox' },
      { kind: 'browser', os: 'Linux' },
      { kind: 'android', os: 'Android' },
      { kind: 'browser', browser: 'Firefox', os: 'Linux', host: 'alice-laptop' },
    ];
    for (const shape of shapes) expect(validateSetting(field, shape)).toEqual(invalid);
  });

  test('strings may be 60 characters long, and no longer', () => {
    expect(validateSetting(field, { kind: 'desktop', os: 'x'.repeat(60) }).ok).toBe(true);
    expect(validateSetting(field, { kind: 'desktop', os: 'x'.repeat(61) })).toEqual(invalid);
    expect(validateSetting(field, { kind: 'browser', browser: 'x'.repeat(61), os: 'Linux' })).toEqual(invalid);
  });

  test('a name that is not a device ID is an unknown field', () => {
    for (const name of ['device.', 'device.laptop', `device.${DEVICE}.os`, `device.${DEVICE.toUpperCase()}`, 'device']) {
      expect(validateSetting(name, { kind: 'android' })).toEqual({ ok: false, errors: [{ field: name, code: 'unknown-field' }] });
    }
  });

  test('deviceInfos gives each device by ID, leaving out malformed ones and other settings', () => {
    const account = new Map<string, unknown>([
      ['theme', 'dark'],
      [field, { os: 'Linux', browser: 'Firefox', kind: 'browser' }],
      [deviceField(OTHER), { kind: 'watch' }],
      ['device.laptop', { kind: 'android' }],
    ]);
    expect(deviceInfos(account)).toEqual(new Map([[DEVICE, { kind: 'browser', browser: 'Firefox', os: 'Linux' }]]));
  });

  test('they are account-only, and not part of the resolved settings', () => {
    expect(isAccountOnly(field)).toBe(true);
    expect(isAccountOnly('timeZone')).toBe(true);
    expect(isAccountOnly('theme')).toBe(false);
    expect(isAccountOnly('device.laptop')).toBe(false);
    expect(resolve([[field, { kind: 'android' }]], [[field, { kind: 'desktop', os: 'Linux' }]])).toEqual(DEFAULT_SETTINGS);
  });
});

describe('showChanges', () => {
  test('is a boolean, off by default, that a device can override', () => {
    expect(resolve().showChanges).toBe(false);
    expect(resolve([['showChanges', true]]).showChanges).toBe(true);
    expect(resolve([['showChanges', true]], [['showChanges', false]]).showChanges).toBe(false);
    expect(validateSetting('showChanges', 'yes').ok).toBe(false);
  });
});

describe('resolveTimeZone', () => {
  test("a well-formed zone this device doesn't know falls back to the device's, flagged", () => {
    expect(resolveTimeZone('Mars/Olympus_Mons', 'Europe/Paris')).toEqual({ zone: 'Europe/Paris', unknown: true });
  });

  test('a known zone is used as it is', () => {
    expect(resolveTimeZone('Asia/Tokyo', 'Europe/Paris')).toEqual({ zone: 'Asia/Tokyo', unknown: false });
  });

  test('no account value is UTC, not unknown', () => {
    expect(resolveTimeZone(undefined, 'Europe/Paris')).toEqual({ zone: 'UTC', unknown: false });
  });

  test('a value that is not a zone name at all is ignored, not unknown', () => {
    expect(resolveTimeZone('not a zone', 'Europe/Paris')).toEqual({ zone: 'UTC', unknown: false });
    expect(resolveTimeZone(42, 'Europe/Paris')).toEqual({ zone: 'UTC', unknown: false });
  });
});

describe('quick filter settings', () => {
  const OTHER_ID = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2c';
  const ids = (count: number): string[] => Array.from({ length: count }, (_, i) => `0190a1b2-c3d4-7e5f-8a6b-${String(i).padStart(12, '0')}`);
  const roundTrips = [
    ['filterLists', []],
    ['filterLists', [OTHER_ID, LIST_ID]],
    ['filterTags', null],
    ['filterTags', { mode: 'any', tagIds: [LIST_ID] }],
    ['filterTags', { mode: 'all', tagIds: [OTHER_ID, LIST_ID] }],
    ['filterTags', { mode: 'none', tagIds: [LIST_ID] }],
    ['filterTags', { mode: 'untagged' }],
    ['filterDeadline', null],
    ['filterDeadline', 'overdue'],
    ['filterDeadline', 'today'],
    ['filterDeadline', 'week'],
    ['filterDeadline', 'any'],
    ['filterDeadline', 'none'],
    ['filterFits', null],
    ['filterFits', 'PT15M'],
    ['filterFits', 'PT2H'],
    ['filterFits', 'P1D'],
    ['filterMatch', 'all'],
    ['filterMatch', 'any'],
  ] as const;

  test.each(roundTrips)('%s holds %j', (property, value) => {
    const field = presetField('all', property);
    expect(validateSetting(field, value)).toEqual({ ok: true, value });
    expect(presetView(resolve([[field, value]]), 'all')[property]).toEqual(value);
  });

  test('hold up to 100 IDs, and no more', () => {
    expect(MAX_FILTER_IDS).toBe(100);
    expect(validateSetting('preset.all.filterLists', ids(100)).ok).toBe(true);
    expect(validateSetting('preset.all.filterLists', ids(101)).ok).toBe(false);
    expect(validateSetting('preset.all.filterTags', { mode: 'any', tagIds: ids(100) }).ok).toBe(true);
    expect(validateSetting('preset.all.filterTags', { mode: 'any', tagIds: ids(101) }).ok).toBe(false);
  });

  test('are all off by default', () => {
    for (const preset of ['all', 'today'] as const) expect(defaultPresetView(preset)).toMatchObject(NO_FILTERS);
  });

  test.each([
    ['filterLists', null],
    ['filterLists', LIST_ID],
    ['filterLists', [LIST_ID, LIST_ID]],
    ['filterLists', ['Home']],
    ['filterTags', 'untagged'],
    ['filterTags', [LIST_ID]],
    ['filterTags', { mode: 'any' }],
    ['filterTags', { mode: 'any', tagIds: [] }],
    ['filterTags', { mode: 'all', tagIds: [LIST_ID, LIST_ID] }],
    ['filterTags', { mode: 'none', tagIds: ['Home'] }],
    ['filterTags', { mode: 'some', tagIds: [LIST_ID] }],
    ['filterTags', { tagIds: [LIST_ID] }],
    ['filterTags', { mode: 'any', tagIds: [LIST_ID], title: 'Errands' }],
    ['filterTags', { mode: 'untagged', tagIds: [LIST_ID] }],
    ['filterDeadline', 'soon'],
    ['filterFits', '45m'],
    ['filterFits', 'PT0M'],
    ['filterFits', 15],
    ['filterMatch', null],
    ['filterMatch', 'none'],
  ] as const)('%s refuses %j', (property, value) => {
    const field = presetField('all', property);
    expect(validateSetting(field, value)).toEqual({ ok: false, errors: [{ field, code: 'invalid' }] });
    expect(presetView(resolve([[field, value]]), 'all')).toEqual(defaultPresetView('all'));
  });

  test("a device's value and the account's are both used, each for its own filter", () => {
    const view = presetView(resolve([['preset.all.filterDeadline', 'week']], [['preset.all.filterLists', [LIST_ID]]]), 'all');
    expect(view).toEqual({ ...defaultPresetView('all'), filterLists: [LIST_ID], filterDeadline: 'week' });
  });

  test('the defaults cannot be changed by a caller', () => {
    expect(() => DEFAULT_PRESET_VIEW.filterLists.push(LIST_ID)).toThrow(TypeError);
    expect(() => defaultPresetView('today').filterLists.push(LIST_ID)).toThrow(TypeError);
    expect(() => { DEFAULT_PRESET_VIEW.filterMatch = 'any'; }).toThrow(TypeError);
  });
});

describe('sort settings', () => {
  test.each([
    [[]],
    [[{ by: 'dependency', direction: 'asc' }]],
    [[{ by: 'title', direction: 'desc' }, { by: 'deadline', direction: 'asc' }]],
    [SORT_KEYS.map((by) => ({ by, direction: 'asc' }))],
  ])('hold %j', (value) => {
    expect(validateSetting('preset.all.sorts', value)).toEqual({ ok: true, value });
    expect(presetView(resolve([['preset.all.sorts', value]]), 'all').sorts).toEqual(value);
  });

  test('are stored the same however their properties were ordered', () => {
    const valid = validateSetting('preset.all.sorts', [{ direction: 'asc', by: 'title' }]);
    expect(JSON.stringify(valid)).toBe('{"ok":true,"value":[{"by":"title","direction":"asc"}]}');
  });

  test.each([
    ['a key twice', [{ by: 'title', direction: 'asc' }, { by: 'title', direction: 'desc' }]],
    ['an unknown key', [{ by: 'priority', direction: 'asc' }]],
    ['an unknown direction', [{ by: 'title', direction: 'down' }]],
    ['no direction', [{ by: 'title' }]],
    ['dependency order turned round', [{ by: 'dependency', direction: 'desc' }]],
    ['an extra property', [{ by: 'title', direction: 'asc', locale: 'en' }]],
    ['a key alone', ['title']],
    ['one sort without a list', { by: 'title', direction: 'asc' }],
    ['null', null],
  ])('refuse %s', (_, value) => {
    expect(validateSetting('preset.today.sorts', value)).toEqual({ ok: false, errors: [{ field: 'preset.today.sorts', code: 'invalid' }] });
    expect(presetView(resolve([['preset.today.sorts', value]]), 'today').sorts).toEqual(TODAY_SORTS);
  });

  test('Today can have none, unlike its default', () => {
    expect(presetView(resolve([['preset.today.sorts', []]]), 'today').sorts).toEqual([]);
  });

  test('only Today starts with any, and its defaults cannot be changed by a caller', () => {
    expect(defaultPresetView('today').sorts).toEqual(TODAY_SORTS);
    for (const preset of ['all', 'inbox', 'upcoming', 'shared', listPreset] as const) expect(defaultPresetView(preset).sorts).toEqual([]);
    expect(() => defaultPresetView('today').sorts.pop()).toThrow(TypeError);
    expect(() => defaultPresetView('all').sorts.push({ by: 'title', direction: 'asc' })).toThrow(TypeError);
  });

  test('start with the most, the flagged and the newest completed first, and the rest ascending', () => {
    expect(SORT_KEYS.filter((by) => defaultDirection(by) === 'desc')).toEqual(['highPriority', 'blocksDirectly', 'blocksTotal', 'completedAt']);
  });
});
