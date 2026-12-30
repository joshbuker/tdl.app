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
  presetChoiceLabel,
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
  unknownPresetKey,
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
const PHONE = '0190a1b2-c3d4-7e5f-8a6b-000000000004';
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
  test('the built-in presets, then the saved ones, the lists and the tags in the order given', () => {
    const lists = [
      { id: HOME, title: 'Home' },
      { id: WORK, title: 'Work' },
    ];
    expect(presetOptions([{ id: GONE }], lists, [{ id: PHONE }])).toEqual([
      'inbox',
      'today',
      'upcoming',
      'shared',
      'all',
      `saved-${GONE}`,
      `list-${HOME}`,
      `list-${WORK}`,
      `tag-${PHONE}`,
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
    expect(presetOptions([], [{ id: HOME }], [], used)).toEqual([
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

describe('presetChoiceLabel', () => {
  const names = {
    lists: new Map([[HOME, { title: 'Home', icon: '' }]]),
    tags: new Map([[PHONE, { title: 'Home', icon: '' }]]),
    saved: new Map([[WORK, { title: 'Quick calls', base: 'all' as const }]]),
  };

  test('a list by its title, and a tag as a tag, so the same title tells them apart', () => {
    expect(presetChoiceLabel(`list-${HOME}`, names)).toEqual({ text: 'Home' });
    expect(presetChoiceLabel(`tag-${PHONE}`, names)).toEqual({
      key: 'settings.navigation.tagName',
      params: { name: 'Home' },
    });
  });

  test('a saved preset as a saved filter, so it too is told apart', () => {
    expect(presetChoiceLabel(`saved-${WORK}`, names)).toEqual({
      key: 'settings.navigation.savedName',
      params: { name: 'Quick calls' },
    });
    expect(presetChoiceLabel(`saved-${GONE}`, names)).toEqual({
      key: 'settings.navigation.unknownSaved',
      params: {},
    });
  });

  test("a built-in preset by its name's key, and one not on the device as missing", () => {
    expect(presetChoiceLabel('inbox', names)).toEqual({ key: 'presets.inbox', params: {} });
    expect(presetChoiceLabel(`list-${GONE}`, names)).toEqual({
      key: 'settings.navigation.unknownList',
      params: {},
    });
    expect(presetChoiceLabel(`tag-${GONE}`, names)).toEqual({
      key: 'settings.navigation.unknownTag',
      params: {},
    });
  });
});

describe('unknownPresetKey', () => {
  test('says whether a list, a tag or a saved filter is missing', () => {
    expect(unknownPresetKey(`list-${GONE}`)).toBe('settings.navigation.unknownList');
    expect(unknownPresetKey(`tag-${GONE}`)).toBe('settings.navigation.unknownTag');
    expect(unknownPresetKey(`saved-${GONE}`)).toBe('settings.navigation.unknownSaved');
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
  test('each kind of device has its own text', () => {
    expect(deviceDescription({ kind: 'browser', browser: 'Firefox', os: 'Linux' })).toEqual({
      key: 'settings.device.browser',
      params: { browser: 'Firefox', os: 'Linux' },
    });
    expect(deviceDescription({ kind: 'desktop', os: 'macOS' })).toEqual({
      key: 'settings.device.desktop',
      params: { os: 'macOS' },
    });
    expect(deviceDescription({ kind: 'android' })).toEqual({
      key: 'settings.device.android',
      params: {},
    });
  });

  test("a device it doesn't know", () => {
    expect(deviceDescription(null)).toEqual({ key: 'settings.device.unknown', params: {} });
  });
});
