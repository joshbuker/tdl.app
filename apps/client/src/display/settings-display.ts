import type { AppController } from '@tdl/app-core';
import {
  DEFAULT_SETTINGS,
  listPresetId,
  tagIdOfPreset,
  tagPresetId,
  PAGES,
  isSavedPreset,
  savedPresetId,
  shownPages,
  validateSetting,
  type BuiltInPreset,
  type DeviceInfo,
  type Id,
  type Page,
  type PresetId,
  type Settings,
  type Tab,
} from '@tdl/domain';
import { presetLabel, type PresetNames } from '../shell/navigation.ts';
import type { PlaceholderKey } from '../shell/placeholders.ts';
import { regionWeekStart } from './week-start.ts';

// What the Settings page shows: its categories, and for each setting row, the value its control
// shows and the notes beside it, in Account or This device mode.

/** Account mode edits what every device follows; This device mode edits this device's own values. */
export type SettingsMode = 'account' | 'device';

/** A setting Settings shows as one row (presets' views and the saved presets are changed outside Settings). */
export type SettingField = Exclude<keyof Settings, 'presets' | 'saved'>;

export type SettingsCategoryKey =
  | 'account'
  | 'language'
  | 'appearance'
  | 'navigation'
  | 'notifications'
  | 'tasks'
  | 'shortcuts'
  | 'integrations'
  | 'importExport'
  | 'server'
  | 'admin';

export interface SettingsCategory {
  key: SettingsCategoryKey;
  labelKey: string;
  adminOnly?: true;
}

/** The screen map's categories, in its order. */
export const SETTINGS_CATEGORIES: readonly SettingsCategory[] = [
  { key: 'account', labelKey: 'settings.categories.account' },
  { key: 'language', labelKey: 'settings.categories.language' },
  { key: 'appearance', labelKey: 'settings.categories.appearance' },
  { key: 'navigation', labelKey: 'settings.categories.navigation' },
  { key: 'notifications', labelKey: 'settings.categories.notifications' },
  { key: 'tasks', labelKey: 'settings.categories.tasks' },
  { key: 'shortcuts', labelKey: 'settings.categories.shortcuts' },
  { key: 'integrations', labelKey: 'settings.categories.integrations' },
  { key: 'importExport', labelKey: 'settings.categories.importExport' },
  { key: 'server', labelKey: 'settings.categories.server' },
  { key: 'admin', labelKey: 'settings.categories.admin', adminOnly: true },
];

/** The categories a user sees: Administration only for admins. */
export function settingsCategories(isAdmin: boolean): SettingsCategory[] {
  return SETTINGS_CATEGORIES.filter((c) => isAdmin || c.adminOnly !== true);
}

/**
 * The rows of each category that aren't built yet, shown disabled. Account's go around its
 * devices list and Log out (see AccountSettings), so they're listed in its order.
 */
export const CATEGORY_PLACEHOLDERS: Record<SettingsCategoryKey, readonly PlaceholderKey[]> = {
  account: [
    'settings.account.profile',
    'settings.account.password',
    'settings.account.twoStep',
    'settings.account.delete',
  ],
  language: ['settings.language'],
  appearance: [],
  navigation: [],
  notifications: ['settings.notifications'],
  tasks: [],
  shortcuts: ['settings.shortcuts'],
  integrations: ['settings.integrations'],
  importExport: ['settings.importExport'],
  server: ['settings.server'],
  admin: ['settings.admin'],
};

/** The settings Settings offers as a choice of a few values. */
export type ChoiceField =
  'theme' | 'textScale' | 'timeFormat' | 'weekStart' | 'background' | 'noticeDuration';

export interface SettingChoice<F extends ChoiceField> {
  value: Settings[F];
  /** The i18n key of the choice's name. */
  labelKey: string;
}

/** Each choice setting's values, in the order Settings offers them, with their names. */
export const SETTING_CHOICES: { readonly [F in ChoiceField]: readonly SettingChoice<F>[] } = {
  theme: [
    { value: 'device', labelKey: 'settings.appearance.themes.device' },
    { value: 'light', labelKey: 'settings.appearance.themes.light' },
    { value: 'dark', labelKey: 'settings.appearance.themes.dark' },
  ],
  textScale: [
    { value: 0.9, labelKey: 'settings.appearance.textScales.small' },
    { value: 1, labelKey: 'settings.appearance.textScales.default' },
    { value: 1.1, labelKey: 'settings.appearance.textScales.large' },
    { value: 1.25, labelKey: 'settings.appearance.textScales.larger' },
    { value: 1.5, labelKey: 'settings.appearance.textScales.largest' },
  ],
  timeFormat: [
    { value: 'region', labelKey: 'settings.language.timeFormats.region' },
    { value: '12h', labelKey: 'settings.language.timeFormats.twelveHour' },
    { value: '24h', labelKey: 'settings.language.timeFormats.twentyFourHour' },
  ],
  weekStart: [
    { value: 'region', labelKey: 'settings.language.weekStarts.region' },
    { value: 1, labelKey: 'settings.language.weekStarts.day' },
    { value: 2, labelKey: 'settings.language.weekStarts.day' },
    { value: 3, labelKey: 'settings.language.weekStarts.day' },
    { value: 4, labelKey: 'settings.language.weekStarts.day' },
    { value: 5, labelKey: 'settings.language.weekStarts.day' },
    { value: 6, labelKey: 'settings.language.weekStarts.day' },
    { value: 7, labelKey: 'settings.language.weekStarts.day' },
  ],
  background: [
    { value: 'default', labelKey: 'settings.appearance.backgrounds.default' },
    { value: 'black', labelKey: 'settings.appearance.backgrounds.black' },
    { value: 'dark-red', labelKey: 'settings.appearance.backgrounds.darkRed' },
    { value: 'photo', labelKey: 'settings.appearance.backgrounds.photo' },
  ],
  noticeDuration: [
    { value: 'slow', labelKey: 'settings.appearance.noticeDurations.slow' },
    { value: 'medium', labelKey: 'settings.appearance.noticeDurations.medium' },
    { value: 'fast', labelKey: 'settings.appearance.noticeDurations.fast' },
  ],
};

/** The i18n key of a choice setting's value. */
export function choiceLabelKey<F extends ChoiceField>(field: F, value: Settings[F]): string {
  const choices: readonly SettingChoice<F>[] = SETTING_CHOICES[field];
  const choice = choices.find((c) => c.value === value);
  if (choice === undefined) throw new Error(`unknown-choice: ${field}`);
  return choice.labelKey;
}

/** Fills in a choice's name: its i18n key with the parameters given. */
type Translate = (key: string, params: Record<string, string>) => string;

/** The weekday ISO 1 (Monday) to 7 (Sunday), named in the locale. */
function weekdayName(day: number, locale: string): string {
  return Temporal.PlainDate.from({ year: 2024, month: 1, day }) // 2024-01-01 was a Monday
    .toLocaleString(locale, { weekday: 'long' });
}

/** The parameters of a choice's name: the first-day choices name a weekday, from Intl. */
function choiceParams(field: ChoiceField, value: unknown, locale: string): Record<string, string> {
  if (field !== 'weekStart') return {};
  const day = value === 'region' ? regionWeekStart(locale) : (value as number);
  return { day: weekdayName(day, locale) };
}

/** A choice setting's value as named in the locale. */
export function choiceText<F extends ChoiceField>(
  field: F,
  value: Settings[F],
  locale: string,
  t: Translate,
): string {
  return t(choiceLabelKey(field, value), choiceParams(field, value, locale));
}

/** A choice setting's values with their names, for a select. */
export function choiceItems<F extends ChoiceField>(
  field: F,
  locale: string,
  t: Translate,
): { value: Settings[F]; label: string }[] {
  const choices: readonly SettingChoice<F>[] = SETTING_CHOICES[field];
  return choices.map((c) => ({ value: c.value, label: choiceText(field, c.value, locale, t) }));
}

export interface SettingRowView {
  /** What the row's control shows. */
  value: unknown;
  /** Account mode: this device has its own value ("This device uses its own value"). */
  overriddenHere: boolean;
  /** This device mode: the device has no value of its own ("Same as account"). */
  followsAccount: boolean;
  /** This device mode: shown beneath when the device has its own value, with "Use account". */
  accountValue: unknown;
}

type SettingsReader = Pick<AppController, 'accountSetting' | 'deviceOverride' | 'settings'>;

/** The account's value of a setting: the default when there is none, or none this build accepts. */
function accountValueOf(field: SettingField, controller: SettingsReader): unknown {
  const stored = controller.accountSetting(field);
  if (stored !== undefined) {
    const valid = validateSetting(field, stored);
    if (valid.ok) return valid.value;
  }
  return DEFAULT_SETTINGS[field];
}

export function settingRowView(
  mode: SettingsMode,
  field: SettingField,
  controller: SettingsReader,
): SettingRowView {
  const accountValue = accountValueOf(field, controller);
  const overridden = controller.deviceOverride(field) !== undefined;
  return {
    value: mode === 'account' ? accountValue : controller.settings()[field],
    overriddenHere: overridden,
    followsAccount: !overridden,
    accountValue,
  };
}

/** The pages shown after turning `page` on or off, in the switcher's order. List always stays. */
export function withPageShown(pages: readonly Page[], page: Page, shown: boolean): Page[] {
  return PAGES.filter((p) => p === 'list' || (p === page ? shown : pages.includes(p)));
}

/** The fixed pages to choose from, for what the app opens on and for a tab: null is "Last used". */
export function fixedPageOptions(settings: Settings): (Page | null)[] {
  return [null, ...shownPages(settings)];
}

/** A fixed page as its select shows it: a hidden page as List, where it falls back. */
export function shownFixedPage(page: Page | null, settings: Settings): Page | null {
  return page === null || shownPages(settings).includes(page) ? page : 'list';
}

const BUILT_IN_PRESETS: readonly BuiltInPreset[] = ['inbox', 'today', 'upcoming', 'shared', 'all'];

/**
 * The presets to open on or put in a tab: the built-in ones, then the saved ones, the lists and
 * the tags given, then any preset in `used` that isn't among them (e.g. a list no longer on the device), so a
 * select can name it.
 */
export function presetOptions(
  saved: readonly { id: Id }[],
  lists: readonly { id: Id }[],
  tags: readonly { id: Id }[],
  used: readonly PresetId[] = [],
): PresetId[] {
  const options: PresetId[] = [
    ...BUILT_IN_PRESETS,
    ...saved.map((s) => savedPresetId(s.id)),
    ...lists.map((l) => listPresetId(l.id)),
    ...tags.map((tag) => tagPresetId(tag.id)),
  ];
  return [...options, ...new Set(used.filter((p) => !options.includes(p)))];
}

/** What the preset of a list or tag, or a saved one, is called when it isn't on this device (an i18n key). */
export function unknownPresetKey(preset: PresetId): string {
  if (isSavedPreset(preset)) return 'settings.navigation.unknownSaved';
  return tagIdOfPreset(preset) === null
    ? 'settings.navigation.unknownList'
    : 'settings.navigation.unknownTag';
}

/**
 * A preset as the start and tab selects name it: a list by its title, and the rest by an i18n key
 * with what to fill in. A tag and a saved one are named as what they are, since a list may have the
 * same title.
 */
export function presetChoiceLabel(
  preset: PresetId,
  names: PresetNames,
): { text: string } | { key: string; params: Record<string, string> } {
  const { labelKey, label } = presetLabel(preset, names);
  if (label === null) return { key: labelKey ?? unknownPresetKey(preset), params: {} };
  if (isSavedPreset(preset)) {
    return { key: 'settings.navigation.savedName', params: { name: label } };
  }
  if (tagIdOfPreset(preset) === null) return { text: label };
  return { key: 'settings.navigation.tagName', params: { name: label } };
}

/** The presets what the app opens on and the tabs use. */
export function usedPresets(settings: Pick<Settings, 'start' | 'tabs'>): PresetId[] {
  return [
    settings.start.preset,
    ...settings.tabs.flatMap((tab) => (tab.kind === 'preset' ? [tab.preset] : [])),
  ];
}

/**
 * The settings as a mode edits them: in Account mode, the effective settings with the account's
 * pages shown, start and tabs; in This device mode, the effective settings.
 */
export function settingsInMode(mode: SettingsMode, controller: SettingsReader): Settings {
  const settings = controller.settings();
  if (mode === 'device') return settings;
  return {
    ...settings,
    pagesShown: accountValueOf('pagesShown', controller) as Settings['pagesShown'],
    start: accountValueOf('start', controller) as Settings['start'],
    tabs: accountValueOf('tabs', controller) as Settings['tabs'],
  };
}

const TAB_SLOTS = 4;

/** The phone's four tab slots, empty ones (null) last. */
export function tabSlots(tabs: readonly Tab[]): (Tab | null)[] {
  return Array.from({ length: TAB_SLOTS }, (_, i) => tabs[i] ?? null);
}

/** New tabs, with slot `index` replaced (null empties it). The tabs given are left as they are. */
export function withTabSlot(tabs: readonly Tab[], index: number, tab: Tab | null): Tab[] {
  return tabSlots(tabs)
    .map((slot, i) => (i === index ? tab : slot))
    .filter((slot): slot is Tab => slot !== null);
}

/** A tab slot's choice in its select: 'none' (empty), 'search', or a preset's ID. */
export type TabSlotValue = 'none' | 'search' | PresetId;

export function tabSlotValue(slot: Tab | null): TabSlotValue {
  if (slot === null) return 'none';
  return slot.kind === 'search' ? 'search' : slot.preset;
}

/** The tab a slot holds once `value` is chosen. A preset keeps the slot's fixed page, if it had one. */
export function tabFromSlotValue(slot: Tab | null, value: TabSlotValue): Tab | null {
  if (value === 'none') return null;
  if (value === 'search') return { kind: 'search' };
  const page = slot?.kind === 'preset' ? slot.page : null;
  return { kind: 'preset', preset: value, page };
}

/** A fixed page in its select: 'last' is "Last used" (null). A select can't hold null. */
export type FixedPageValue = Page | 'last';

export function fixedPageValue(page: Page | null): FixedPageValue {
  return page ?? 'last';
}

export function fixedPageFromValue(value: FixedPageValue): Page | null {
  return value === 'last' ? null : value;
}

export interface DeviceDescription {
  /** An i18n key under `settings.device`. */
  key: string;
  params: Record<string, string>;
}

/** How a device is named, in This device mode and in history. */
export function deviceDescription(info: DeviceInfo | null): DeviceDescription {
  if (info === null) return { key: 'settings.device.unknown', params: {} };
  const { kind, ...params } = info;
  return { key: `settings.device.${kind}`, params };
}
