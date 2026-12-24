import { listIdOfPreset, type Id, type PresetId } from '@tdl/domain';

// Every feature that has a place in the app but isn't built yet, in one list, so they can be
// counted and none is forgotten: a v1 release has none left. Used, each opens PlaceholderPage (or
// a disabled row, in Settings), which says which plan builds it.

export type PlaceholderKey =
  | 'calendar'
  | 'tree'
  | 'graph'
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
  | 'settings.notifications'
  | 'settings.shortcuts'
  | 'settings.integrations'
  | 'settings.importExport'
  | 'settings.server'
  | 'settings.admin';

export interface Placeholder {
  /** What it stands for: an i18n key. */
  labelKey: string;
  /** The plan that builds it, e.g. '4', '12' (docs/superpowers/specs/2026-12-15-v1-build-order-design.md). */
  plan: string;
}

export const PLACEHOLDERS: Record<PlaceholderKey, Placeholder> = {
  calendar: { labelKey: 'pages.calendar', plan: '14' },
  tree: { labelKey: 'pages.tree', plan: '12' },
  graph: { labelKey: 'pages.graph', plan: '13' },
  savedFilters: { labelKey: 'nav.savedFilters', plan: '10' },
  tags: { labelKey: 'nav.tags', plan: '7' },
  trash: { labelKey: 'nav.trash', plan: '4' },
  deleteList: { labelKey: 'placeholders.deleteList', plan: '4' },
  deleteTask: { labelKey: 'placeholders.deleteTask', plan: '4' },
  showInGraph: { labelKey: 'placeholders.showInGraph', plan: '13' },
  subtasks: { labelKey: 'placeholders.subtasks', plan: '4' },
  comments: { labelKey: 'placeholders.comments', plan: '18' },
  notifications: { labelKey: 'nav.notifications', plan: '15' },
  quickFilters: { labelKey: 'placeholders.quickFilters', plan: '8' },
  sort: { labelKey: 'nav.sort', plan: '9' },
  'settings.account.profile': { labelKey: 'placeholders.settings.account.profile', plan: '21' },
  'settings.account.password': { labelKey: 'placeholders.settings.account.password', plan: '20' },
  'settings.account.twoStep': { labelKey: 'placeholders.settings.account.twoStep', plan: '20' },
  'settings.account.delete': { labelKey: 'placeholders.settings.account.delete', plan: '25' },
  'settings.language': { labelKey: 'placeholders.settings.language', plan: '22' },
  'settings.notifications': { labelKey: 'placeholders.settings.notifications', plan: '15' },
  'settings.shortcuts': { labelKey: 'placeholders.settings.shortcuts', plan: '25' },
  'settings.integrations': { labelKey: 'placeholders.settings.integrations', plan: '24' },
  'settings.importExport': { labelKey: 'placeholders.settings.importExport', plan: '25' },
  'settings.server': { labelKey: 'placeholders.settings.server', plan: '22' },
  'settings.admin': { labelKey: 'placeholders.settings.admin', plan: '23' },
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

/** Whether the app can open on a preset: for a list, the list is on the device (not deleted or unshared). */
export function isAvailablePreset(preset: PresetId, lists: ReadonlyMap<Id, unknown>): boolean {
  const listId = listIdOfPreset(preset);
  return listId === null || lists.has(listId);
}
