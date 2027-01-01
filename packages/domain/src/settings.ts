import type { Id } from './model.ts';
import { canonicalTimeZone, isTimeZone, isZoneNameForm, parseDuration } from './dates.ts';
import { isFilterIds, isObject, parseFilterGroup, type FilterGroup } from './filter-group.ts';
import { isId, isIdList } from './ids.ts';
import { LIST_PREFIX, SAVED_PREFIX, TAG_PREFIX } from './preset-prefixes.ts';
import { exceedsLength, validateListInput, type FieldError, type Validated } from './validation.ts';

export const PAGES = ['list', 'calendar', 'tree', 'graph'] as const;
export type Page = (typeof PAGES)[number];
export type BuiltInPreset = 'inbox' | 'today' | 'upcoming' | 'shared' | 'all';
/** A preset that isn't a saved one: what a saved one is made from. */
export type BasePreset = BuiltInPreset | `list-${Id}` | `tag-${Id}`;
export type PresetId = BasePreset | `saved-${Id}`;
export type Tab = { kind: 'preset'; preset: PresetId; page: Page | null } | { kind: 'search' };
/** Which tags a preset's tasks must have: any, all or none of these, or no tags at all. */
export type TagFilter = { mode: 'any' | 'all' | 'none'; tagIds: Id[] } | { mode: 'untagged' };
export const DEADLINE_FILTERS = ['overdue', 'today', 'week', 'any', 'none'] as const;
export type DeadlineFilter = (typeof DEADLINE_FILTERS)[number];
/** A preset's quick filters (Filtering and sorting). Each is stored on its own, with "off" as its default. */
export interface PresetFilters {
  /** Tasks in any of these lists; empty is off. */
  filterLists: Id[];
  filterTags: TagFilter | null;
  filterDeadline: DeadlineFilter | null;
  /** Tasks that take this long or less, as tasks store a duration (`PT15M`). */
  filterFits: string | null;
  /** Whether a task must pass all of the filters that are on, or any one of them. */
  filterMatch: 'all' | 'any';
}
/** What a preset can be sorted by (Filtering and sorting), in the menu's order. */
export const SORT_KEYS = [
  'dependency',
  'highPriority',
  'effectiveDeadline',
  'blocksDirectly',
  'blocksTotal',
  'title',
  'schedule',
  'deadline',
  'prioritizeDate',
  'createdAt',
  'completedAt',
] as const;
export type SortKey = (typeof SORT_KEYS)[number];
/** For `highPriority` and the two counts, `desc` is flagged or most first. `dependency` has only `asc`. */
export interface Sort {
  by: SortKey;
  direction: 'asc' | 'desc';
}
export interface PresetView extends PresetFilters {
  page: Page;
  showCompleted: boolean;
  showBlocked: boolean;
  /** Whether tasks scheduled later than the page's range show (Filtering and sorting). */
  showLater: boolean;
  /** Nested conditions in place of the quick filters, which are ignored while it is on, Next up included; null is off. Stored as a whole. */
  filterAdvanced: FilterGroup | null;
  /** Each breaks the ties of those before it. Stored as a whole, since their order is what they mean. */
  sorts: Sort[];
}

/** Filters and sorts kept under a name (Filtering and sorting): the tasks of its base, narrowed by its view. */
export interface SavedPreset {
  id: Id;
  title: string;
  base: BasePreset;
  /** What was saved: its default, until it is saved again. */
  view: PresetView;
}

export interface Settings {
  /** Always contains 'list'. */
  pagesShown: Page[];
  start: { preset: PresetId; page: Page | null };
  /** 0 to 4 tabs; Browse is implicit and always last. */
  tabs: Tab[];
  theme: 'device' | 'light' | 'dark';
  textScale: 0.9 | 1 | 1.1 | 1.25 | 1.5;
  timeFormat: 'region' | '12h' | '24h';
  background: 'default' | 'black' | 'dark-red' | 'photo';
  noticeDuration: 'slow' | 'medium' | 'fast';
  sounds: boolean;
  /** The user's order of their lists, as list IDs; lists not in it come after, by title. */
  listOrder: Id[];
  /** The user's order of their tags, as `listOrder` is of lists. */
  tagOrder: Id[];
  /** The user's order of their saved presets, as `listOrder` is of lists. */
  savedOrder: Id[];
  /** Whether the create dialog stays open after a task is added. */
  keepCreateOpen: boolean;
  /** Whether dates, lists, tags and other details typed in a title are recognized (Natural-language entry). */
  recognizeInTitles: boolean;
  /** Whether a task listed in several places in Tree expands and folds in all of them at once (Tree view). */
  expandEverywhere: boolean;
  /** The account's time zone, which decides what "today" is. Never overridden on a device. */
  timeZone: string;
  /** The first day of the week: 'region' follows the device's region, or an ISO weekday (1 = Monday). */
  weekStart: 'region' | 1 | 2 | 3 | 4 | 5 | 6 | 7;
  /** Whether a task's Activity section shows its changes (Task history). */
  showChanges: boolean;
  /** Keyed by PresetId; each property of a view is stored as the field `preset.<PresetId>.<property>`. */
  presets: Record<string, PresetView>;
  /** The saved presets that are there, stored as the fields `saved.<id>.<property>`. Never overridden on a device. */
  saved: ReadonlyMap<Id, SavedPreset>;
}

/** A plain JSON value (the domain does not depend on @tdl/sync). */
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

/** Freezes a value and everything inside it, so shared defaults can't be changed by a caller. */
function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

export const DEFAULT_PRESET_VIEW: PresetView = deepFreeze({
  page: 'list',
  showCompleted: false,
  showBlocked: true,
  showLater: true,
  filterLists: [],
  filterTags: null,
  filterDeadline: null,
  filterFits: null,
  filterMatch: 'all',
  filterAdvanced: null,
  sorts: [],
});

/** Today starts with the most urgent task. */
const TODAY_VIEW: PresetView = deepFreeze({
  ...DEFAULT_PRESET_VIEW,
  showBlocked: false,
  sorts: [
    { by: 'highPriority', direction: 'desc' },
    { by: 'effectiveDeadline', direction: 'asc' },
    { by: 'blocksTotal', direction: 'desc' },
  ],
});

/** Whether a preset offers the "tasks scheduled later" toggle: Today and Upcoming show only tasks due by today or later, so there is nothing to defer. */
export function offersShowLater(preset: BasePreset): boolean {
  return preset !== 'today' && preset !== 'upcoming';
}

/** The view of a preset that isn't a saved one before the user changes it: Today hides blocked tasks and is sorted, the others show them as they were added. */
export function defaultPresetView(preset: BasePreset): PresetView {
  return preset === 'today' ? TODAY_VIEW : DEFAULT_PRESET_VIEW;
}

/** Whether a preset is a saved one; any other is what a saved one can be made from. */
export function isSavedPreset(preset: PresetId): preset is `saved-${Id}` {
  return preset.startsWith(SAVED_PREFIX);
}

/** The ID of a saved preset, or null for any other preset. */
export function savedIdOfPreset(preset: PresetId): Id | null {
  return isSavedPreset(preset) ? preset.slice(SAVED_PREFIX.length) : null;
}

/** A preset's view before the user changes it; a saved one's is what was saved. */
export function defaultViewOf({ saved }: Pick<Settings, 'saved'>, preset: PresetId): PresetView {
  if (!isSavedPreset(preset)) return defaultPresetView(preset);
  return saved.get(savedIdOfPreset(preset) ?? '')?.view ?? DEFAULT_PRESET_VIEW;
}

const DESCENDING_FIRST: readonly SortKey[] = ['highPriority', 'blocksDirectly', 'blocksTotal', 'completedAt'];

/** The direction a sort starts with: most, flagged and newest completed first; the rest ascending. */
export function defaultDirection(by: SortKey): Sort['direction'] {
  return DESCENDING_FIRST.includes(by) ? 'desc' : 'asc';
}

/** Settings that are always the account's: a device can't override them. Device fields and saved presets are too (see `isAccountOnly`). */
export const ACCOUNT_ONLY_SETTINGS: readonly string[] = ['timeZone'];

/** What a device is, which its user's own history entries name it by. Not a finished text, so it can be translated. */
export type DeviceInfo = { kind: 'android' } | { kind: 'desktop'; os: string } | { kind: 'browser'; browser: string; os: string };

export const DEFAULT_SETTINGS: Settings = deepFreeze({
  pagesShown: [...PAGES],
  start: { preset: 'today', page: null },
  tabs: [
    { kind: 'preset', preset: 'today', page: null },
    { kind: 'preset', preset: 'inbox', page: null },
    { kind: 'preset', preset: 'upcoming', page: null },
    { kind: 'search' },
  ],
  theme: 'device',
  textScale: 1,
  timeFormat: 'region',
  background: 'default',
  noticeDuration: 'slow',
  sounds: true,
  listOrder: [],
  tagOrder: [],
  savedOrder: [],
  keepCreateOpen: true,
  recognizeInTitles: true,
  expandEverywhere: false,
  timeZone: 'UTC',
  weekStart: 'region',
  showChanges: false,
  presets: {},
  saved: new Map(),
});

const BUILT_IN_PRESETS: readonly string[] = ['inbox', 'today', 'upcoming', 'shared', 'all'];
const MAX_TABS = 4;
const DEVICE_PREFIX = 'device.';
const MAX_DEVICE_TEXT_LENGTH = 60;
const PRESET_FIELD = /^preset\.(.+)\.([^.]+)$/;
const SAVED_FIELD = /^saved\.([^.]+)\.([^.]+)$/;

type Parsed = { ok: true; value: JsonValue } | { ok: false };
const good = (value: JsonValue): Parsed => ({ ok: true, value });
const bad: Parsed = { ok: false };

const isPage = (v: unknown): v is Page => PAGES.includes(v as Page);
const RECORD_PRESET_PREFIXES = [LIST_PREFIX, TAG_PREFIX];

const isPrefixedId = (v: string, prefix: string): boolean => v.startsWith(prefix) && isId(v.slice(prefix.length));

/** Whether `v` names a preset that isn't a saved one: a built-in one, or `list-` and a list's ID, or `tag-` and a tag's. */
const isBasePreset = (v: unknown): v is BasePreset =>
  typeof v === 'string' && (BUILT_IN_PRESETS.includes(v) || RECORD_PRESET_PREFIXES.some((prefix) => isPrefixedId(v, prefix)));

/** Whether `v` names a preset: one that isn't saved, or `saved-` and a saved one's ID. */
export const isPresetId = (v: unknown): v is PresetId => isBasePreset(v) || (typeof v === 'string' && isPrefixedId(v, SAVED_PREFIX));

const oneOf = (options: readonly (string | number)[]) => (v: unknown): Parsed =>
  options.includes(v as string | number) ? good(v as string | number) : bad;

const parseBoolean = (v: unknown): Parsed => (typeof v === 'boolean' ? good(v) : bad);
const parseTimeZone = (v: unknown): Parsed => (isTimeZone(v) ? good(canonicalTimeZone(v)) : bad);
const parsePage = (v: unknown): Parsed => (isPage(v) ? good(v) : bad);

function parsePagesShown(v: unknown): Parsed {
  if (!Array.isArray(v) || !v.every(isPage) || new Set(v).size !== v.length || !v.includes('list')) return bad;
  return good(PAGES.filter((p) => v.includes(p)));
}

const parseIdOrder = (v: unknown): Parsed => (isIdList(v) ? good(v) : bad);
const parseFilterIds = (v: unknown): Parsed => (isFilterIds(v) ? good(v) : bad);

function parseFilterTags(v: unknown): Parsed {
  if (v === null) return good(v);
  if (!isObject(v)) return bad;
  const keys = Object.keys(v).length;
  if (v.mode === 'untagged') return keys === 1 ? good({ mode: v.mode }) : bad;
  if (keys !== 2 || !(v.mode === 'any' || v.mode === 'all' || v.mode === 'none')) return bad;
  const tagIds = parseFilterIds(v.tagIds);
  return tagIds.ok && (v.tagIds as Id[]).length > 0 ? good({ mode: v.mode, tagIds: tagIds.value }) : bad;
}

const parseFilterDeadline = (v: unknown): Parsed => (v === null ? good(v) : oneOf(DEADLINE_FILTERS)(v));
const parseFilterFits = (v: unknown): Parsed => (v === null || (typeof v === 'string' && parseDuration(v) !== null) ? good(v) : bad);

function parseFilterAdvanced(v: unknown): Parsed {
  if (v === null) return good(v);
  const group = parseFilterGroup(v);
  // Made of plain JSON values, which TypeScript doesn't take an interface for.
  return group === null ? bad : good(group as unknown as JsonValue);
}

/** A `Sort` as a type rather than an interface, which TypeScript doesn't take for a JSON value. */
type SortJson = Pick<Sort, keyof Sort>;

function parseSort(v: unknown): SortJson | null {
  if (!isObject(v) || Object.keys(v).length !== 2 || !SORT_KEYS.includes(v.by as SortKey)) return null;
  const by = v.by as SortKey;
  if (v.direction === 'asc') return { by, direction: 'asc' };
  // Dependency order can't be turned round.
  return v.direction === 'desc' && by !== 'dependency' ? { by, direction: 'desc' } : null;
}

function parseSorts(v: unknown): Parsed {
  if (!Array.isArray(v)) return bad;
  const sorts: SortJson[] = [];
  for (const item of v) {
    const sort = parseSort(item);
    if (sort === null || sorts.some(({ by }) => by === sort.by)) return bad;
    sorts.push(sort);
  }
  return good(sorts);
}

function parseChoice(v: unknown): Parsed {
  if (!isObject(v) || !isPresetId(v.preset) || !(v.page === null || isPage(v.page))) return bad;
  return good({ preset: v.preset, page: v.page });
}

function parseTab(v: unknown): Parsed {
  if (isObject(v) && v.kind === 'search') return good({ kind: 'search' });
  if (isObject(v) && v.kind === 'preset') {
    const choice = parseChoice(v);
    return choice.ok ? good({ kind: 'preset', ...(choice.value as object) }) : bad;
  }
  return bad;
}

function parseTabs(v: unknown): Parsed {
  if (!Array.isArray(v) || v.length > MAX_TABS) return bad;
  const tabs: JsonValue[] = [];
  for (const item of v) {
    const tab = parseTab(item);
    if (!tab.ok) return bad;
    tabs.push(tab.value);
  }
  return good(tabs);
}

/** The properties each kind of device has beside its kind, all text. */
const DEVICE_PROPERTIES: Record<DeviceInfo['kind'], readonly string[]> = {
  android: [],
  desktop: ['os'],
  browser: ['browser', 'os'],
};

const isDeviceText = (v: unknown): v is string => typeof v === 'string' && v !== '' && !exceedsLength(v, MAX_DEVICE_TEXT_LENGTH);

function parseDeviceInfo(v: unknown): Parsed {
  if (!isObject(v) || typeof v.kind !== 'string' || !Object.hasOwn(DEVICE_PROPERTIES, v.kind)) return bad;
  const properties = DEVICE_PROPERTIES[v.kind as DeviceInfo['kind']];
  if (Object.keys(v).length !== properties.length + 1) return bad;
  const info: { [key: string]: JsonValue } = { kind: v.kind };
  for (const property of properties) {
    const text = v[property];
    if (!isDeviceText(text)) return bad;
    info[property] = text;
  }
  return good(info);
}

const SIMPLE_FIELDS: Record<Exclude<keyof Settings, 'presets' | 'saved'>, (v: unknown) => Parsed> = {
  pagesShown: parsePagesShown,
  start: parseChoice,
  tabs: parseTabs,
  theme: oneOf(['device', 'light', 'dark']),
  textScale: oneOf([0.9, 1, 1.1, 1.25, 1.5]),
  timeFormat: oneOf(['region', '12h', '24h']),
  background: oneOf(['default', 'black', 'dark-red', 'photo']),
  noticeDuration: oneOf(['slow', 'medium', 'fast']),
  sounds: parseBoolean,
  listOrder: parseIdOrder,
  tagOrder: parseIdOrder,
  savedOrder: parseIdOrder,
  keepCreateOpen: parseBoolean,
  recognizeInTitles: parseBoolean,
  expandEverywhere: parseBoolean,
  timeZone: parseTimeZone,
  weekStart: oneOf(['region', 1, 2, 3, 4, 5, 6, 7]),
  showChanges: parseBoolean,
};

const PRESET_PROPERTIES: Record<keyof PresetView, (v: unknown) => Parsed> = {
  page: parsePage,
  showCompleted: parseBoolean,
  showBlocked: parseBoolean,
  showLater: parseBoolean,
  filterLists: parseFilterIds,
  filterTags: parseFilterTags,
  filterDeadline: parseFilterDeadline,
  filterFits: parseFilterFits,
  filterMatch: oneOf(['all', 'any']),
  filterAdvanced: parseFilterAdvanced,
  sorts: parseSorts,
};

function parseSavedTitle(v: unknown): Parsed {
  const valid = typeof v === 'string' ? validateListInput({ title: v }) : null;
  return valid?.ok === true ? good(valid.value.title) : bad;
}

/** Each property on its own: one that is unknown or invalid is left out, so an older app can read what a newer one saved. */
function parseSavedView(v: unknown): Parsed {
  if (!isObject(v)) return bad;
  const view: { [key: string]: JsonValue } = {};
  for (const [property, parse] of Object.entries(PRESET_PROPERTIES)) {
    const parsed = Object.hasOwn(v, property) ? parse(v[property]) : bad;
    if (parsed.ok) view[property] = parsed.value;
  }
  return good(view);
}

const SAVED_PROPERTIES = {
  title: parseSavedTitle,
  // Not another saved one, which could be deleted, or be made from this one.
  base: (v: unknown): Parsed => (isBasePreset(v) ? good(v) : bad),
  view: parseSavedView,
  // A field of its own, so that a rename made offline can't bring a deleted one back.
  deleted: parseBoolean,
};

export type SavedPresetField = keyof typeof SAVED_PROPERTIES;

function isSimpleField(field: string): field is keyof typeof SIMPLE_FIELDS {
  return Object.hasOwn(SIMPLE_FIELDS, field);
}

/** The stored field of one of a preset's properties: `preset.<PresetId>.<property>`. */
export function presetField(preset: PresetId, property: keyof PresetView): string {
  return `preset.${preset}.${property}`;
}

/** Splits `preset.<PresetId>.<property>`, or returns null if the field is not a known preset field. */
function parsePresetField(field: string): { preset: PresetId; property: keyof PresetView } | null {
  const match = PRESET_FIELD.exec(field);
  const preset = match?.[1];
  const property = match?.[2];
  if (!isPresetId(preset) || property === undefined || !Object.hasOwn(PRESET_PROPERTIES, property)) return null;
  return { preset, property: property as keyof PresetView };
}

/** The stored field of one of a saved preset's properties: `saved.<id>.<property>`. */
export function savedField(id: Id, property: SavedPresetField): string {
  return `saved.${id}.${property}`;
}

/** Splits `saved.<id>.<property>`, or returns null if the field is not a known field of a saved preset. */
function parseSavedField(field: string): { id: Id; property: SavedPresetField } | null {
  const match = SAVED_FIELD.exec(field);
  const id = match?.[1];
  const property = match?.[2];
  if (!isId(id) || property === undefined || !Object.hasOwn(SAVED_PROPERTIES, property)) return null;
  return { id, property: property as SavedPresetField };
}

/** The stored field of what a device is: `device.<deviceId>`. Each device writes only its own. */
export const deviceField = (deviceId: Id): string => `${DEVICE_PREFIX}${deviceId}`;

/** The device ID in `device.<deviceId>`, or null if the field is not a device field. */
function parseDeviceField(field: string): Id | null {
  const deviceId = field.slice(DEVICE_PREFIX.length);
  return field.startsWith(DEVICE_PREFIX) && isId(deviceId) ? deviceId : null;
}

/** What each of the account's devices is, by device ID; malformed ones are left out. */
export function deviceInfos(account: ReadonlyMap<string, unknown>): Map<Id, DeviceInfo> {
  const infos = new Map<Id, DeviceInfo>();
  for (const [field, value] of account) {
    const deviceId = parseDeviceField(field);
    if (deviceId === null) continue;
    const valid = validateSetting(field, value);
    if (valid.ok) infos.set(deviceId, valid.value as DeviceInfo);
  }
  return infos;
}

/** Whether a setting is always the account's, so a device can't override it. */
export function isAccountOnly(field: string): boolean {
  return ACCOUNT_ONLY_SETTINGS.includes(field) || parseDeviceField(field) !== null || parseSavedField(field) !== null;
}

const failWith = (field: string, code: FieldError['code']): Validated<JsonValue> => ({ ok: false, errors: [{ field, code }] });

/** Validates one setting field and returns its normalized value. */
export function validateSetting(field: string, value: unknown): Validated<JsonValue> {
  let parse: ((v: unknown) => Parsed) | undefined;
  if (isSimpleField(field)) parse = SIMPLE_FIELDS[field];
  else if (parseDeviceField(field) !== null) parse = parseDeviceInfo;
  else {
    const preset = parsePresetField(field);
    const saved = parseSavedField(field);
    if (preset) parse = PRESET_PROPERTIES[preset.property];
    else if (saved) parse = SAVED_PROPERTIES[saved.property];
  }
  if (!parse) return failWith(field, 'unknown-field');
  const parsed = parse(value);
  return parsed.ok ? { ok: true, value: parsed.value } : failWith(field, 'invalid');
}

function firstValid(field: string, ...sources: ReadonlyMap<string, unknown>[]): { found: true; value: JsonValue } | { found: false } {
  for (const source of sources) {
    if (!source.has(field)) continue;
    const result = validateSetting(field, source.get(field));
    if (result.ok) return { found: true, value: result.value };
  }
  return { found: false };
}

/**
 * The account's time zone as this device reads it, from the raw stored value. A zone spelled like a
 * name but unknown here (this device's time zone data is older) gives the device's zone and
 * `unknown`; no usable value gives UTC. The account's value itself is never changed.
 */
export function resolveTimeZone(raw: unknown, deviceZone: string): { zone: string; unknown: boolean } {
  const valid = validateSetting('timeZone', raw);
  if (valid.ok) return { zone: valid.value as string, unknown: false };
  return isZoneNameForm(raw) ? { zone: deviceZone, unknown: true } : { zone: DEFAULT_SETTINGS.timeZone, unknown: false };
}

/** The account's saved presets that are there: with a title and a base, and not deleted, whatever was stored after that. */
function savedPresets(account: ReadonlyMap<string, unknown>): Map<Id, SavedPreset> {
  const saved = new Map<Id, SavedPreset>();
  for (const field of account.keys()) {
    const parsed = parseSavedField(field);
    if (parsed?.property !== 'title') continue;
    const { id } = parsed;
    const read = (property: SavedPresetField): JsonValue => {
      const found = firstValid(savedField(id, property), account);
      return found.found ? found.value : null;
    };
    const title = read('title') as string | null;
    const base = read('base') as BasePreset | null;
    if (title === null || base === null || read('deleted') === true) continue;
    saved.set(id, { id, title, base, view: { ...defaultPresetView(base), ...(read('view') as Partial<PresetView> | null) } });
  }
  return saved;
}

/** Combines stored settings: the device override first, then the account value, then the default, one field at a time. */
export function resolveSettings(account: ReadonlyMap<string, unknown>, overrides: ReadonlyMap<string, unknown>): Settings {
  const resolved: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const field of Object.keys(SIMPLE_FIELDS)) {
    const found = isAccountOnly(field) ? firstValid(field, account) : firstValid(field, overrides, account);
    if (found.found) resolved[field] = found.value;
  }
  const saved = savedPresets(account);
  const presets: Record<string, PresetView> = {};
  const presetFields = new Set([...overrides.keys(), ...account.keys()].filter((f) => parsePresetField(f) !== null));
  for (const field of presetFields) {
    const found = firstValid(field, overrides, account);
    const parsed = parsePresetField(field);
    if (!found.found || !parsed) continue;
    presets[parsed.preset] = { ...(presets[parsed.preset] ?? defaultViewOf({ saved }, parsed.preset)), [parsed.property]: found.value };
  }
  return { ...(resolved as unknown as Settings), presets, saved };
}

export function presetView(settings: Settings, preset: PresetId): PresetView {
  return settings.presets[preset] ?? defaultViewOf(settings, preset);
}

const NOTICE_DURATION_MS = { slow: 4500, medium: 3000, fast: 1500 } as const;

/** How long an Undo notice shows, in milliseconds (Personalization). */
export function noticeDurationMs(d: Settings['noticeDuration']): 4500 | 3000 | 1500 {
  return NOTICE_DURATION_MS[d];
}

export function shownPages(settings: Settings): Page[] {
  return PAGES.filter((p) => settings.pagesShown.includes(p));
}

/** Where a tab, the start setting or a link opens: an unavailable preset falls back to Inbox, a hidden page to List. */
export function openTarget(
  choice: { preset: PresetId; page: Page | null },
  settings: Settings,
  available: (preset: PresetId) => boolean,
): { preset: PresetId; page: Page } {
  const preset = available(choice.preset) ? choice.preset : 'inbox';
  const page = choice.page ?? presetView(settings, preset).page;
  return { preset, page: shownPages(settings).includes(page) ? page : 'list' };
}
