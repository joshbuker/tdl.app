import type { Me } from '@tdl/app-core';
import {
  presetView,
  treeRows,
  treeShape,
  treeTasks,
  type CreatedTask,
  type Id,
  type PresetId,
  type Settings,
  type TreeDirection,
  type TreePlace,
  type TreeRow,
  type TreeShape,
} from '@tdl/domain';
import type { DeviceState } from '@tdl/sync';
import { renderText, type DateTextOptions, type Text } from './date-text.ts';
import {
  emptyView,
  presetFrame,
  presetInput,
  rowMaker,
  type PresetPageView,
} from './preset-display.ts';
import { rowDateLines } from './row-dates.ts';
import type { TaskRow, ViewContext } from './task-display.ts';

// What a preset's Tree page shows, and where focus and the page go when its rows change. Which tasks
// the tree holds and how they nest is domain code (tree.ts); this module only picks what to show.

/** A task named on another's row. */
interface NamedTask {
  id: Id;
  title: string;
}

export interface TreeRowView {
  /** Its place, joined with '/'. */
  key: string;
  task: TaskRow;
  row: TreeRow;
  /** Outside the filter, here because it connects two tasks that match. */
  dimmed: boolean;
  inLoop: boolean;
  /** The tasks of `row.elsewhere`, for "also under Fix gate latch +1". */
  elsewhere: NamedTask[];
  /** The task directly above it here; null for a root. */
  under: NamedTask | null;
}

/** What Quasar's tree is given. A folded row with something inside has one stand-in child, so it gets an arrow. */
export interface TreeNode {
  key: string;
  children?: TreeNode[];
}

export interface TreePageView extends Omit<PresetPageView, 'rows' | 'days'> {
  /** By key, from the top down. */
  rows: ReadonlyMap<string, TreeRowView>;
  nodes: TreeNode[];
  /** The keys of the open rows. */
  expanded: string[];
  /** Branches that should be open are folded, as too many are (see `treeRows`). */
  limited: boolean;
  /** There are tasks, and none is under another. */
  nothingNested: boolean;
  /** What `focusAfterChange` reads: the rows in order, and what is directly above each task held. */
  order: readonly RowPosition[];
  parents: TreeShape['parents'];
}

const placeKey = (place: TreePlace): string => place.join('/');

/** The rows as Quasar's tree takes them, each in the one above it. */
function treeNodes(rows: Iterable<TreeRowView>): TreeNode[] {
  const roots: TreeNode[] = [];
  /** The last node at each depth: the one a row belongs under is the last of the depth above. */
  const last: TreeNode[] = [];
  for (const { key, row } of rows) {
    const node: TreeNode = { key };
    if (row.state === 'open') node.children = [];
    // No task's ID is empty, so this is never a row's key.
    if (row.state === 'folded') node.children = [{ key: `${key}/` }];
    const depth = row.place.length - 1;
    (last[depth - 1]?.children ?? roots).push(node);
    last[depth] = node;
  }
  return roots;
}

/** What a preset's Tree page shows, by its view in the settings. `tree`: its direction, and the open places stored for that. */
export function treePageView(
  state: DeviceState,
  me: Me,
  settings: Settings,
  preset: PresetId,
  ctx: ViewContext,
  tree: { direction: TreeDirection; places: readonly TreePlace[] },
): TreePageView {
  const { frame, base } = presetFrame(state, me, settings, preset);
  if (base === null) {
    return {
      ...frame,
      empty: null,
      rows: new Map(),
      nodes: [],
      expanded: [],
      limited: false,
      nothingNested: false,
      order: [],
      parents: new Map(),
    };
  }

  const held = treeTasks(presetInput(state, me, ctx), base, presetView(settings, preset));
  const shape = treeShape(held, tree.direction);
  const open = { places: tree.places, everywhere: settings.expandEverywhere };
  const { rows: shown, limited } = treeRows(held, shape, open);

  const tasks = new Map(held.tasks.map((task) => [task.id, task]));
  // Every task a row names is one the tree holds.
  const taskOf = (id: Id) => tasks.get(id) as CreatedTask;
  const toRow = rowMaker(state, base, ctx, held.tasks, held);
  /** Each task's row, made once however many places it is in. */
  const taskRows = new Map<Id, TaskRow>();
  const taskRow = (id: Id): TaskRow => {
    let row = taskRows.get(id);
    if (row === undefined) {
      row = toRow({ task: taskOf(id), asDeadline: held.asDeadline.has(id) });
      taskRows.set(id, row);
    }
    return row;
  };
  const named = (id: Id): NamedTask => ({ id, title: taskOf(id).title });
  const rows = new Map<string, TreeRowView>();
  for (const row of shown) {
    const key = placeKey(row.place);
    const above = row.place.at(-2);
    rows.set(key, {
      key,
      task: taskRow(row.taskId),
      row,
      dimmed: held.connecting.has(row.taskId),
      inLoop: held.inLoop.has(row.taskId),
      elsewhere: row.elsewhere.map(named),
      under: above === undefined ? null : named(above),
    });
  }
  const views = [...rows.values()];
  return {
    ...frame,
    empty: held.tasks.length === 0 ? emptyView(base, held.hiddenCount) : null,
    rows,
    nodes: treeNodes(views),
    expanded: views.filter(({ row }) => row.state === 'open').map(({ key }) => key),
    limited,
    nothingNested: held.tasks.length > 0 && shape.parents.size === 0,
    order: views.map(({ key, row }) => ({ key, taskId: row.taskId })),
    parents: shape.parents,
  };
}

/** The keys a row's name uses, beside those List's rows do (checked by keys.test.ts). */
export const TREE_ROW_KEYS = [
  'task.inLoop',
  'task.openPrerequisites',
  'tree.after',
  'tree.alsoTop',
  'tree.alsoUnder',
  'tree.alsoUnderMore',
  'tree.before',
  'tree.completed',
  'tree.idealAfterMore',
  'tree.nextUp',
  'tree.outside',
  'tree.waiting',
] as const;

/** The app's `t`. A message with a plural goes by `count`, as a number. */
export type Translate = (key: string, params: Record<string, string | number>) => string;

/** A row's name for screen readers, in place of what is in the row: all it shows, comma-separated. */
export function treeRowName(
  { task, row, dimmed, inLoop, elsewhere }: TreeRowView,
  direction: TreeDirection,
  o: DateTextOptions,
  t: Translate,
): string {
  const { schedule, duration, deadline } = rowDateLines(task, o);
  const words = (text: Text): string => renderText(t, text);
  const parts = [task.title];
  const add = (key: string, params: Record<string, string | number> = {}): void => {
    parts.push(t(key, params));
  };

  if (task.completed) add('tree.completed');
  else add(task.nextUp ? 'tree.nextUp' : 'tree.waiting');
  if (row.inside > 0) add(`tree.${direction}`, { count: row.inside });
  if (row.openPrerequisites > 0) add('task.openPrerequisites', { count: row.openPrerequisites });
  if (inLoop) add('task.inLoop');
  if (schedule !== null) parts.push(words(schedule));
  if (duration !== null) add('list.lasts', { duration: words(duration) });
  if (deadline !== null) add(deadline.labelKey, { when: words(deadline.when) });
  if (task.repeats) add('list.repeats');
  if (task.idealAfter !== null) {
    const { title, more } = task.idealAfter;
    if (more === 0) add('task.idealAfter', { title });
    else add('tree.idealAfterMore', { title, count: more });
  }
  if (task.list !== null) parts.push(task.list.title);
  if (dimmed) add('tree.outside');
  const [other, ...more] = elsewhere;
  if (other !== undefined) {
    if (more.length === 0) add('tree.alsoUnder', { title: other.title });
    else add('tree.alsoUnderMore', { title: other.title, count: more.length });
  }
  if (row.alsoRoot) add('tree.alsoTop');
  return parts.join(', ');
}

/** A row, as far as where it is goes. Its key ends with its task. */
export interface RowPosition {
  key: string;
  taskId: Id;
}

/** How many tasks two places have in common, counted from their ends up. */
function commonEnd(a: readonly Id[], b: readonly Id[]): number {
  let count = 0;
  while (count < a.length && count < b.length && a.at(-1 - count) === b.at(-1 - count)) count++;
  return count;
}

/** Looks rows up by key and by task, for when many are. */
class RowIndex {
  private readonly keys = new Set<string>();
  private readonly byTask = new Map<Id, string[]>();

  constructor(rows: Iterable<RowPosition>) {
    for (const { key, taskId } of rows) {
      this.keys.add(key);
      const keys = this.byTask.get(taskId);
      if (keys === undefined) this.byTask.set(taskId, [key]);
      else keys.push(key);
    }
  }

  has(key: string): boolean {
    return this.keys.has(key);
  }

  /** The task's first row. */
  first(taskId: Id): string | null {
    return this.byTask.get(taskId)?.[0] ?? null;
  }

  /** See the function `samePlace`. */
  samePlace(key: string): string | null {
    if (this.has(key)) return key;
    const place = key.split('/');
    let best: string | null = null;
    let most = 0;
    for (const other of this.byTask.get(place.at(-1) as Id) ?? []) {
      const count = commonEnd(place, other.split('/'));
      if (count > most) [best, most] = [other, count];
    }
    return best;
  }
}

/** The rows after a change that weren't there before it. */
function newRows(before: readonly RowPosition[], after: readonly RowPosition[]): RowIndex {
  const known = new Set(before.map(({ key }) => key));
  return new RowIndex(after.filter(({ key }) => !known.has(key)));
}

/**
 * The row that is the same place after a change: the same key, or else the same task's row whose
 * place ends most like it did ("P/A/B" for "A/B"), the first of equals. Null if the task has no row.
 */
export function samePlace(after: readonly RowPosition[], key: string): string | null {
  return new RowIndex(after).samePlace(key);
}

/**
 * The row of the nearest task above one that has no row itself. Of several as near, the one it was
 * under, or else the first. Null if the task isn't held.
 */
function nearestAbove(index: RowIndex, parents: TreeShape['parents'], key: string): string | null {
  const place = key.split('/');
  let level = place.slice(-1);
  const seen = new Set(level);
  while (level.length > 0) {
    level = [...new Set(level.flatMap((id) => parents.get(id) ?? []))].filter(
      (id) => !seen.has(id),
    );
    for (const id of level) seen.add(id);
    const shown = new Set(level.filter((id) => index.first(id) !== null));
    const [nearest] = shown;
    if (nearest !== undefined) {
      const at = place.findLastIndex((id) => shown.has(id));
      return at === -1 ? index.first(nearest) : index.samePlace(placeKey(place.slice(0, at + 1)));
    }
  }
  return null;
}

/**
 * Where focus goes when the rows change under it, the first of these that has a row: the same key;
 * `samePlace` among the rows that are new, as in `rowToHold`, so that focus and the page follow the
 * same row; `samePlace` among all; if the task is held but folded away, the nearest task above it;
 * then each row that came after it, by key or its task's first row; then each before it, nearest
 * first. Null when no row is left.
 */
export function focusAfterChange(
  before: readonly RowPosition[],
  after: Pick<TreePageView, 'order' | 'parents'>,
  focused: string,
): string | null {
  const index = new RowIndex(after.order);
  if (index.has(focused)) return focused;
  const same = newRows(before, after.order).samePlace(focused) ?? index.samePlace(focused);
  const near = same ?? nearestAbove(index, after.parents, focused);
  if (near !== null) return near;
  const at = before.findIndex(({ key }) => key === focused);
  for (const { key, taskId } of [...before.slice(at + 1), ...before.slice(0, at).reverse()]) {
    const row = index.has(key) ? key : index.first(taskId);
    if (row !== null) return row;
  }
  return null;
}

/** A row on screen, and how far its top is from the window's. */
export interface PlacedRow {
  key: string;
  top: number;
}

/** The longest run of rows still in the same order, side by side or not: its length, and its first row by its new key. */
interface Run {
  length: number;
  first: PlacedRow | null;
}

/**
 * The longest run among those of `onScreen` for which `find` gives a key. `positions`: where each key is
 * after the change. Of equal ones, the one that starts first.
 */
function longestRun(
  onScreen: readonly PlacedRow[],
  positions: ReadonlyMap<string, number>,
  find: (key: string) => string | null,
): Run {
  let longest: Run = { length: 0, first: null };
  // From the last row up, as each row's run is one longer than the longest that starts below it, on
  // screen and after the change. `starts[n]`: the lowest position that a run of n + 1 starts at.
  // Longer runs start higher, so the longest that starts below a position is found by halving.
  const starts: number[] = [];
  for (const { key, top } of onScreen.toReversed()) {
    const found = find(key);
    const position = found === null ? undefined : positions.get(found);
    if (found === null || position === undefined) continue;
    let from = 0;
    let to = starts.length;
    while (from < to) {
      const middle = (from + to) >> 1;
      if ((starts[middle] as number) > position) from = middle + 1;
      else to = middle;
    }
    // Either one longer than any before, or this one starts lower than the one it replaces.
    starts[from] = position;
    if (from + 1 >= longest.length) longest = { length: from + 1, first: { key: found, top } };
  }
  return longest;
}

/**
 * The row the page holds on to when rows change: its key after the change, with the top it had. Two
 * runs are compared, each the longest still in the same order, side by side or not: of the rows on
 * screen whose key is still there, and of those whose key is gone but which have a `samePlace` among
 * the rows that are new. Only the new ones are searched: a row that was there before is a copy
 * elsewhere, even if its place ends more alike. It is the first row of the longer run, the kept keys'
 * if equal; of equal runs of one kind, the one that starts highest on screen. If both are empty, the
 * same with `samePlace` among all rows. Null when none is left. `onScreen` is from the top down.
 */
export function rowToHold(
  before: readonly RowPosition[],
  onScreen: readonly PlacedRow[],
  after: readonly RowPosition[],
): PlacedRow | null {
  const positions = new Map(after.map(({ key }, position) => [key, position]));
  const added = newRows(before, after);
  const kept = longestRun(onScreen, positions, (key) => (positions.has(key) ? key : null));
  const moved = longestRun(onScreen, positions, (key) =>
    positions.has(key) ? null : added.samePlace(key),
  );
  if (kept.length === 0 && moved.length === 0) {
    const index = new RowIndex(after);
    return longestRun(onScreen, positions, (key) => index.samePlace(key)).first;
  }
  return (moved.length > kept.length ? moved : kept).first;
}
