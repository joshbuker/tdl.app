import type { Me } from '@tdl/app-core';
import {
  activeFilters,
  activeKinds,
  baseOf,
  DEADLINE_FILTERS,
  defaultViewOf,
  durationMs,
  isChanged,
  offeredFilters,
  orderLists,
  parseDuration,
  presetView,
  titleKey,
  type DeadlineFilter,
  type FilterKind,
  type Id,
  type PresetFilters,
  type PresetId,
  type Settings,
  type TagFilter,
} from '@tdl/domain';
import type { DeviceState } from '@tdl/sync';
import { durationText, type Text } from './date-text.ts';
import { allTagChips, type TagChip } from './task-display.ts';
import { listChip } from './preset-display.ts';

// The quick filters' row under a preset's header, and what their menus list (Filtering and
// sorting). Which filters count is domain code (filters.ts); this module says how they read.

/** An i18n key with its parameters, and the count its plural goes by. */
export type FilterText = { key: string; params?: Record<string, string>; count?: number };

export interface FilterChip {
  kind: FilterKind | 'nextUp';
  on: boolean;
  label: FilterText;
  /** The name of its ✕, or null when it has none: off, or Next up, which is a plain toggle. */
  removeLabel: FilterText | null;
}

export interface FilterRowView {
  chips: FilterChip[];
  /** What "+ Filter" offers: filters that are off and have no chip. */
  more: FilterKind[];
  /** How the filters combine, or null while it makes no difference (and is All). */
  match: 'all' | 'any' | null;
  /** Whether the preset differs from its defaults, or a saved one from what was saved. */
  changed: boolean;
}

/** The lengths "Fits in" offers, shortest first; any other is typed. */
export const FITS_CHOICES: readonly string[] = ['PT5M', 'PT15M', 'PT30M', 'PT1H', 'PT2H', 'PT4H'];

export const TAG_MODES = ['any', 'all', 'none'] as const;
export type TagMode = (typeof TAG_MODES)[number];

/** The filters that always have a chip, where offered; the others get one while they're on. */
const ALWAYS_SHOWN: readonly FilterKind[] = ['list', 'deadline'];
const ALL_KINDS: readonly FilterKind[] = ['list', 'deadline', 'tags', 'fits'];
const UNITS = ['minutes', 'hours', 'days'] as const;

/** Every key this module names (checked by keys.test.ts). */
export const FILTER_KEYS: readonly string[] = [
  'quickFilters.nextUp',
  'quickFilters.listOn',
  'quickFilters.listOnMore',
  ...ALL_KINDS.flatMap((kind) => [`quickFilters.${kind}`, `quickFilters.remove.${kind}`]),
  ...[...TAG_MODES, 'untagged'].map((mode) => `quickFilters.tagsOn.${mode}`),
  ...TAG_MODES.map((mode) => `quickFilters.tagModes.${mode}`),
  ...DEADLINE_FILTERS.flatMap((d) => [
    `quickFilters.deadlineOn.${d}`,
    `quickFilters.deadlines.${d}`,
  ]),
  ...UNITS.map((unit) => `quickFilters.fitsOn.${unit}`),
];

/** Those with the same title (ignoring case) as one, in the order given. */
function byTitle(tags: readonly TagChip[]): TagChip[][] {
  const groups = new Map<string, TagChip[]>();
  for (const tag of tags) {
    const key = titleKey(tag.title);
    groups.set(key, [...(groups.get(key) ?? []), tag]);
  }
  return [...groups.values()];
}

function listText(state: DeviceState, settings: Settings, ids: readonly Id[]): FilterText {
  const lists = ids.flatMap((id) => state.lists.get(id) ?? []);
  const title = orderLists(lists, settings.listOrder)[0]?.title ?? '';
  return ids.length === 1
    ? { key: 'quickFilters.listOn', params: { title } }
    : { key: 'quickFilters.listOnMore', params: { title }, count: ids.length - 1 };
}

function tagText(state: DeviceState, settings: Settings, filter: TagFilter): FilterText {
  const key = `quickFilters.tagsOn.${filter.mode}`;
  if (filter.mode === 'untagged') return { key };
  const chosen = allTagChips(state, settings.tagOrder).filter((tag) =>
    filter.tagIds.includes(tag.id),
  );
  const titles = byTitle(chosen).flatMap((group) => group[0]?.title ?? []);
  return { key, params: { titles: titles.join(', ') } };
}

/** The choice as long as `stored` ("60 min" is "1 hour"), else `stored` itself. */
function sameLength(stored: string): string {
  const ms = lengthOf(stored);
  return FITS_CHOICES.find((choice) => lengthOf(choice) === ms) ?? stored;
}

function lengthOf(duration: string): number {
  const parsed = parseDuration(duration);
  return parsed === null ? 0 : durationMs(parsed);
}

function fitsText(stored: string): FilterText {
  const length = parseDuration(sameLength(stored));
  const unit = UNITS.find((u) => (length?.[u] ?? 0) > 0) ?? 'minutes';
  return { key: `quickFilters.fitsOn.${unit}`, count: length?.[unit] ?? 0 };
}

/** What a filter's chip says while it's on, or null while it's off. */
function onText(
  state: DeviceState,
  settings: Settings,
  filters: PresetFilters,
  kind: FilterKind,
): FilterText | null {
  const { filterLists, filterTags, filterDeadline, filterFits } = filters;
  switch (kind) {
    case 'list':
      return filterLists.length === 0 ? null : listText(state, settings, filterLists);
    case 'tags':
      return filterTags === null ? null : tagText(state, settings, filterTags);
    case 'deadline':
      return filterDeadline === null ? null : { key: `quickFilters.deadlineOn.${filterDeadline}` };
    case 'fits':
      return filterFits === null ? null : fitsText(filterFits);
  }
}

const offChip = (kind: FilterKind): FilterChip => ({
  kind,
  on: false,
  label: { key: `quickFilters.${kind}` },
  removeLabel: null,
});

export function filterRowView(
  state: DeviceState,
  settings: Settings,
  preset: PresetId,
): FilterRowView {
  const base = baseOf(settings, preset);
  // A saved preset that isn't there has nothing to filter.
  if (base === null) return { chips: [], more: [], match: null, changed: false };
  const view = presetView(settings, preset);
  const records = { lists: state.lists, tags: state.tags };
  const filters = activeFilters(base, view, records);
  const offered = offeredFilters(base);
  const kinds = ALL_KINDS.filter((kind) => offered.includes(kind));
  const chipOf = (kind: FilterKind): FilterChip => {
    const label = onText(state, settings, filters, kind);
    if (label === null) return offChip(kind);
    return { kind, on: true, label, removeLabel: { key: `quickFilters.remove.${kind}` } };
  };
  const chips = kinds.map(chipOf);
  const always = chips.filter((chip) => ALWAYS_SHOWN.includes(chip.kind as FilterKind));
  const others = chips.filter((chip) => !always.includes(chip));
  const nextUp: FilterChip = {
    kind: 'nextUp',
    on: !view.showBlocked,
    label: { key: 'quickFilters.nextUp' },
    removeLabel: null,
  };
  const matters = activeKinds(filters).length > 1 || filters.filterMatch === 'any';
  return {
    chips: [...always, nextUp, ...others.filter((chip) => chip.on)],
    more: others.filter((chip) => !chip.on).map((chip) => chip.kind as FilterKind),
    match: matters ? filters.filterMatch : null,
    changed: isChanged(base, view, defaultViewOf(settings, preset), records),
  };
}

/**
 * The row's chips while a filter's menu is open: with that filter's own chip even while it's off,
 * so the menu has a place to stand that stays as things are ticked and unticked.
 */
export function chipsWithOpen(view: FilterRowView, open: FilterKind | 'more' | null): FilterChip[] {
  if (open === null || open === 'more' || !view.more.includes(open)) return view.chips;
  // Only Tags and Fits in come and go, in that order, after all the others.
  const at = view.chips.findIndex((chip) => open === 'tags' && chip.kind === 'fits');
  const place = at === -1 ? view.chips.length : at;
  return [...view.chips.slice(0, place), offChip(open), ...view.chips.slice(place)];
}

/** Where focus goes when the row changes under it: the same item, or if it's gone, the next one. */
export function itemAfter<T>(before: readonly T[], now: readonly T[], held: T): T | null {
  if (now.includes(held)) return held;
  const following = before.slice(before.indexOf(held) + 1).find((item) => now.includes(item));
  return following ?? now.at(-1) ?? null;
}

/** The List menu: every list the user sees, their own default list and shared ones included. */
export function listFilterRows(
  state: DeviceState,
  settings: Settings,
  me: Me,
  preset: PresetId,
): { id: Id; title: string; icon: string; color: string; ticked: boolean }[] {
  const stored = presetView(settings, preset).filterLists;
  const lists = orderLists([...state.lists.values()], settings.listOrder);
  // The default list first, as Inbox is in the sidebar.
  const inbox = lists.filter((list) => list.id === me.defaultListId);
  return [...inbox, ...lists.filter((list) => list.id !== me.defaultListId)].map((list) => {
    const { id, title, icon, color } = listChip(list);
    return { id, title, icon, color, ticked: stored.includes(id) };
  });
}

/** The Tags menu: a row for each title, in the user's order, standing for every tag with it. */
export function tagFilterRows(
  state: DeviceState,
  settings: Settings,
  preset: PresetId,
): { ids: Id[]; title: string; icon: string; color: string; ticked: boolean }[] {
  const filter = presetView(settings, preset).filterTags;
  const stored = filter === null || filter.mode === 'untagged' ? [] : filter.tagIds;
  return byTitle(allTagChips(state, settings.tagOrder)).flatMap((group) => {
    const [first] = group;
    if (first === undefined) return [];
    const { title, icon, color } = first;
    const ids = group.map((tag) => tag.id);
    return [{ ids, title, icon, color, ticked: ids.some((id) => stored.includes(id)) }];
  });
}

/** The Deadline menu. */
export function deadlineFilterRows(
  settings: Settings,
  preset: PresetId,
): { value: DeadlineFilter; label: FilterText; chosen: boolean }[] {
  const stored = presetView(settings, preset).filterDeadline;
  return DEADLINE_FILTERS.map((value) => ({
    value,
    label: { key: `quickFilters.deadlines.${value}` },
    chosen: value === stored,
  }));
}

/** The Fits in menu: the usual lengths, and the one typed while it's on, shortest first. */
export function fitsFilterRows(
  settings: Settings,
  preset: PresetId,
): { value: string; label: Text; chosen: boolean }[] {
  const { filterFits } = presetView(settings, preset);
  const stored = filterFits === null ? null : sameLength(filterFits);
  const values = new Set([...FITS_CHOICES, ...(stored === null ? [] : [stored])]);
  return [...values]
    .sort((a, b) => lengthOf(a) - lengthOf(b))
    .flatMap((value) => {
      const length = parseDuration(value);
      return length === null
        ? []
        : [{ value, label: durationText(length), chosen: value === stored }];
    });
}
