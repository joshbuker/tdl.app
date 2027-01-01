import type { AppController } from '@tdl/app-core';
import {
  baseOf,
  defaultViewOf,
  isChanged,
  isPresetId,
  isSavedPreset,
  listIdOfPreset,
  listColor,
  listPresetId,
  moveInOrder,
  openTarget,
  orderLists,
  PAGES,
  presetField,
  presetView,
  savedIdOfPreset,
  savedPresetId,
  tagIdOfPreset,
  tagPresetId,
  type BuiltInPreset,
  type FilterRecords,
  type Id,
  type List,
  type Page,
  type PresetId,
  type SavedPreset,
  type Settings,
  type Tab,
  type Tag,
} from '@tdl/domain';
import { isAvailablePreset, PLACEHOLDERS, type Placeholder } from './placeholders.ts';
import { listIcon, tagIcon } from './list-icons.ts';

// Where the sidebar, the phone's tabs, Browse and the home page go. The routes are
// `/presets/<preset>/<page>`, so the open preset and page live in the URL and survive resizing
// across the breakpoint, reloads and Back.

/** One place to go: a translated label (`labelKey`) or a name (`label`, e.g. a list's title). */
export interface SidebarEntry {
  key: string;
  labelKey: string | null;
  label: string | null;
  path: string;
  /** Opens a "not built yet" page. */
  placeholder: boolean;
  /** A Material icon name, or for a list or tag, its icon's SVG. */
  icon: string;
  /** Opens a preset that differs from its defaults (a saved one, from what was saved), which its entry marks. */
  changed: boolean;
}

/** A list's entry: which list, its colour, which tints its icon, and its count of next-up tasks. */
export type ListEntry = SidebarEntry & { listId: Id; color: string; count: number };

/** A tag's entry, as a list's. */
export type TagEntry = SidebarEntry & { tagId: Id; color: string; count: number };

/** A saved preset's entry: no colour or count, as the built-in presets have none. */
export type SavedEntry = SidebarEntry & { savedId: Id };

/** An entry the user made: it can be renamed, moved and deleted. */
export type OwnEntry = ListEntry | TagEntry | SavedEntry;

/** The list, tag or saved preset an entry stands for. */
export function entryId(entry: OwnEntry): Id {
  if ('listId' in entry) return entry.listId;
  return 'tagId' in entry ? entry.tagId : entry.savedId;
}

export interface SidebarSections {
  presets: SidebarEntry[];
  savedFilters: SavedEntry[];
  lists: ListEntry[];
  tags: TagEntry[];
  bottom: SidebarEntry[];
}

/** A list as search and the command palette name it (a `NavigationList` will do). */
export type ListName = Pick<NavigationList, 'id' | 'title' | 'icon' | 'color'>;

/** A tag as search and the command palette name it. */
export type TagName = Pick<NavigationTag, 'id' | 'title' | 'icon' | 'color'>;

/** A saved preset as search and the command palette name it. */
export type SavedName = { id: Id; title: string; icon: string };

export function savedNames(settings: Settings): SavedName[] {
  return savedPresetsInOrder(settings).map(({ id, title }) => ({
    id,
    title,
    icon: iconOf('saved'),
  }));
}

/** A list as the sidebar and Browse show it. */
export interface NavigationList {
  id: Id;
  title: string;
  /** Its icon's SVG, for q-icon's `name`. */
  icon: string;
  /** Its colour (chosen, or assigned from its ID). */
  color: string;
  /** How many of its tasks are next up. */
  count: number;
}

/** A tag as the sidebar and Browse show it, as a list. */
export interface NavigationTag {
  id: Id;
  title: string;
  icon: string;
  color: string;
  /** How many of the tasks on its page are next up. */
  count: number;
}

/** The lists, tags and saved presets on the device, which name their presets, give them icons and say which can open. */
export interface PresetNames {
  lists: ReadonlyMap<Id, { title: string; icon: string }>;
  tags: ReadonlyMap<Id, { title: string; icon: string }>;
  saved: ReadonlyMap<Id, Pick<SavedPreset, 'title' | 'base'>>;
}

/** The names of what is on the device: only saved presets, if anything, until it's ready (null). */
export function presetNames(
  device: Pick<PresetNames, 'lists' | 'tags'> | null,
  { saved }: Settings,
): PresetNames {
  return { lists: device?.lists ?? new Map(), tags: device?.tags ?? new Map(), saved };
}

const ICONS: Record<string, string> = {
  inbox: 'inbox',
  today: 'today',
  upcoming: 'date_range',
  shared: 'group',
  all: 'list',
  search: 'search',
  saved: 'filter_alt',
  invitations: 'mail',
  trash: 'delete',
  editTabs: 'tab',
  settings: 'settings',
  browse: 'menu',
};

/** The icon of each page, in the page switcher. */
export const PAGE_ICONS: Record<Page, string> = {
  list: 'format_list_bulleted',
  calendar: 'calendar_month',
  tree: 'account_tree',
  graph: 'hub',
};

/** The icon of a built-in preset or other entry. */
function iconOf(key: string): string {
  return ICONS[key] ?? 'tag';
}

/** A preset's icon: a list's or tag's own, else its kind's default. */
function presetIcon(preset: PresetId, names: PresetNames): string {
  if (isSavedPreset(preset)) return iconOf('saved');
  const listId = listIdOfPreset(preset);
  if (listId !== null) return listIcon(names.lists.get(listId)?.icon ?? '');
  const tagId = tagIdOfPreset(preset);
  if (tagId !== null) return tagIcon(names.tags.get(tagId)?.icon ?? '');
  return iconOf(preset);
}

/**
 * The Search tab's address: search over the page that's open (shell/dialogs.ts). Relative, so it
 * stays on the page; AppTabBar opens it with the history state of a dialog opened over the page.
 */
export const SEARCH_PATH = '?search=';

const BUILT_IN_PRESETS: readonly BuiltInPreset[] = ['inbox', 'today', 'upcoming', 'shared', 'all'];

export function presetPath(preset: PresetId, page: Page): string {
  return `/presets/${preset}/${page}`;
}

/** The preset and page a `/presets/:presetId/:page` address names, or null if it names none. */
export function parsePresetRoute(
  presetId: string,
  page: string,
): { preset: PresetId; page: Page } | null {
  if (!isPresetId(presetId) || !(PAGES as readonly string[]).includes(page)) return null;
  return { preset: presetId, page: page as Page };
}

/** What an address's parameters may hold of a preset's page. */
interface RouteParams {
  presetId?: unknown;
  page?: unknown;
}

/** The preset and page an address's parameters name, or null for any other page. */
export function presetPageOfRoute({ presetId, page }: RouteParams): {
  preset: PresetId;
  page: Page;
} | null {
  if (typeof presetId !== 'string' || typeof page !== 'string') return null;
  return parsePresetRoute(presetId, page);
}

/** The preset whose page an address's parameters name, or null for any other page. */
export function presetOfRoute(params: RouteParams): PresetId | null {
  return presetPageOfRoute(params)?.preset ?? null;
}

/** Whether an entry stands for the preset `open` (null for none), on whichever of its pages that is. */
export function isOpenEntry({ path }: Pick<SidebarEntry, 'path'>, open: PresetId | null): boolean {
  return open !== null && path.startsWith(`/presets/${open}/`);
}

/** The key of the tab that stands for the preset page that's open: one that opens that page, else the preset's first. */
export function openTab(
  tabs: readonly SidebarEntry[],
  open: { preset: PresetId; page: Page } | null,
): string | null {
  if (open === null) return null;
  const path = presetPath(open.preset, open.page);
  const tab =
    tabs.find((tab) => tab.path === path) ?? tabs.find((tab) => isOpenEntry(tab, open.preset));
  return tab?.key ?? null;
}

/** What a preset's page shows: its tasks (List and Tree), or a placeholder. */
export type PresetContent =
  | { kind: 'preset'; preset: PresetId; page: 'list' | 'tree' }
  | { kind: 'placeholder'; placeholder: Placeholder }
  | { kind: 'not-found' };

export function presetContent(presetId: string, page: string): PresetContent {
  const route = parsePresetRoute(presetId, page);
  if (route === null) return { kind: 'not-found' };
  const { preset, page: shown } = route;
  if (shown === 'list' || shown === 'tree') return { kind: 'preset', preset, page: shown };
  return { kind: 'placeholder', placeholder: PLACEHOLDERS[shown] };
}

/** The setting to write when the user switches a preset to `page`, or null if it already remembers that page. */
export function pageChange(
  settings: Settings,
  preset: PresetId,
  page: Page,
): { field: string; value: Page } | null {
  if (presetView(settings, preset).page === page) return null;
  return { field: presetField(preset, 'page'), value: page };
}

/** A preset on the page it remembers (List if that page is hidden), whether or not it's available. */
export function rememberedPath(preset: PresetId, settings: Settings): string {
  const target = openTarget({ preset, page: null }, settings, () => true);
  return presetPath(target.preset, target.page);
}

/** What the app opens on: the start setting, or Inbox if that preset can't open (see isAvailablePreset). */
export function startPath(settings: Settings, names: PresetNames): string {
  const target = openTarget(settings.start, settings, (p) => isAvailablePreset(p, names));
  return presetPath(target.preset, target.page);
}

/** Where a phone tab goes; a list, tag or saved preset that's gone opens Inbox. */
export function tabPath(tab: Tab, settings: Settings, names: PresetNames): string {
  if (tab.kind === 'search') return SEARCH_PATH;
  const target = tabTarget(tab, settings, names);
  return presetPath(target.preset, target.page);
}

function tabTarget(
  tab: Tab & { kind: 'preset' },
  settings: Settings,
  names: PresetNames,
): { preset: PresetId; page: Page } {
  return openTarget(tab, settings, (p) => isAvailablePreset(p, names));
}

/** `startPath`, with what is on the device when called (nothing before the app is ready). */
export function homePath(controller: Pick<AppController, 'settings' | 'state'>): string {
  const state = controller.state();
  const settings = controller.settings();
  const device = state.kind === 'ready' ? state.replica.state() : null;
  return startPath(settings, presetNames(device, settings));
}

/** A preset's name: a built-in's i18n key, or the title of a list, a tag or a saved one (null while it isn't on the device). */
export function presetLabel(
  preset: PresetId,
  names: PresetNames,
): { labelKey: string | null; label: string | null } {
  if (isSavedPreset(preset)) {
    const saved = names.saved.get(savedIdOfPreset(preset) ?? '');
    return { labelKey: null, label: saved?.title ?? null };
  }
  const listId = listIdOfPreset(preset);
  if (listId !== null) return { labelKey: null, label: names.lists.get(listId)?.title ?? null };
  const tagId = tagIdOfPreset(preset);
  if (tagId !== null) return { labelKey: null, label: names.tags.get(tagId)?.title ?? null };
  return { labelKey: `presets.${preset}`, label: null };
}

/**
 * The lists the sidebar and Browse show, in the user's order (the rest by title), each with its
 * count of next-up tasks (`counts`, from nextUpCountByList): all but the
 * default list, which is Inbox's, and those in `hidden` (lists the user is leaving, held for Undo).
 */
export function navigationLists(
  lists: ReadonlyMap<Id, Pick<List, 'title' | 'color' | 'icon'>>,
  defaultListId: Id,
  order: readonly Id[],
  counts: ReadonlyMap<Id, number> = new Map(),
  hidden: ReadonlySet<Id> = new Set(),
): NavigationList[] {
  const shown = [...lists.entries()]
    .filter(([id]) => id !== defaultListId && !hidden.has(id))
    .map(([id, list]) => ({
      id,
      title: list.title,
      icon: listIcon(list.icon),
      color: listColor({ id, color: list.color }),
      count: counts.get(id) ?? 0,
    }));
  return orderLists(shown, order);
}

/**
 * The tags the sidebar and Browse show, in the user's order (the rest by title), each with its
 * count of next-up tasks (`counts`, from nextUpCountByTag).
 */
export function navigationTags(
  tags: ReadonlyMap<Id, Pick<Tag, 'title' | 'color' | 'icon'>>,
  order: readonly Id[],
  counts: ReadonlyMap<Id, number>,
): NavigationTag[] {
  const shown = [...tags.entries()].map(([id, tag]) => ({
    id,
    title: tag.title,
    icon: tagIcon(tag.icon),
    color: listColor({ id, color: tag.color }),
    count: counts.get(id) ?? 0,
  }));
  return orderLists(shown, order);
}

/** The saved presets, in the user's order (the rest by title). */
export function savedPresetsInOrder({
  saved,
  savedOrder,
}: Pick<Settings, 'saved' | 'savedOrder'>): SavedPreset[] {
  return orderLists([...saved.values()], savedOrder);
}

/**
 * The order to save after Move up (-1) or Move down (1) among those as `shown`, or
 * null when it is already first or last.
 */
export function movedListOrder(
  order: readonly Id[],
  shown: readonly { id: Id }[],
  id: Id,
  by: -1 | 1,
): Id[] | null {
  const ids = shown.map((entry) => entry.id);
  const to = ids.indexOf(id) + by;
  if (!ids.includes(id) || to < 0 || to >= ids.length) return null;
  return moveInOrder(order, ids, id, to);
}

/** Which of the entries shown, `ids`, has focus once `id` is deleted: the next, else the one before; null for none. */
export function entryAfterDeleting(ids: readonly Id[], id: Id): Id | null {
  const index = ids.indexOf(id);
  if (index === -1) return null;
  return ids[index + 1] ?? ids[index - 1] ?? null;
}

/** Whether a preset differs from its defaults, or a saved one from what was saved. */
function presetChanged(preset: PresetId, settings: Settings, records: FilterRecords): boolean {
  const base = baseOf(settings, preset);
  if (base === null) return false;
  return isChanged(base, presetView(settings, preset), defaultViewOf(settings, preset), records);
}

function builtInEntry(
  preset: BuiltInPreset,
  settings: Settings,
  records: FilterRecords,
): SidebarEntry {
  return {
    key: preset,
    labelKey: `presets.${preset}`,
    label: null,
    path: rememberedPath(preset, settings),
    placeholder: false,
    icon: iconOf(preset),
    changed: presetChanged(preset, settings, records),
  };
}

/** What a list's and a tag's entry have in common: its name, look and count, on its remembered page. */
function recordEntry(
  preset: PresetId,
  record: NavigationList | NavigationTag,
  settings: Settings,
  records: FilterRecords,
) {
  return {
    key: preset,
    labelKey: null,
    label: record.title,
    path: rememberedPath(preset, settings),
    placeholder: false,
    icon: record.icon,
    changed: presetChanged(preset, settings, records),
    color: record.color,
    count: record.count,
  };
}

/**
 * The sidebar, top to bottom, below + Add task and Search: each section under its heading.
 * `records` are every list and tag on the device (`lists` leaves some out), which say whether a
 * preset's filters count.
 */
export function sidebarSections(
  settings: Settings,
  lists: Iterable<NavigationList>,
  tags: Iterable<NavigationTag>,
  records: FilterRecords,
): SidebarSections {
  return {
    presets: BUILT_IN_PRESETS.map((preset) => builtInEntry(preset, settings, records)),
    savedFilters: savedPresetsInOrder(settings).map((saved) => {
      const preset = savedPresetId(saved.id);
      return {
        key: preset,
        labelKey: null,
        label: saved.title,
        path: rememberedPath(preset, settings),
        placeholder: false,
        icon: iconOf('saved'),
        changed: presetChanged(preset, settings, records),
        savedId: saved.id,
      };
    }),
    lists: [...lists].map((list) => ({
      ...recordEntry(listPresetId(list.id), list, settings, records),
      listId: list.id,
    })),
    tags: [...tags].map((tag) => ({
      ...recordEntry(tagPresetId(tag.id), tag, settings, records),
      tagId: tag.id,
    })),
    bottom: [
      {
        key: 'invitations',
        labelKey: 'nav.invitations',
        label: null,
        path: '/invitations',
        placeholder: false,
        icon: iconOf('invitations'),
        changed: false,
      },
      {
        key: 'trash',
        labelKey: 'nav.trash',
        label: null,
        path: '/trash',
        placeholder: false,
        icon: iconOf('trash'),
        changed: false,
      },
      {
        key: 'settings',
        labelKey: 'nav.settings',
        label: null,
        path: '/settings',
        placeholder: false,
        icon: iconOf('settings'),
        changed: false,
      },
    ],
  };
}

/** Browse, the phone's sidebar: built-in presets that aren't tabs already, and Edit tabs before Settings. */
export function browseSections(
  settings: Settings,
  lists: Iterable<NavigationList>,
  tags: Iterable<NavigationTag>,
  records: FilterRecords,
): SidebarSections {
  const sections = sidebarSections(settings, lists, tags, records);
  const tabbed = new Set(
    settings.tabs.flatMap((tab) => (tab.kind === 'preset' ? [tab.preset] : [])),
  );
  const editTabs: SidebarEntry = {
    key: 'editTabs',
    labelKey: 'nav.editTabs',
    label: null,
    path: '/settings/navigation',
    placeholder: false,
    icon: iconOf('editTabs'),
    changed: false,
  };
  return {
    ...sections,
    presets: sections.presets.filter((entry) => !tabbed.has(entry.key as PresetId)),
    bottom: [...sections.bottom.slice(0, -1), editTabs, ...sections.bottom.slice(-1)],
  };
}

/** `browseSections`, in one list. */
export function browseEntries(
  settings: Settings,
  lists: Iterable<NavigationList>,
  tags: Iterable<NavigationTag>,
  records: FilterRecords,
): SidebarEntry[] {
  const {
    presets,
    savedFilters,
    lists: listEntries,
    tags: tagEntries,
    bottom,
  } = browseSections(settings, lists, tags, records);
  return [...presets, ...savedFilters, ...listEntries, ...tagEntries, ...bottom];
}

/** The phone's tab bar: the tabs from the settings, then Browse. */
export function tabEntries(settings: Settings, names: PresetNames): SidebarEntry[] {
  const tabs = settings.tabs.map((tab, index): SidebarEntry => {
    // Two tabs may open the same preset (on different pages), so keys carry the position.
    const key = `tab-${String(index)}`;
    if (tab.kind === 'search') {
      return {
        key,
        labelKey: 'nav.search',
        label: null,
        path: SEARCH_PATH,
        placeholder: false,
        icon: iconOf('search'),
        changed: false,
      };
    }
    // Named after the preset it opens: Inbox, for a list, tag or saved preset that's gone.
    const { preset, page } = tabTarget(tab, settings, names);
    return {
      key,
      ...presetLabel(preset, names),
      path: presetPath(preset, page),
      placeholder: false,
      icon: presetIcon(preset, names),
      changed: presetChanged(preset, settings, names),
    };
  });
  const browse: SidebarEntry = {
    key: 'browse',
    labelKey: 'nav.browse',
    label: null,
    path: '/browse',
    placeholder: false,
    icon: iconOf('browse'),
    changed: false,
  };
  return [...tabs, browse];
}
