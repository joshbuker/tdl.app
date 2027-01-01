import type { AppController, AppState } from '@tdl/app-core';
import {
  DEFAULT_LIST_ICON,
  DEFAULT_PRESET_VIEW,
  DEFAULT_SETTINGS,
  DEFAULT_TAG_ICON,
  defaultPresetView,
  listColor,
  PAGES,
  type BasePreset,
  type PresetId,
  type PresetView,
  type Settings,
  type Tab,
} from '@tdl/domain';
import { describe, expect, test } from 'vitest';
import enUS from '../i18n/en-US.json';
import { listIcon, tagIcon } from './list-icons.ts';
import {
  browseEntries,
  homePath,
  isOpenEntry,
  entryAfterDeleting,
  entryId,
  movedListOrder,
  PAGE_ICONS,
  openTab,
  savedNames,
  navigationLists,
  navigationTags,
  parsePresetRoute,
  presetOfRoute,
  presetPageOfRoute,
  presetLabel,
  pageChange,
  presetContent,
  presetPath,
  presetNames,
  rememberedPath,
  sidebarSections,
  startPath,
  tabEntries,
  tabPath,
  type SidebarEntry,
} from './navigation.ts';

const INBOX = '0190a1b2-c3d4-7e5f-8a6b-000000000000';
const HOUSE = '0190a1b2-c3d4-7e5f-8a6b-000000000001';
const WORK = '0190a1b2-c3d4-7e5f-8a6b-000000000002';
const GONE = '0190a1b2-c3d4-7e5f-8a6b-000000000003';
const PHONE = '0190a1b2-c3d4-7e5f-8a6b-000000000004';
const ERRANDS = '0190a1b2-c3d4-7e5f-8a6b-000000000005';

const house = { id: HOUSE, title: 'House', icon: 'house-icon', color: '#26a69a', count: 2 };
const work = { id: WORK, title: 'Work', icon: 'work-icon', color: '#5c6bc0', count: 0 };
const lists = new Map([
  [house.id, house],
  [work.id, work],
]);
const phone = { id: PHONE, title: 'Phone', icon: 'phone-icon', color: '#ab47bc', count: 1 };
const errands = { id: ERRANDS, title: 'Errands', icon: 'cart-icon', color: '#ffa726', count: 0 };
const tags = new Map([
  [phone.id, phone],
  [errands.id, errands],
]);
// As on the device: icons by name, or none chosen.
const names = {
  lists: new Map([
    [HOUSE, { title: 'House', icon: 'home' }],
    [WORK, { title: 'Work', icon: '' }],
  ]),
  tags: new Map([
    [PHONE, { title: 'Phone', icon: 'bell' }],
    [ERRANDS, { title: 'Errands', icon: '' }],
  ]),
  saved: new Map(),
};

/** Every list and tag on the device: the default list too, which the lists shown leave out. */
const records = {
  lists: new Map<string, unknown>([[INBOX, {}], ...names.lists]),
  tags: names.tags,
};

function settingsWith(changes: Partial<Settings>): Settings {
  return { ...DEFAULT_SETTINGS, ...changes };
}

const CALLS = '0190a1b2-c3d4-7e5f-8a6b-000000000006';
const saved: PresetId = `saved-${CALLS}`;
/** Settings with a saved preset, "Quick calls", made from `base`. */
const savedFrom = (
  base: BasePreset,
  view: Partial<PresetView> = {},
  changes: Partial<Settings> = {},
): Settings => ({
  ...DEFAULT_SETTINGS,
  saved: new Map([
    [
      CALLS,
      { id: CALLS, title: 'Quick calls', base, view: { ...defaultPresetView(base), ...view } },
    ],
  ]),
  ...changes,
});

const keys = (entries: SidebarEntry[]): string[] => entries.map((e) => e.key);

describe('presetPath', () => {
  test('names the preset and the page', () => {
    expect(presetPath(`list-${HOUSE}`, 'tree')).toBe(`/presets/list-${HOUSE}/tree`);
  });
});

describe('parsePresetRoute', () => {
  test('a built-in preset or a list, on a page', () => {
    expect(parsePresetRoute('inbox', 'list')).toEqual({ preset: 'inbox', page: 'list' });
    expect(parsePresetRoute(`list-${HOUSE}`, 'graph')).toEqual({
      preset: `list-${HOUSE}`,
      page: 'graph',
    });
  });

  test('anything else names nothing', () => {
    expect(parsePresetRoute('someday', 'list')).toBeNull();
    expect(parsePresetRoute('list-', 'list')).toBeNull();
    expect(parsePresetRoute('list-house', 'list')).toBeNull();
    expect(parsePresetRoute('inbox', 'board')).toBeNull();
  });
});

describe('presetPageOfRoute', () => {
  test("the preset and page an address's parameters name, or none", () => {
    expect(presetPageOfRoute({ presetId: 'inbox', page: 'tree' })).toEqual({
      preset: 'inbox',
      page: 'tree',
    });
    expect(presetPageOfRoute({})).toBeNull();
    expect(presetPageOfRoute({ presetId: 'inbox' })).toBeNull();
    expect(presetPageOfRoute({ presetId: 'inbox', page: 'board' })).toBeNull();
    expect(presetPageOfRoute({ presetId: 'list-house', page: 'list' })).toBeNull();
    expect(presetPageOfRoute({ presetId: ['inbox'], page: 'list' })).toBeNull();
    expect(presetPageOfRoute({ presetId: 'inbox', page: ['list'] })).toBeNull();
  });
});

describe('presetOfRoute', () => {
  test("the preset whose page is showing, or none on any other page or a preset's bad address", () => {
    expect(presetOfRoute({ presetId: 'inbox', page: 'list' })).toBe('inbox');
    expect(presetOfRoute({ presetId: `list-${HOUSE}`, page: 'tree' })).toBe(`list-${HOUSE}`);
    expect(presetOfRoute({})).toBeNull();
    expect(presetOfRoute({ presetId: 'list-house', page: 'list' })).toBeNull();
    expect(presetOfRoute({ presetId: ['inbox'], page: 'list' })).toBeNull();
  });
});

describe('presetContent', () => {
  test.each(['list', 'tree'] as const)('every preset shows its tasks on %s', (page) => {
    for (const preset of [
      'inbox',
      'today',
      'upcoming',
      'shared',
      'all',
      `list-${HOUSE}`,
    ] as const) {
      expect(presetContent(preset, page)).toEqual({ kind: 'preset', preset, page });
    }
  });

  test('other pages are placeholders, for every preset', () => {
    expect(presetContent('inbox', 'graph')).toEqual({
      kind: 'placeholder',
      placeholder: { labelKey: 'pages.graph', plan: '13' },
    });
    expect(presetContent('upcoming', 'calendar')).toEqual({
      kind: 'placeholder',
      placeholder: { labelKey: 'pages.calendar', plan: '14' },
    });
  });

  test('an unknown preset or page is not found', () => {
    expect(presetContent('someday', 'list')).toEqual({ kind: 'not-found' });
  });
});

describe('pageChange', () => {
  test("switching to another page writes the preset's page", () => {
    expect(pageChange(settingsWith({}), 'inbox', 'calendar')).toEqual({
      field: 'preset.inbox.page',
      value: 'calendar',
    });
  });

  test('switching to the page the preset remembers writes nothing', () => {
    expect(pageChange(settingsWith({}), 'inbox', 'list')).toBeNull();
    const settings = settingsWith({
      presets: {
        'list-house': {
          ...defaultPresetView('list-house'),
          page: 'tree',
          showCompleted: true,
          showBlocked: true,
          showLater: true,
        },
      },
    });
    expect(pageChange(settings, 'list-house', 'tree')).toBeNull();
  });
});

describe('rememberedPath', () => {
  test("opens a preset on the page it remembers, if it's shown", () => {
    const settings = settingsWith({
      presets: {
        inbox: {
          ...defaultPresetView('inbox'),
          page: 'graph',
          showCompleted: true,
          showBlocked: true,
          showLater: true,
        },
      },
    });
    expect(rememberedPath('inbox', settings)).toBe('/presets/inbox/graph');
    expect(rememberedPath('inbox', { ...settings, pagesShown: ['list'] })).toBe(
      '/presets/inbox/list',
    );
  });
});

describe('startPath', () => {
  test('by default opens Today', () => {
    expect(startPath(DEFAULT_SETTINGS, names)).toBe('/presets/today/list');
  });

  test('opens a list that is on the device', () => {
    const settings = settingsWith({ start: { preset: `list-${HOUSE}`, page: null } });
    expect(startPath(settings, names)).toBe(`/presets/list-${HOUSE}/list`);
  });

  test('a list that is gone opens Inbox', () => {
    const settings = settingsWith({ start: { preset: `list-${GONE}`, page: null } });
    expect(startPath(settings, names)).toBe('/presets/inbox/list');
  });

  test('opens a tag that is on the device; a deleted tag opens Inbox', () => {
    const start = (id: string) => settingsWith({ start: { preset: `tag-${id}`, page: null } });
    expect(startPath(start(PHONE), names)).toBe(`/presets/tag-${PHONE}/list`);
    expect(startPath(start(GONE), names)).toBe('/presets/inbox/list');
  });

  test("a list isn't found among the tags, nor a tag among the lists", () => {
    const start = (preset: PresetId) => settingsWith({ start: { preset, page: null } });
    expect(startPath(start(`tag-${HOUSE}`), names)).toBe('/presets/inbox/list');
    expect(startPath(start(`list-${PHONE}`), names)).toBe('/presets/inbox/list');
  });

  test('a fixed page is used', () => {
    const settings = settingsWith({ start: { preset: 'all', page: 'tree' } });
    expect(startPath(settings, names)).toBe('/presets/all/tree');
  });
});

describe('tabPath', () => {
  test('the default Today tab opens its List page', () => {
    expect(tabPath(DEFAULT_SETTINGS.tabs[0] as Tab, DEFAULT_SETTINGS, names)).toBe(
      '/presets/today/list',
    );
  });

  test('Upcoming fixed on Calendar opens there', () => {
    const tab: Tab = { kind: 'preset', preset: 'upcoming', page: 'calendar' };
    expect(tabPath(tab, DEFAULT_SETTINGS, names)).toBe('/presets/upcoming/calendar');
  });

  test('a tab on a gone list opens Inbox', () => {
    const tab: Tab = { kind: 'preset', preset: `list-${GONE}`, page: null };
    expect(tabPath(tab, DEFAULT_SETTINGS, names)).toBe('/presets/inbox/list');
  });

  test('a tab on a tag opens it, and one on a deleted tag opens Inbox', () => {
    const tab = (id: string): Tab => ({ kind: 'preset', preset: `tag-${id}`, page: null });
    expect(tabPath(tab(PHONE), DEFAULT_SETTINGS, names)).toBe(`/presets/tag-${PHONE}/list`);
    expect(tabPath(tab(GONE), DEFAULT_SETTINGS, names)).toBe('/presets/inbox/list');
  });

  test('the Search tab opens search over the page', () => {
    expect(tabPath({ kind: 'search' }, DEFAULT_SETTINGS, names)).toBe('?search=');
  });
});

describe('homePath', () => {
  test('reads the lists and tags from the controller when called', () => {
    let state: AppState = { kind: 'starting' };
    let settings = settingsWith({ start: { preset: `list-${HOUSE}`, page: null } });
    const controller = {
      settings: () => settings,
      state: () => state,
    } as unknown as Pick<AppController, 'settings' | 'state'>;
    expect(homePath(controller)).toBe('/presets/inbox/list');

    state = {
      kind: 'ready',
      replica: { state: () => ({ lists, tags }) },
    } as unknown as AppState;
    expect(homePath(controller)).toBe(`/presets/list-${HOUSE}/list`);

    settings = settingsWith({ start: { preset: `tag-${PHONE}`, page: null } });
    expect(homePath(controller)).toBe(`/presets/tag-${PHONE}/list`);

    settings = savedFrom('all', {}, { start: { preset: saved, page: null } });
    expect(homePath(controller)).toBe(`/presets/${saved}/list`);
  });
});

describe('presetLabel', () => {
  test('a built-in preset has a translation key', () => {
    expect(presetLabel('shared', names)).toEqual({ labelKey: 'presets.shared', label: null });
  });

  test("a list preset has the list's title, or nothing until it is on the device", () => {
    expect(presetLabel(`list-${HOUSE}`, names)).toEqual({ labelKey: null, label: 'House' });
    expect(presetLabel(`list-${GONE}`, names)).toEqual({ labelKey: null, label: null });
  });
});

describe('presetLabel of a tag', () => {
  test("a tag preset has the tag's title, or nothing while it isn't on the device", () => {
    expect(presetLabel(`tag-${PHONE}`, names)).toEqual({ labelKey: null, label: 'Phone' });
    expect(presetLabel(`tag-${GONE}`, names)).toEqual({ labelKey: null, label: null });
  });
});

describe('navigationTags', () => {
  const one = { id: PHONE, title: 'Phone', color: '#ab47bc', icon: 'bell' };
  const two = { id: ERRANDS, title: 'Errands', color: '', icon: '' };
  const all = new Map([
    [one.id, one],
    [two.id, two],
  ]);

  test("in the user's order, the rest by title", () => {
    const ids = (order: string[]) => navigationTags(all, order, new Map()).map((t) => t.id);
    expect(ids([PHONE, ERRANDS])).toEqual([PHONE, ERRANDS]);
    expect(ids([PHONE])).toEqual([PHONE, ERRANDS]);
    expect(ids([])).toEqual([ERRANDS, PHONE]);
  });

  test('each with its icon, or the tag icon, its colour and its count of next-up tasks', () => {
    expect(navigationTags(all, [], new Map([[PHONE, 3]]))).toEqual([
      {
        id: ERRANDS,
        title: 'Errands',
        icon: tagIcon(DEFAULT_TAG_ICON),
        color: listColor(two),
        count: 0,
      },
      { id: PHONE, title: 'Phone', icon: tagIcon('bell'), color: '#ab47bc', count: 3 },
    ]);
  });

  test('two tags with the same title both show', () => {
    const same = new Map([
      [one.id, one],
      [two.id, { ...two, title: 'phone' }],
    ]);
    expect(navigationTags(same, [], new Map()).map((t) => t.id)).toHaveLength(2);
  });
});

describe('navigationLists', () => {
  const inbox = { id: 'inbox-id', title: 'Inbox', color: '', icon: '' };
  const home = { id: HOUSE, title: 'House', color: '#26a69a', icon: 'home' };
  const office = { id: WORK, title: 'Work', color: '', icon: '' };
  const all = new Map([
    [office.id, office],
    [inbox.id, inbox],
    [home.id, home],
  ]);

  test("in the user's order, without the default list, which is Inbox's", () => {
    expect(navigationLists(all, 'inbox-id', [WORK, HOUSE]).map((l) => l.id)).toEqual([WORK, HOUSE]);
  });

  test('lists not in the order follow, by title', () => {
    expect(navigationLists(all, 'inbox-id', []).map((l) => l.title)).toEqual(['House', 'Work']);
  });

  test("each with its icon's drawing and its colour", () => {
    expect(navigationLists(all, 'inbox-id', [])).toEqual([
      { id: HOUSE, title: 'House', icon: listIcon('home'), color: '#26a69a', count: 0 },
      {
        id: WORK,
        title: 'Work',
        icon: listIcon(DEFAULT_LIST_ICON),
        color: listColor(office),
        count: 0,
      },
    ]);
  });

  test('each with its count of next-up tasks', () => {
    const counts = new Map([[HOUSE, 3]]);
    expect(navigationLists(all, 'inbox-id', [], counts).map((l) => [l.title, l.count])).toEqual([
      ['House', 3],
      ['Work', 0],
    ]);
  });

  test('without the lists the user is leaving', () => {
    expect(
      navigationLists(all, 'inbox-id', [], new Map(), new Set([HOUSE])).map((l) => l.id),
    ).toEqual([WORK]);
  });
});

describe('entryAfterDeleting', () => {
  test('the next one, or the one before the last, or none when it was the only one', () => {
    expect(entryAfterDeleting(['a', 'b', 'c'], 'b')).toBe('c');
    expect(entryAfterDeleting(['a', 'b', 'c'], 'c')).toBe('b');
    expect(entryAfterDeleting(['a'], 'a')).toBeNull();
  });

  test('none for one that is not shown', () => {
    expect(entryAfterDeleting(['a', 'b'], 'x')).toBeNull();
  });
});

describe('movedListOrder', () => {
  const shown = [
    { id: 'a', title: 'A', icon: '', color: '', count: 0 },
    { id: 'b', title: 'B', icon: '', color: '', count: 0 },
    { id: 'c', title: 'C', icon: '', color: '', count: 0 },
  ];

  test('Move up and Move down swap a list with its neighbour', () => {
    expect(movedListOrder([], shown, 'c', -1)).toEqual(['a', 'c', 'b']);
    expect(movedListOrder(['a', 'b', 'c'], shown, 'a', 1)).toEqual(['b', 'a', 'c']);
  });

  test('the first list cannot move up, nor the last down', () => {
    expect(movedListOrder([], shown, 'a', -1)).toBeNull();
    expect(movedListOrder([], shown, 'c', 1)).toBeNull();
  });
});

describe('sidebarSections', () => {
  const sections = sidebarSections(DEFAULT_SETTINGS, [work, house], [], records);

  test('lists the built-in presets in order, none a placeholder', () => {
    expect(keys(sections.presets)).toEqual(['inbox', 'today', 'upcoming', 'shared', 'all']);
    expect(sections.presets.filter((e) => e.placeholder)).toEqual([]);
    expect(sections.presets[0]).toEqual({
      key: 'inbox',
      labelKey: 'presets.inbox',
      label: null,
      path: '/presets/inbox/list',
      placeholder: false,
      icon: 'inbox',
      changed: false,
    });
  });

  test('saved presets in their order, each on its remembered page, marked once it is changed', () => {
    const other = '0190a1b2-c3d4-7e5f-8a6b-000000000007';
    const view = defaultPresetView('all');
    const settings = settingsWith({
      saved: new Map([
        [CALLS, { id: CALLS, title: 'Quick calls', base: 'all', view }],
        [other, { id: other, title: 'Errands', base: 'today', view }],
      ]),
      savedOrder: [CALLS, other],
      presets: { [saved]: { ...view, page: 'tree', showCompleted: true } },
    });
    const { savedFilters } = sidebarSections(settings, [], [], records);
    expect(savedFilters.map(entryId)).toEqual([CALLS, other]);
    expect(savedFilters[0]).toEqual({
      key: saved,
      labelKey: null,
      label: 'Quick calls',
      path: `/presets/${saved}/tree`,
      placeholder: false,
      icon: 'filter_alt',
      changed: true,
      savedId: CALLS,
    });
    expect(savedFilters[1]?.changed).toBe(false);
    expect(savedNames(settings).map((name) => name.title)).toEqual(['Quick calls', 'Errands']);
  });

  test('every page has an icon', () => {
    expect(new Set(PAGES.map((page) => PAGE_ICONS[page])).size).toBe(PAGES.length);
  });

  test('tags in the order given, each with its icon, colour and count, on its remembered page', () => {
    const settings = settingsWith({
      presets: {
        [`tag-${PHONE}`]: {
          ...defaultPresetView(`tag-${PHONE}`),
          page: 'tree',
          showCompleted: true,
          showBlocked: true,
          showLater: true,
        },
      },
    });
    const shown = sidebarSections(settings, [], [phone, errands], records).tags;
    expect(shown[0]).toEqual({
      key: `tag-${PHONE}`,
      labelKey: null,
      label: 'Phone',
      path: `/presets/tag-${PHONE}/tree`,
      placeholder: false,
      icon: 'phone-icon',
      changed: true,
      tagId: PHONE,
      color: '#ab47bc',
      count: 1,
    });
    expect(shown[1]?.path).toBe(`/presets/tag-${ERRANDS}/list`);
  });

  test('lists in the order given, each with its icon, colour and count, on its remembered page', () => {
    const settings = settingsWith({
      presets: {
        [`list-${WORK}`]: {
          ...defaultPresetView(`list-${WORK}`),
          page: 'tree',
          showCompleted: true,
          showBlocked: true,
          showLater: true,
        },
      },
    });
    expect(sidebarSections(settings, [work, house], [], records).lists).toEqual([
      {
        key: `list-${WORK}`,
        labelKey: null,
        label: 'Work',
        path: `/presets/list-${WORK}/tree`,
        placeholder: false,
        icon: 'work-icon',
        changed: true,
        listId: WORK,
        color: '#5c6bc0',
        count: 0,
      },
      {
        key: `list-${HOUSE}`,
        labelKey: null,
        label: 'House',
        path: `/presets/list-${HOUSE}/list`,
        placeholder: false,
        icon: 'house-icon',
        changed: false,
        listId: HOUSE,
        color: '#26a69a',
        count: 2,
      },
    ]);
  });

  test('ends with Invitations, Trash and Settings', () => {
    expect(sections.bottom.map((e) => [e.key, e.path, e.placeholder])).toEqual([
      ['invitations', '/invitations', false],
      ['trash', '/trash', false],
      ['settings', '/settings', false],
    ]);
  });
});

describe('tabEntries', () => {
  test('the default tabs, then Browse', () => {
    const entries = tabEntries(DEFAULT_SETTINGS, names);
    expect(entries.map((e) => [e.labelKey, e.path, e.placeholder, e.icon])).toEqual([
      ['presets.today', '/presets/today/list', false, 'today'],
      ['presets.inbox', '/presets/inbox/list', false, 'inbox'],
      ['presets.upcoming', '/presets/upcoming/list', false, 'date_range'],
      ['nav.search', '?search=', false, 'search'],
      ['nav.browse', '/browse', false, 'menu'],
    ]);
  });

  test("a list tab has the list's title, and a gone list's tab is Inbox", () => {
    const settings = settingsWith({
      tabs: [
        { kind: 'preset', preset: `list-${HOUSE}`, page: null },
        { kind: 'preset', preset: `list-${GONE}`, page: null },
      ],
    });
    const entries = tabEntries(settings, names);
    expect(entries.map((e) => [e.labelKey, e.label, e.path])).toEqual([
      [null, 'House', `/presets/list-${HOUSE}/list`],
      ['presets.inbox', null, '/presets/inbox/list'],
      ['nav.browse', null, '/browse'],
    ]);
  });

  test("a tag tab has the tag's title, and a deleted tag's tab is Inbox", () => {
    const settings = settingsWith({
      tabs: [
        { kind: 'preset', preset: `tag-${PHONE}`, page: null },
        { kind: 'preset', preset: `tag-${GONE}`, page: null },
      ],
    });
    expect(tabEntries(settings, names).map((e) => [e.labelKey, e.label, e.path])).toEqual([
      [null, 'Phone', `/presets/tag-${PHONE}/list`],
      ['presets.inbox', null, '/presets/inbox/list'],
      ['nav.browse', null, '/browse'],
    ]);
  });

  test("a list's or tag's tab has its own icon, or the default of its kind", () => {
    const settings = settingsWith({
      tabs: ([`list-${HOUSE}`, `list-${WORK}`, `tag-${PHONE}`, `tag-${ERRANDS}`] as const).map(
        (preset) => ({ kind: 'preset', preset, page: null }),
      ),
    });
    expect(tabEntries(settings, names).map((e) => e.icon)).toEqual([
      listIcon('home'),
      listIcon(''),
      tagIcon('bell'),
      tagIcon(''),
      'menu',
    ]);
  });

  test('two tabs on the same preset keep distinct keys', () => {
    const settings = settingsWith({
      tabs: [
        { kind: 'preset', preset: 'inbox', page: 'list' },
        { kind: 'preset', preset: 'inbox', page: 'tree' },
      ],
    });
    const entries = tabEntries(settings, names);
    expect(new Set(keys(entries)).size).toBe(entries.length);
  });
});

describe('the entry of the open preset', () => {
  test("is the preset's on any of its pages, whichever page it opens", () => {
    const entry = { path: `/presets/list-${HOUSE}/list` };
    expect(isOpenEntry(entry, `list-${HOUSE}`)).toBe(true);
    expect(isOpenEntry(entry, `list-${WORK}`)).toBe(false);
    expect(isOpenEntry(entry, 'inbox')).toBe(false);
    expect(isOpenEntry(entry, null)).toBe(false);
    expect(isOpenEntry({ path: '/trash' }, null)).toBe(false);
  });

  test("among the tabs is the one on the page that's open, or else the preset's first", () => {
    const settings: Settings = {
      ...DEFAULT_SETTINGS,
      tabs: [
        { kind: 'search' },
        { kind: 'preset', preset: 'inbox', page: 'calendar' },
        { kind: 'preset', preset: 'inbox', page: 'tree' },
      ],
    };
    const tabs = tabEntries(settings, names);
    expect(openTab(tabs, { preset: 'inbox', page: 'tree' })).toBe('tab-2');
    expect(openTab(tabs, { preset: 'inbox', page: 'list' })).toBe('tab-1');
    expect(openTab(tabs, { preset: 'today', page: 'list' })).toBeNull();
    expect(openTab(tabs, null)).toBeNull();
  });
});

describe('browseEntries', () => {
  test('leaves out the presets that are tabs, and always ends with Settings', () => {
    expect(keys(browseEntries(DEFAULT_SETTINGS, [house], [phone], records))).toEqual([
      'shared',
      'all',
      `list-${HOUSE}`,
      `tag-${PHONE}`,
      'invitations',
      'trash',
      'editTabs',
      'settings',
    ]);
  });

  test('a preset that is no longer a tab is listed', () => {
    const settings = settingsWith({ tabs: [{ kind: 'search' }] });
    expect(keys(browseEntries(settings, [], [], records)).slice(0, 5)).toEqual([
      'inbox',
      'today',
      'upcoming',
      'shared',
      'all',
    ]);
    expect(keys(browseEntries(settings, [], [], records)).at(-1)).toBe('settings');
  });
});

describe('changed presets', () => {
  const changedKeys = (entries: SidebarEntry[]): string[] =>
    keys(entries.filter((entry) => entry.changed));
  const filtered = (preset: BasePreset, filterLists: string[]): Settings =>
    settingsWith({ presets: { [preset]: { ...defaultPresetView(preset), filterLists } } });

  test('none are by default', () => {
    expect(changedKeys(Object.values(sidebarOf(DEFAULT_SETTINGS)).flat())).toEqual([]);
    expect(changedKeys(browseEntries(DEFAULT_SETTINGS, [house], [phone], records))).toEqual([]);
    expect(changedKeys(tabEntries(DEFAULT_SETTINGS, names))).toEqual([]);
  });

  test('All tasks filtered by the default list is marked, in the sidebar and in Browse', () => {
    const settings = filtered('all', [INBOX]);
    expect(changedKeys(sidebarOf(settings).presets)).toEqual(['all']);
    expect(changedKeys(browseEntries(settings, [house], [phone], records))).toEqual(['all']);
  });

  test('a filter for a list that is gone marks nothing', () => {
    expect(changedKeys(sidebarOf(filtered('all', [GONE])).presets)).toEqual([]);
  });

  test("a phone's tab is marked when the preset it opens is changed", () => {
    const settings = settingsWith({
      tabs: [
        { kind: 'preset', preset: 'today', page: null },
        { kind: 'preset', preset: `list-${GONE}`, page: null },
        { kind: 'search' },
      ],
      presets: { inbox: { ...defaultPresetView('inbox'), filterDeadline: 'today' } },
    });
    // The gone list's tab opens Inbox.
    expect(changedKeys(tabEntries(settings, names))).toEqual(['tab-1']);
  });

  function sidebarOf(settings: Settings) {
    return sidebarSections(settings, [house], [phone], records);
  }
});

describe('labels', () => {
  test('every translated label exists', () => {
    const settings = settingsWith({ tabs: [...DEFAULT_SETTINGS.tabs] });
    const sections = sidebarSections(settings, [house], [phone], records);
    const entries = [
      ...Object.values(sections).flat(),
      ...browseEntries(settingsWith({ tabs: [] }), [house], [phone], records),
      ...tabEntries(settings, names),
    ];
    const nav: Record<string, string> = enUS.nav;
    const presets: Record<string, string> = enUS.presets;
    for (const { labelKey } of entries) {
      if (labelKey === null) continue;
      const [namespace, key] = labelKey.split('.');
      const messages = namespace === 'nav' ? nav : namespace === 'presets' ? presets : {};
      expect(messages[key ?? ''], labelKey).toBeTypeOf('string');
    }
  });
});

describe('a saved preset', () => {
  const tab: Tab = { kind: 'preset', preset: saved, page: null };
  const open: Partial<Settings> = { start: { preset: saved, page: null }, tabs: [tab] };
  const paths = (settings: Settings) => {
    const all = presetNames(names, settings);
    return [startPath(settings, all), tabPath(tab, settings, all)];
  };

  test('has an address of its own', () => {
    expect(parsePresetRoute(saved, 'list')).toEqual({ preset: saved, page: 'list' });
    expect(presetContent(saved, 'list')).toEqual({ kind: 'preset', preset: saved, page: 'list' });
    expect(parsePresetRoute('saved-calls', 'list')).toBeNull();
  });

  test('opens on the page it was saved with, until it is switched to another', () => {
    const settings = savedFrom('all', { page: 'tree' });
    expect(rememberedPath(saved, settings)).toBe(`/presets/${saved}/tree`);
    expect(pageChange(settings, saved, 'tree')).toBeNull();
    expect(pageChange(settings, saved, 'list')).toEqual({
      field: `preset.${saved}.page`,
      value: 'list',
    });
  });

  test('is what a tab or the start opens; once it, or what it was made from, is gone, Inbox', () => {
    const own = `/presets/${saved}/list`;
    expect(paths(savedFrom('all', {}, open))).toEqual([own, own]);
    expect(paths(savedFrom(`list-${HOUSE}`, {}, open))).toEqual([own, own]);
    const inbox = ['/presets/inbox/list', '/presets/inbox/list'];
    expect(paths(settingsWith(open))).toEqual(inbox);
    expect(paths(savedFrom(`list-${GONE}`, {}, open))).toEqual(inbox);
    expect(paths(savedFrom(`tag-${GONE}`, {}, open))).toEqual(inbox);
  });

  test('names its tab, and marks it once it differs from what was saved', () => {
    const view: Partial<PresetView> = { filterDeadline: 'today' };
    const entryOf = (changes: Partial<Settings>) => {
      const settings = savedFrom('all', view, { ...open, ...changes });
      return tabEntries(settings, presetNames(names, settings))[0];
    };
    expect(entryOf({})).toMatchObject({
      labelKey: null,
      label: 'Quick calls',
      icon: 'filter_alt',
      changed: false,
    });
    const presets = { [saved]: { ...DEFAULT_PRESET_VIEW, showCompleted: true, ...view } };
    expect(entryOf({ presets })?.changed).toBe(true);
    expect(entryOf({ presets: { [saved]: DEFAULT_PRESET_VIEW } })?.changed).toBe(true);
  });

  test("has no name while it isn't there", () => {
    expect(presetLabel(saved, names)).toEqual({ labelKey: null, label: null });
  });
});
