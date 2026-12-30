import { baseOf, listIdOfPreset, tagIdOfPreset, type PresetId } from '@tdl/domain';
import type { PresetNames } from './navigation.ts';

// Every feature that has a place in the app but isn't built yet, in one list, so they can be
// counted and none is forgotten: a v1 release has none left. Used, each opens PlaceholderPage (or
// a disabled row, in Settings), which says which plan builds it.

export type PlaceholderKey =
  | 'calendar'
  | 'tree'
  | 'graph'
  | 'savedFilters'
  | 'showInGraph'
  | 'comments'
  | 'notifications'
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
  showInGraph: { labelKey: 'placeholders.showInGraph', plan: '13' },
  comments: { labelKey: 'placeholders.comments', plan: '18' },
  notifications: { labelKey: 'nav.notifications', plan: '15' },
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

export function isPlaceholderKey(key: string): key is PlaceholderKey {
  return Object.hasOwn(PLACEHOLDERS, key);
}

/** The page a placeholder opens. */
export function placeholderPath(key: PlaceholderKey): string {
  return `/placeholder/${key}`;
}

/**
 * Whether the app can open on a preset: a list or tag must be on the device (not deleted or
 * unshared), and so must a saved preset, and the list or tag it was made from.
 */
export function isAvailablePreset(preset: PresetId, names: PresetNames): boolean {
  const base = baseOf(names, preset);
  if (base === null) return false;
  const listId = listIdOfPreset(base);
  if (listId !== null) return names.lists.has(listId);
  const tagId = tagIdOfPreset(base);
  return tagId === null || names.tags.has(tagId);
}
