import type { AppController } from '@tdl/app-core';
import {
  isPresetId,
  listIdOfPreset,
  listColor,
  listPresetId,
  moveInOrder,
  openTarget,
  orderLists,
  PAGES,
  presetField,
  presetView,
  type BuiltInPreset,
  type Id,
  type List,
  type Page,
  type PresetId,
  type Settings,
  type Tab,
} from '@tdl/domain';
import {
  isAvailablePreset,
  isPlaceholderPreset,
  placeholderPath,
  PLACEHOLDERS,
  type Placeholder,
  type PlaceholderKey,
} from './placeholders.ts';
import { listIcon } from './list-icons.ts';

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
  /** A Material icon name, or for a list, its icon's SVG. */
  icon: string;
}

/** A list's entry: which list, its colour, which tints its icon, and its count of next-up tasks. */
export type ListEntry = SidebarEntry & { listId: Id; color: string; count: number };

/** An entry whose label is always translated, like the + on a section's heading. */
export type AddEntry = SidebarEntry & { labelKey: string };

export interface SidebarSections {
  presets: SidebarEntry[];
  savedFilters: SidebarEntry[];
  lists: ListEntry[];
  tags: SidebarEntry[];
  bottom: SidebarEntry[];
  /** The + on the Saved filters and Tags headings (the Lists heading's + adds a list in place). */
  add: { savedFilters: AddEntry; tags: AddEntry };
}

/** A list as search and the command palette name it (a `NavigationList` will do). */
export type ListName = Pick<NavigationList, 'id' | 'title' | 'icon' | 'color'>;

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

const ICONS: Record<string, string> = {
  inbox: 'inbox',
  today: 'today',
  upcoming: 'date_range',
  shared: 'group',
  all: 'list',
  search: 'search',
  savedFilters: 'add',
  tags: 'add',
  invitations: 'mail',
  trash: 'delete',
  editTabs: 'tab',
  settings: 'settings',
  browse: 'menu',
};

/** The icon of a preset or other entry. Lists have their own (see `navigationLists`). */
function iconOf(key: string): string {
  return ICONS[key] ?? 'tag';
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

/** What a preset's page shows: its tasks (List, for presets with a filter), or a placeholder. */
export type PresetContent =
  | { kind: 'preset'; preset: Exclude<PresetId, 'today' | 'upcoming'> }
  | { kind: 'placeholder'; placeholder: Placeholder }
  | { kind: 'not-found' };

export function presetContent(presetId: string, page: string): PresetContent {
  const route = parsePresetRoute(presetId, page);
  if (route === null) return { kind: 'not-found' };
  if (isPlaceholderPreset(route.preset)) {
    return { kind: 'placeholder', placeholder: PLACEHOLDERS[route.preset] };
  }
  if (route.page !== 'list') return { kind: 'placeholder', placeholder: PLACEHOLDERS[route.page] };
  return { kind: 'preset', preset: route.preset };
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
export function startPath(settings: Settings, lists: ReadonlyMap<Id, unknown>): string {
  const target = openTarget(settings.start, settings, (p) => isAvailablePreset(p, lists));
  return presetPath(target.preset, target.page);
}

/**
 * Where a phone tab goes. Unlike the start, Today and Upcoming open their placeholder, as in the
 * sidebar, so the default tabs don't all open Inbox; a list that's gone opens Inbox.
 */
export function tabPath(tab: Tab, settings: Settings, lists: ReadonlyMap<Id, unknown>): string {
  if (tab.kind === 'search') return SEARCH_PATH;
  const target = tabTarget(tab, settings, lists);
  return presetPath(target.preset, target.page);
}

function tabTarget(
  tab: Tab & { kind: 'preset' },
  settings: Settings,
  lists: ReadonlyMap<Id, unknown>,
): { preset: PresetId; page: Page } {
  return openTarget(tab, settings, (p) => isPlaceholderPreset(p) || isAvailablePreset(p, lists));
}

/** `startPath`, with the lists on the device when called (none before the app is ready). */
export function homePath(controller: Pick<AppController, 'settings' | 'state'>): string {
  const state = controller.state();
  const lists = state.kind === 'ready' ? state.replica.state().lists : new Map<Id, unknown>();
  return startPath(controller.settings(), lists);
}

/** A preset's name: a built-in's i18n key, or a list's title (null until the list is on the device). */
export function presetLabel(
  preset: PresetId,
  lists: ReadonlyMap<Id, { title: string }>,
): { labelKey: string | null; label: string | null } {
  const listId = listIdOfPreset(preset);
  if (listId === null) return { labelKey: `presets.${preset}`, label: null };
  return { labelKey: null, label: lists.get(listId)?.title ?? null };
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
 * The list order to save after Move up (-1) or Move down (1) among the lists as `shown`, or null
 * when the list is already first or last.
 */
export function movedListOrder(
  order: readonly Id[],
  shown: readonly { id: Id }[],
  id: Id,
  by: -1 | 1,
): Id[] | null {
  const ids = shown.map((list) => list.id);
  const to = ids.indexOf(id) + by;
  if (!ids.includes(id) || to < 0 || to >= ids.length) return null;
  return moveInOrder(order, ids, id, to);
}

function placeholderEntry(key: PlaceholderKey, labelKey: string): AddEntry {
  return {
    key,
    labelKey,
    label: null,
    path: placeholderPath(key),
    placeholder: true,
    icon: iconOf(key),
  };
}

function builtInEntry(preset: BuiltInPreset, settings: Settings): SidebarEntry {
  return {
    key: preset,
    labelKey: `presets.${preset}`,
    label: null,
    path: rememberedPath(preset, settings),
    placeholder: isPlaceholderPreset(preset),
    icon: iconOf(preset),
  };
}

/** The sidebar, top to bottom, below + Add task and Search: each section under its heading. */
export function sidebarSections(
  settings: Settings,
  lists: Iterable<NavigationList>,
): SidebarSections {
  return {
    presets: BUILT_IN_PRESETS.map((preset) => builtInEntry(preset, settings)),
    // None until plan 4 builds saved filters and tags.
    savedFilters: [],
    lists: [...lists].map(({ id, title, icon, color, count }) => {
      const preset = listPresetId(id);
      return {
        key: preset,
        labelKey: null,
        label: title,
        path: rememberedPath(preset, settings),
        placeholder: false,
        icon,
        listId: id,
        color,
        count,
      };
    }),
    tags: [],
    bottom: [
      {
        key: 'invitations',
        labelKey: 'nav.invitations',
        label: null,
        path: '/invitations',
        placeholder: false,
        icon: iconOf('invitations'),
      },
      placeholderEntry('trash', 'nav.trash'),
      {
        key: 'settings',
        labelKey: 'nav.settings',
        label: null,
        path: '/settings',
        placeholder: false,
        icon: iconOf('settings'),
      },
    ],
    add: {
      savedFilters: placeholderEntry('savedFilters', 'nav.newSavedFilter'),
      tags: placeholderEntry('tags', 'nav.newTag'),
    },
  };
}

/** Browse, the phone's sidebar: built-in presets that aren't tabs already, and Edit tabs before Settings. */
export function browseSections(
  settings: Settings,
  lists: Iterable<NavigationList>,
): SidebarSections {
  const sections = sidebarSections(settings, lists);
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
  };
  return {
    ...sections,
    presets: sections.presets.filter((entry) => !tabbed.has(entry.key as PresetId)),
    bottom: [...sections.bottom.slice(0, -1), editTabs, ...sections.bottom.slice(-1)],
  };
}

/** `browseSections`, in one list. */
export function browseEntries(settings: Settings, lists: Iterable<NavigationList>): SidebarEntry[] {
  const {
    presets,
    savedFilters,
    lists: listEntries,
    tags,
    bottom,
  } = browseSections(settings, lists);
  return [...presets, ...savedFilters, ...listEntries, ...tags, ...bottom];
}

/** The phone's tab bar: the tabs from the settings, then Browse. */
export function tabEntries(
  settings: Settings,
  lists: ReadonlyMap<Id, { title: string }>,
): SidebarEntry[] {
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
      };
    }
    // Named after the preset it opens: Inbox, for a list that's gone.
    const { preset, page } = tabTarget(tab, settings, lists);
    return {
      key,
      ...presetLabel(preset, lists),
      path: presetPath(preset, page),
      placeholder: isPlaceholderPreset(preset),
      icon: iconOf(preset),
    };
  });
  const browse: SidebarEntry = {
    key: 'browse',
    labelKey: 'nav.browse',
    label: null,
    path: '/browse',
    placeholder: false,
    icon: iconOf('browse'),
  };
  return [...tabs, browse];
}
