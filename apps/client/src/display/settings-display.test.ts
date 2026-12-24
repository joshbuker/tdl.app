import {
  DEFAULT_SETTINGS,
  resolveSettings,
  validateSetting,
  type Settings,
  type Tab,
} from '@tdl/domain';
import { describe, expect, test } from 'vitest';
import { PLACEHOLDERS } from '../shell/placeholders.ts';
import {
  CATEGORY_PLACEHOLDERS,
  choiceItems,
  choiceLabelKey,
  choiceText,
  deviceDescription,
  fixedPageFromValue,
  fixedPageValue,
  fixedPageOptions,
  presetOptions,
  SETTINGS_CATEGORIES,
  settingRowView,
  settingsCategories,
  settingsInMode,
  SETTING_CHOICES,
  shownFixedPage,
  tabFromSlotValue,
  tabSlots,
  tabSlotValue,
  usedPresets,
  withPageShown,
  withTabSlot,
} from './settings-display.ts';

function settingsWith(changes: Partial<Settings>): Settings {
  return { ...DEFAULT_SETTINGS, ...changes };
}

/** A controller holding these account values and this device's overrides. */
function controllerWith(account: Record<string, unknown>, overrides: Record<string, unknown>) {
  const accountMap = new Map(Object.entries(account));
  const overrideMap = new Map(Object.entries(overrides));
  return {
    accountSetting: (field: string) => accountMap.get(field),
    deviceOverride: (field: string) => overrideMap.get(field),
    settings: () => resolveSettings(accountMap, overrideMap),
  };
}

const HOME = '0190a1b2-c3d4-7e5f-8a6b-000000000001';
const WORK = '0190a1b2-c3d4-7e5f-8a6b-000000000002';
const GONE = '0190a1b2-c3d4-7e5f-8a6b-000000000003';
const home = { preset: `list-${HOME}`, page: null };
const inbox = { preset: 'inbox', page: 'tree' };

describe('settingRowView', () => {
  test("account mode shows the account's value, noting no override", () => {
    expect(settingRowView('account', 'start', controllerWith({ start: home }, {}))).toEqual({
      value: home,
      overriddenHere: false,
      followsAccount: true,
      accountValue: home,
    });
  });

  test("account mode shows the account's value, noting this device's override", () => {
    const view = settingRowView(
      'account',
      'start',
      controllerWith({ start: home }, { start: inbox }),
    );
    expect(view.value).toEqual(home);
    expect(view.overriddenHere).toBe(true);
  });

  test('device mode without an override follows the account', () => {
    expect(settingRowView('device', 'start', controllerWith({ start: home }, {}))).toEqual({
      value: home,
      overriddenHere: false,
      followsAccount: true,
      accountValue: home,
    });
  });

  test("device mode with an override shows it, with the account's value beneath", () => {
    expect(
      settingRowView('device', 'start', controllerWith({ start: home }, { start: inbox })),
    ).toEqual({ value: inbox, overriddenHere: true, followsAccount: false, accountValue: home });
  });

  test("with no account value, or one this build doesn't accept, the account's value is the default", () => {
    for (const account of [{}, { start: 'someday' }]) {
      const view = settingRowView('account', 'start', controllerWith(account, {}));
      expect(view.value).toEqual(DEFAULT_SETTINGS.start);
      expect(view.accountValue).toEqual(DEFAULT_SETTINGS.start);
    }
  });
});

describe('withPageShown', () => {
  test('turns a page off or on, keeping the switcher order', () => {
    expect(withPageShown(['list', 'calendar', 'graph'], 'calendar', false)).toEqual([
      'list',
      'graph',
    ]);
    expect(withPageShown(['list', 'graph'], 'tree', true)).toEqual(['list', 'tree', 'graph']);
  });

  test('List stays shown', () => {
    expect(withPageShown(['list'], 'list', false)).toEqual(['list']);
  });
});

describe('fixedPageOptions', () => {
  test('"Last used", then the pages shown', () => {
    expect(fixedPageOptions(DEFAULT_SETTINGS)).toEqual([null, 'list', 'calendar', 'tree', 'graph']);
  });

  test('a hidden page is not offered', () => {
    expect(fixedPageOptions(settingsWith({ pagesShown: ['list', 'tree', 'graph'] }))).toEqual([
      null,
      'list',
      'tree',
      'graph',
    ]);
  });
});

describe('shownFixedPage', () => {
  test('a hidden fixed page shows as List, where it falls back', () => {
    const settings = settingsWith({ pagesShown: ['list', 'tree'] });
    expect(shownFixedPage('calendar', settings)).toBe('list');
    expect(shownFixedPage('tree', settings)).toBe('tree');
    expect(shownFixedPage(null, settings)).toBeNull();
  });
});

describe('presetOptions', () => {
  test('the built-in presets, then the lists in the order given', () => {
    const lists = [
      { id: HOME, title: 'Home' },
      { id: WORK, title: 'Work' },
    ];
    expect(presetOptions(lists)).toEqual([
      'inbox',
      'today',
      'upcoming',
      'shared',
      'all',
      `list-${HOME}`,
      `list-${WORK}`,
    ]);
  });
});

describe('presetOptions with presets in use', () => {
  test("a preset in use that isn't otherwise offered comes last, once", () => {
    const used = usedPresets({
      start: { preset: `list-${GONE}`, page: null },
      tabs: [
        { kind: 'preset', preset: `list-${GONE}`, page: null },
        { kind: 'search' },
        { kind: 'preset', preset: 'inbox', page: null },
      ],
    });
    expect(used).toEqual([`list-${GONE}`, `list-${GONE}`, 'inbox']);
    expect(presetOptions([{ id: HOME }], used)).toEqual([
      'inbox',
      'today',
      'upcoming',
      'shared',
      'all',
      `list-${HOME}`,
      `list-${GONE}`,
    ]);
  });
});

describe('settingsInMode', () => {
  const account = { pagesShown: ['list', 'tree'], start: home, tabs: [{ kind: 'search' }] };
  const overrides = { pagesShown: ['list'], start: inbox, tabs: [] };

  test("Account mode edits the account's navigation", () => {
    const settings = settingsInMode('account', controllerWith(account, overrides));
    expect(settings.pagesShown).toEqual(['list', 'tree']);
    expect(settings.start).toEqual(home);
    expect(settings.tabs).toEqual([{ kind: 'search' }]);
  });

  test("This device mode edits this device's", () => {
    const settings = settingsInMode('device', controllerWith(account, overrides));
    expect(settings.pagesShown).toEqual(['list']);
    expect(settings.start).toEqual(inbox);
    expect(settings.tabs).toEqual([]);
  });
});

describe('tab slot values', () => {
  const upcomingOnCalendar: Tab = { kind: 'preset', preset: 'upcoming', page: 'calendar' };

  test('an empty slot, Search, or a preset', () => {
    expect(tabSlotValue(null)).toBe('none');
    expect(tabSlotValue({ kind: 'search' })).toBe('search');
    expect(tabSlotValue(upcomingOnCalendar)).toBe('upcoming');
  });

  test('choosing a preset keeps the fixed page; Search and none drop it', () => {
    expect(tabFromSlotValue(upcomingOnCalendar, `list-${HOME}`)).toEqual({
      kind: 'preset',
      preset: `list-${HOME}`,
      page: 'calendar',
    });
    expect(tabFromSlotValue({ kind: 'search' }, 'inbox')).toEqual({
      kind: 'preset',
      preset: 'inbox',
      page: null,
    });
    expect(tabFromSlotValue(null, 'inbox')).toEqual({
      kind: 'preset',
      preset: 'inbox',
      page: null,
    });
    expect(tabFromSlotValue(upcomingOnCalendar, 'search')).toEqual({ kind: 'search' });
    expect(tabFromSlotValue(upcomingOnCalendar, 'none')).toBeNull();
  });

  test('"Last used" is null', () => {
    expect(fixedPageValue(null)).toBe('last');
    expect(fixedPageValue('tree')).toBe('tree');
    expect(fixedPageFromValue('last')).toBeNull();
    expect(fixedPageFromValue('graph')).toBe('graph');
  });
});

describe('tab slots', () => {
  const tabs = DEFAULT_SETTINGS.tabs;

  test('always four, empty ones last', () => {
    expect(tabSlots(tabs)).toEqual(tabs);
    expect(tabSlots([{ kind: 'search' }])).toEqual([{ kind: 'search' }, null, null, null]);
  });

  test('replacing a slot keeps the others in place, without changing the tabs given', () => {
    const home: Tab = { kind: 'preset', preset: `list-${HOME}`, page: null };
    expect(withTabSlot(tabs, 2, home)).toEqual([tabs[0], tabs[1], home, tabs[3]]);
    expect(tabs[2]).toEqual({ kind: 'preset', preset: 'upcoming', page: null });
  });

  test('emptying a slot removes its tab', () => {
    expect(withTabSlot(tabs, 0, null)).toEqual([tabs[1], tabs[2], tabs[3]]);
  });
});

describe('categories', () => {
  test("the screen map's order, Administration last and only for admins", () => {
    const keys = SETTINGS_CATEGORIES.map((c) => c.key);
    expect(keys).toEqual([
      'account',
      'language',
      'appearance',
      'navigation',
      'notifications',
      'tasks',
      'shortcuts',
      'integrations',
      'importExport',
      'server',
      'admin',
    ]);
    expect(settingsCategories(false).map((c) => c.key)).not.toContain('admin');
    expect(settingsCategories(true).map((c) => c.key)).toContain('admin');
  });

  test('every Settings placeholder is a row of exactly one category', () => {
    const rows = Object.values(CATEGORY_PLACEHOLDERS).flat();
    const settingsPlaceholders = Object.keys(PLACEHOLDERS).filter((k) => k.startsWith('settings.'));
    expect([...rows].sort()).toEqual([...settingsPlaceholders].sort());
    expect(new Set(rows).size).toBe(rows.length);
  });
});

describe('setting choices', () => {
  const fields = Object.keys(SETTING_CHOICES) as (keyof typeof SETTING_CHOICES)[];

  test.each(fields)(
    'every %s choice is a value the setting accepts, the default among them',
    (field) => {
      const values = SETTING_CHOICES[field].map((choice) => choice.value);
      for (const value of values) expect(validateSetting(field, value).ok).toBe(true);
      expect(values).toContain(DEFAULT_SETTINGS[field]);
      expect(new Set(values).size).toBe(values.length);
    },
  );

  test('text sizes from smallest to largest', () => {
    expect(SETTING_CHOICES.textScale.map((c) => c.value)).toEqual([0.9, 1, 1.1, 1.25, 1.5]);
  });

  test('choiceLabelKey names a value', () => {
    expect(choiceLabelKey('theme', 'device')).toBe('settings.appearance.themes.device');
    expect(choiceLabelKey('background', 'dark-red')).toBe(
      'settings.appearance.backgrounds.darkRed',
    );
    expect(choiceLabelKey('timeFormat', '24h')).toBe(
      'settings.language.timeFormats.twentyFourHour',
    );
  });
});

describe('weekStart choices', () => {
  // The message catalogue's strings, as the i18n plugin would fill them in.
  const t = (key: string, params: Record<string, string> = {}): string =>
    key === 'settings.language.weekStarts.region'
      ? `Region default (${params.day})`
      : (params.day ?? key);

  test("Region default names the region's day, then Monday to Sunday", () => {
    expect(choiceItems('weekStart', 'en-US', t)).toEqual([
      { value: 'region', label: 'Region default (Sunday)' },
      { value: 1, label: 'Monday' },
      { value: 2, label: 'Tuesday' },
      { value: 3, label: 'Wednesday' },
      { value: 4, label: 'Thursday' },
      { value: 5, label: 'Friday' },
      { value: 6, label: 'Saturday' },
      { value: 7, label: 'Sunday' },
    ]);
    expect(choiceItems('weekStart', 'en-GB', t)[0]?.label).toBe('Region default (Monday)');
  });

  test('a chosen value reads the same way', () => {
    expect(choiceText('weekStart', 'region', 'en-US', t)).toBe('Region default (Sunday)');
    expect(choiceText('weekStart', 3, 'en-US', t)).toBe('Wednesday');
    expect(choiceText('timeFormat', '24h', 'en-US', (key) => key)).toBe(
      'settings.language.timeFormats.twentyFourHour',
    );
  });
});

describe('deviceDescription', () => {
  const firefoxOnLinux = 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0';
  const chromeOnAndroid =
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36';
  const edgeOnWindows =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0';
  const safariOnIphone =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  const electronOnMac =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) tdl-client/0.0.1 Chrome/140.0.0.0 Electron/45.4.1 Safari/537.36';

  test('a browser names itself and its system', () => {
    expect(deviceDescription('web', firefoxOnLinux)).toEqual({
      key: 'settings.device.browser',
      params: { browser: 'Firefox', os: 'Linux' },
    });
    expect(deviceDescription('web', chromeOnAndroid).params).toEqual({
      browser: 'Chrome',
      os: 'Android',
    });
    expect(deviceDescription('web', edgeOnWindows).params).toEqual({
      browser: 'Edge',
      os: 'Windows',
    });
    expect(deviceDescription('web', safariOnIphone).params).toEqual({
      browser: 'Safari',
      os: 'iOS',
    });
  });

  test('the desktop and Android apps give their platform', () => {
    expect(deviceDescription('electron', electronOnMac)).toEqual({
      key: 'settings.device.desktop',
      params: { os: 'macOS' },
    });
    expect(deviceDescription('capacitor', chromeOnAndroid)).toEqual({
      key: 'settings.device.android',
      params: {},
    });
  });

  test("a browser it doesn't know", () => {
    expect(deviceDescription('web', 'curl/8.0')).toEqual({
      key: 'settings.device.unknown',
      params: {},
    });
  });
});
