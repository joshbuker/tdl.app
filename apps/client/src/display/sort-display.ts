import {
  baseOf,
  presetView,
  SORT_KEYS,
  type PresetId,
  type Settings,
  type Sort,
  type SortKey,
} from '@tdl/domain';
import type { FilterText } from './filter-display.ts';

// What the Sort button and its menu say (Filtering and sorting), and where focus goes in the menu.
// What each sort does is domain code (sorting.ts).

export interface SortRow {
  by: SortKey;
  label: FilterText;
  /** Null for dependency order, which can't be turned round. */
  direction: FilterText | null;
  canMoveUp: boolean;
  canMoveDown: boolean;
}

export interface SortMenuView {
  rows: SortRow[];
  /** What the order is while there are no sorts; Upcoming has its own. */
  emptyText: FilterText;
  unused: { by: SortKey; label: FilterText }[];
}

/** What each direction puts first: ascending, then descending. */
const DIRECTIONS: Record<SortKey, [asc: string, desc: string] | null> = {
  dependency: null,
  highPriority: ['flaggedLast', 'flaggedFirst'],
  effectiveDeadline: ['earliest', 'latest'],
  blocksDirectly: ['fewest', 'most'],
  blocksTotal: ['fewest', 'most'],
  title: ['aToZ', 'zToA'],
  schedule: ['earliest', 'latest'],
  deadline: ['earliest', 'latest'],
  prioritizeDate: ['earliest', 'latest'],
  createdAt: ['oldest', 'newest'],
  completedAt: ['oldest', 'newest'],
};

const nameOf = (by: SortKey): FilterText => ({ key: `sorts.names.${by}` });

function directionOf({ by, direction }: Sort): FilterText | null {
  const words = DIRECTIONS[by];
  if (words === null) return null;
  return { key: `sorts.directions.${words[direction === 'asc' ? 0 : 1]}` };
}

/** Every key this module names (checked by keys.test.ts). */
export const SORT_TEXT_KEYS: readonly string[] = [
  'sorts.asAdded',
  'sorts.byDayThenTime',
  ...SORT_KEYS.map((by) => nameOf(by).key),
  ...new Set(
    Object.values(DIRECTIONS).flatMap((words) =>
      (words ?? []).map((word) => `sorts.directions.${word}`),
    ),
  ),
];

export function sortMenuView(settings: Settings, preset: PresetId): SortMenuView {
  const { sorts } = presetView(settings, preset);
  return {
    rows: sorts.map((sort, index) => ({
      by: sort.by,
      label: nameOf(sort.by),
      direction: directionOf(sort),
      canMoveUp: index > 0,
      canMoveDown: index < sorts.length - 1,
    })),
    emptyText: {
      key: baseOf(settings, preset) === 'upcoming' ? 'sorts.byDayThenTime' : 'sorts.asAdded',
    },
    unused: SORT_KEYS.filter((by) => !sorts.some((sort) => sort.by === by)).map((by) => ({
      by,
      label: nameOf(by),
    })),
  };
}

/** "Own deadline +1": the first sort and how many follow, or null with none. */
export function sortSummary(
  settings: Settings,
  preset: PresetId,
): { first: FilterText; more: number } | null {
  const [first, ...others] = presetView(settings, preset).sorts;
  return first === undefined ? null : { first: nameOf(first.by), more: others.length };
}

/** A button of the menu: one of a sort's own, or the one that adds it. */
export interface SortControl {
  by: SortKey;
  kind: 'turn' | 'up' | 'down' | 'remove' | 'add';
}

/** What can have focus: a button, a sort's own row, or the words shown while there are no sorts. */
export type SortFocus =
  { by: SortKey; kind: SortControl['kind'] | 'row' } | { by: null; kind: 'empty' };

/** A sort's buttons, in the order they show. */
function controlsOf(row: SortRow): SortControl['kind'][] {
  return [
    ...(row.direction === null ? [] : ['turn' as const]),
    ...(row.canMoveUp ? ['up' as const] : []),
    ...(row.canMoveDown ? ['down' as const] : []),
    'remove',
  ];
}

/** The menu's first button, which has focus as it opens. */
export function firstControl(view: SortMenuView): SortControl | null {
  const [row] = view.rows;
  if (row !== undefined) return { by: row.by, kind: controlsOf(row)[0] ?? 'remove' };
  const [offered] = view.unused;
  return offered === undefined ? null : { by: offered.by, kind: 'add' };
}

/**
 * Where focus goes when the menu changes under it. It stays on its button while that is there. When
 * that has gone, it goes to its sort's row, or, if the sort was removed, to the one now in its
 * place: never to another button, which would undo or change something if Enter is pressed again.
 */
export function focusAfter(before: SortMenuView, now: SortMenuView, held: SortFocus): SortFocus {
  const row = now.rows.find(({ by }) => by === held.by);
  if (row !== undefined) {
    const stays = controlsOf(row).some((kind) => kind === held.kind);
    return stays ? held : { by: row.by, kind: 'row' };
  }
  if (held.kind === 'add') return held;
  const index = before.rows.findIndex(({ by }) => by === held.by);
  const next = now.rows[Math.max(index, 0)] ?? now.rows.at(-1);
  return next === undefined ? { by: null, kind: 'empty' } : { by: next.by, kind: 'row' };
}

/**
 * What to read out once focus is at `focus`: the place of a sort that moved while focus stayed on
 * its button, whose name doesn't change. Null when there is nothing to add: a row that takes focus
 * says its place itself.
 */
export function placeSaid(
  before: SortMenuView,
  now: SortMenuView,
  focus: SortFocus,
): { label: FilterText; place: number; count: number } | null {
  if (focus.kind !== 'up' && focus.kind !== 'down') return null;
  const index = now.rows.findIndex(({ by }) => by === focus.by);
  const row = now.rows[index];
  if (row === undefined || before.rows[index]?.by === focus.by) return null;
  return { label: row.label, place: index + 1, count: now.rows.length };
}
