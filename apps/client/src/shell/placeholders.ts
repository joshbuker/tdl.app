import { listIdOfPreset, type Id, type PresetId } from '@tdl/domain';

// Every feature that has a place in the app but isn't built yet, in one list, so they can be
// counted and none is forgotten: a v1 release has none left. Used, each opens PlaceholderPage (or
// a disabled row, in Settings), which says which plan builds it.

export type PlaceholderKey =
  | 'today'
  | 'upcoming'
  | 'calendar'
  | 'tree'
  | 'graph'
  | 'search'
  | 'addTask'
  | 'savedFilters'
  | 'tags'
  | 'trash'
  | 'deleteList'
  | 'deleteTask'
  | 'showInGraph'
  | 'subtasks'
  | 'comments'
  | 'notifications'
  | 'quickFilters'
  | 'sort'
  | 'settings.account.profile'
  | 'settings.account.password'
  | 'settings.account.twoStep'
  | 'settings.account.delete'
  | 'settings.language'
  | 'settings.timeZone'
  | 'settings.notifications'
  | 'settings.tasks'
  | 'settings.shortcuts'
  | 'settings.integrations'
  | 'settings.importExport'
  | 'settings.server'
  | 'settings.admin';

export interface Placeholder {
  /** What it stands for: an i18n key. */
  labelKey: string;
  /** The plan that builds it, e.g. '1b', '2', '5' (docs/superpowers/specs/2026-12-15-v1-build-order-design.md). */
  plan: string;
}

export const PLACEHOLDERS: Record<PlaceholderKey, Placeholder> = {
  today: { labelKey: 'presets.today', plan: '2' },
  upcoming: { labelKey: 'presets.upcoming', plan: '2' },
  calendar: { labelKey: 'pages.calendar', plan: '5' },
  tree: { labelKey: 'pages.tree', plan: '5' },
  graph: { labelKey: 'pages.graph', plan: '5' },
  search: { labelKey: 'nav.search', plan: '1b' },
  addTask: { labelKey: 'nav.addTask', plan: '1b' },
  savedFilters: { labelKey: 'nav.savedFilters', plan: '4' },
  tags: { labelKey: 'nav.tags', plan: '4' },
  trash: { labelKey: 'nav.trash', plan: '3' },
  deleteList: { labelKey: 'placeholders.deleteList', plan: '3' },
  deleteTask: { labelKey: 'placeholders.deleteTask', plan: '3' },
  showInGraph: { labelKey: 'placeholders.showInGraph', plan: '5' },
  subtasks: { labelKey: 'placeholders.subtasks', plan: '3' },
  comments: { labelKey: 'placeholders.comments', plan: '7' },
  notifications: { labelKey: 'nav.notifications', plan: '6' },
  quickFilters: { labelKey: 'placeholders.quickFilters', plan: '4' },
  sort: { labelKey: 'nav.sort', plan: '4' },
  'settings.account.profile': { labelKey: 'placeholders.settings.account.profile', plan: '8' },
  'settings.account.password': { labelKey: 'placeholders.settings.account.password', plan: '8' },
  'settings.account.twoStep': { labelKey: 'placeholders.settings.account.twoStep', plan: '8' },
  'settings.account.delete': { labelKey: 'placeholders.settings.account.delete', plan: '9' },
  'settings.language': { labelKey: 'placeholders.settings.language', plan: '8' },
  'settings.timeZone': { labelKey: 'placeholders.settings.timeZone', plan: '2' },
  'settings.notifications': { labelKey: 'placeholders.settings.notifications', plan: '6' },
  'settings.tasks': { labelKey: 'placeholders.settings.tasks', plan: '6' },
  'settings.shortcuts': { labelKey: 'placeholders.settings.shortcuts', plan: '9' },
  'settings.integrations': { labelKey: 'placeholders.settings.integrations', plan: '9' },
  'settings.importExport': { labelKey: 'placeholders.settings.importExport', plan: '9' },
  'settings.server': { labelKey: 'placeholders.settings.server', plan: '8' },
  'settings.admin': { labelKey: 'placeholders.settings.admin', plan: '8' },
};

/** The quick filters' chips, as in the navigation wireframe; each opens the quickFilters placeholder. */
export const QUICK_FILTER_CHIPS: readonly { key: string; labelKey: string; icon: string | null }[] =
  [
    { key: 'list', labelKey: 'quickFilters.list', icon: null },
    { key: 'deadline', labelKey: 'quickFilters.deadline', icon: null },
    { key: 'priority', labelKey: 'quickFilters.priority', icon: null },
    { key: 'nextUp', labelKey: 'quickFilters.nextUp', icon: null },
    { key: 'more', labelKey: 'quickFilters.more', icon: 'add' },
  ];

export function isPlaceholderKey(key: string): key is PlaceholderKey {
  return Object.hasOwn(PLACEHOLDERS, key);
}

/** The page a placeholder opens. */
export function placeholderPath(key: PlaceholderKey): string {
  return `/placeholder/${key}`;
}

/** The presets that are placeholders until plan 2 gives them date filters. */
export function isPlaceholderPreset(preset: PresetId): preset is 'today' | 'upcoming' {
  return preset === 'today' || preset === 'upcoming';
}

/**
 * Whether the app can open on a preset: not a placeholder, and for a list, the list is on the
 * device (not deleted or unshared).
 */
export function isAvailablePreset(preset: PresetId, lists: ReadonlyMap<Id, unknown>): boolean {
  if (isPlaceholderPreset(preset)) return false;
  const listId = listIdOfPreset(preset);
  return listId === null || lists.has(listId);
}
