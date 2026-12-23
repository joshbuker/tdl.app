import type { AppController, AppState } from '@tdl/app-core';
import { DEFAULT_SETTINGS, type Settings, type Tab } from '@tdl/domain';
import { describe, expect, test } from 'vitest';
import enUS from '../i18n/en-US.json';
import {
  browseEntries,
  homePath,
  navigationLists,
  parsePresetRoute,
  presetLabel,
  pageChange,
  presetContent,
  presetPath,
  rememberedPath,
  sidebarSections,
  startPath,
  tabEntries,
  tabPath,
  type SidebarEntry,
} from './navigation.ts';

const HOUSE = '0190a1b2-c3d4-7e5f-8a6b-000000000001';
const WORK = '0190a1b2-c3d4-7e5f-8a6b-000000000002';
const GONE = '0190a1b2-c3d4-7e5f-8a6b-000000000003';

const house = { id: HOUSE, title: 'House' };
const work = { id: WORK, title: 'Work' };
const lists = new Map([
  [house.id, house],
  [work.id, work],
]);

function settingsWith(changes: Partial<Settings>): Settings {
  return { ...DEFAULT_SETTINGS, ...changes };
}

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

describe('presetContent', () => {
  test('Inbox, Shared with me, All tasks and lists show their tasks on the List page', () => {
    for (const preset of ['inbox', 'shared', 'all', `list-${HOUSE}`] as const) {
      expect(presetContent(preset, 'list')).toEqual({ kind: 'preset', preset });
    }
  });

  test('other pages, Today and Upcoming are placeholders', () => {
    expect(presetContent('inbox', 'graph')).toEqual({
      kind: 'placeholder',
      placeholder: { labelKey: 'pages.graph', plan: '5' },
    });
    expect(presetContent('today', 'list')).toEqual({
      kind: 'placeholder',
      placeholder: { labelKey: 'presets.today', plan: '2' },
    });
    expect(presetContent('upcoming', 'calendar')).toEqual({
      kind: 'placeholder',
      placeholder: { labelKey: 'presets.upcoming', plan: '2' },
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
      presets: { 'list-house': { page: 'tree', showCompleted: true, showBlocked: true } },
    });
    expect(pageChange(settings, 'list-house', 'tree')).toBeNull();
  });
});

describe('rememberedPath', () => {
  test("opens a preset on the page it remembers, if it's shown", () => {
    const settings = settingsWith({
      presets: { inbox: { page: 'graph', showCompleted: true, showBlocked: true } },
    });
    expect(rememberedPath('inbox', settings)).toBe('/presets/inbox/graph');
    expect(rememberedPath('inbox', { ...settings, pagesShown: ['list'] })).toBe(
      '/presets/inbox/list',
    );
  });
});

describe('startPath', () => {
  test('by default opens Inbox, since Today is a placeholder', () => {
    expect(startPath(DEFAULT_SETTINGS, lists)).toBe('/presets/inbox/list');
  });

  test('opens a list that is on the device', () => {
    const settings = settingsWith({ start: { preset: `list-${HOUSE}`, page: null } });
    expect(startPath(settings, lists)).toBe(`/presets/list-${HOUSE}/list`);
  });

  test('a list that is gone opens Inbox', () => {
    const settings = settingsWith({ start: { preset: `list-${GONE}`, page: null } });
    expect(startPath(settings, lists)).toBe('/presets/inbox/list');
  });

  test('a fixed page is used', () => {
    const settings = settingsWith({ start: { preset: 'all', page: 'tree' } });
    expect(startPath(settings, lists)).toBe('/presets/all/tree');
  });
});

describe('tabPath', () => {
  test('the default Today tab opens its placeholder preset', () => {
    expect(tabPath(DEFAULT_SETTINGS.tabs[0] as Tab, DEFAULT_SETTINGS, lists)).toBe(
      '/presets/today/list',
    );
  });

  test('Upcoming fixed on Calendar opens there', () => {
    const tab: Tab = { kind: 'preset', preset: 'upcoming', page: 'calendar' };
    expect(tabPath(tab, DEFAULT_SETTINGS, lists)).toBe('/presets/upcoming/calendar');
  });

  test('a tab on a gone list opens Inbox', () => {
    const tab: Tab = { kind: 'preset', preset: `list-${GONE}`, page: null };
    expect(tabPath(tab, DEFAULT_SETTINGS, lists)).toBe('/presets/inbox/list');
  });

  test('the Search tab opens its placeholder', () => {
    expect(tabPath({ kind: 'search' }, DEFAULT_SETTINGS, lists)).toBe('/placeholder/search');
  });
});

describe('homePath', () => {
  test('reads the lists from the controller when called', () => {
    let state: AppState = { kind: 'starting' };
    const settings = settingsWith({ start: { preset: `list-${HOUSE}`, page: null } });
    const controller = {
      settings: () => settings,
      state: () => state,
    } as unknown as Pick<AppController, 'settings' | 'state'>;
    expect(homePath(controller)).toBe('/presets/inbox/list');

    state = {
      kind: 'ready',
      replica: { state: () => ({ lists }) },
    } as unknown as AppState;
    expect(homePath(controller)).toBe(`/presets/list-${HOUSE}/list`);
  });
});

describe('presetLabel', () => {
  test('a built-in preset has a translation key', () => {
    expect(presetLabel('shared', lists)).toEqual({ labelKey: 'presets.shared', label: null });
  });

  test("a list preset has the list's title, or nothing until it is on the device", () => {
    expect(presetLabel(`list-${HOUSE}`, lists)).toEqual({ labelKey: null, label: 'House' });
    expect(presetLabel(`list-${GONE}`, lists)).toEqual({ labelKey: null, label: null });
  });
});

describe('navigationLists', () => {
  test("by title, without the default list, which is Inbox's", () => {
    const inbox = { id: 'inbox-id', title: 'Inbox' };
    const all = new Map([
      [work.id, work],
      [inbox.id, inbox],
      [house.id, house],
    ]);
    expect(navigationLists(all, 'inbox-id')).toEqual([house, work]);
  });

  test('without the lists the user is leaving', () => {
    const all = new Map([
      [work.id, work],
      [house.id, house],
    ]);
    expect(navigationLists(all, 'inbox-id', new Set([house.id]))).toEqual([work]);
  });
});

describe('sidebarSections', () => {
  const sections = sidebarSections(DEFAULT_SETTINGS, [work, house]);

  test('lists the built-in presets in order, Today and Upcoming as placeholders', () => {
    expect(keys(sections.presets)).toEqual(['inbox', 'today', 'upcoming', 'shared', 'all']);
    expect(sections.presets.filter((e) => e.placeholder).map((e) => e.key)).toEqual([
      'today',
      'upcoming',
    ]);
    expect(sections.presets[0]).toEqual({
      key: 'inbox',
      labelKey: 'presets.inbox',
      label: null,
      path: '/presets/inbox/list',
      placeholder: false,
      icon: 'inbox',
    });
  });

  test("saved filters and tags have none yet; their headings' + are placeholders", () => {
    expect(sections.savedFilters).toEqual([]);
    expect(sections.tags).toEqual([]);
    expect(sections.add.savedFilters).toEqual({
      key: 'savedFilters',
      labelKey: 'nav.newSavedFilter',
      label: null,
      path: '/placeholder/savedFilters',
      placeholder: true,
      icon: 'add',
    });
    expect([sections.add.tags.key, sections.add.tags.path, sections.add.tags.placeholder]).toEqual([
      'tags',
      '/placeholder/tags',
      true,
    ]);
  });

  test('lists by title, each opening on its remembered page', () => {
    const settings = settingsWith({
      presets: { [`list-${WORK}`]: { page: 'tree', showCompleted: true, showBlocked: true } },
    });
    expect(sidebarSections(settings, [work, house]).lists).toEqual([
      {
        key: `list-${HOUSE}`,
        labelKey: null,
        label: 'House',
        path: `/presets/list-${HOUSE}/list`,
        placeholder: false,
        icon: 'tag',
      },
      {
        key: `list-${WORK}`,
        labelKey: null,
        label: 'Work',
        path: `/presets/list-${WORK}/tree`,
        placeholder: false,
        icon: 'tag',
      },
    ]);
  });

  test('ends with Invitations, Trash and Settings', () => {
    expect(sections.bottom.map((e) => [e.key, e.path, e.placeholder])).toEqual([
      ['invitations', '/invitations', false],
      ['trash', '/placeholder/trash', true],
      ['settings', '/settings', false],
    ]);
  });
});

describe('tabEntries', () => {
  test('the default tabs, then Browse', () => {
    const entries = tabEntries(DEFAULT_SETTINGS, lists);
    expect(entries.map((e) => [e.labelKey, e.path, e.placeholder, e.icon])).toEqual([
      ['presets.today', '/presets/today/list', true, 'today'],
      ['presets.inbox', '/presets/inbox/list', false, 'inbox'],
      ['presets.upcoming', '/presets/upcoming/list', true, 'date_range'],
      ['nav.search', '/placeholder/search', true, 'search'],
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
    const entries = tabEntries(settings, lists);
    expect(entries.map((e) => [e.labelKey, e.label, e.path])).toEqual([
      [null, 'House', `/presets/list-${HOUSE}/list`],
      ['presets.inbox', null, '/presets/inbox/list'],
      ['nav.browse', null, '/browse'],
    ]);
  });

  test('two tabs on the same preset keep distinct keys', () => {
    const settings = settingsWith({
      tabs: [
        { kind: 'preset', preset: 'inbox', page: 'list' },
        { kind: 'preset', preset: 'inbox', page: 'tree' },
      ],
    });
    const entries = tabEntries(settings, lists);
    expect(new Set(keys(entries)).size).toBe(entries.length);
  });
});

describe('browseEntries', () => {
  test('leaves out the presets that are tabs, and always ends with Settings', () => {
    expect(keys(browseEntries(DEFAULT_SETTINGS, [house]))).toEqual([
      'shared',
      'all',
      `list-${HOUSE}`,
      'invitations',
      'trash',
      'editTabs',
      'settings',
    ]);
  });

  test('a preset that is no longer a tab is listed', () => {
    const settings = settingsWith({ tabs: [{ kind: 'search' }] });
    expect(keys(browseEntries(settings, [])).slice(0, 5)).toEqual([
      'inbox',
      'today',
      'upcoming',
      'shared',
      'all',
    ]);
    expect(keys(browseEntries(settings, [])).at(-1)).toBe('settings');
  });
});

describe('labels', () => {
  test('every translated label exists', () => {
    const settings = settingsWith({ tabs: [...DEFAULT_SETTINGS.tabs] });
    const { add, ...sections } = sidebarSections(settings, [house]);
    const entries = [
      ...Object.values(sections).flat(),
      ...Object.values(add),
      ...browseEntries(settingsWith({ tabs: [] }), [house]),
      ...tabEntries(settings, lists),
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
