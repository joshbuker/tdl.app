import type { Me } from '@tdl/app-core';
import {
  foldPlace,
  openPlace,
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

/** With how the tasks held nest (`TreeShape`), which folding a branch and `focusAfterChange` read. */
export interface TreePageView extends Omit<PresetPageView, 'rows' | 'days'>, TreeShape {
  /** By key, from the top down. */
  rows: ReadonlyMap<string, TreeRowView>;
  nodes: TreeNode[];
  /** The keys of the open rows. */
  expanded: string[];
  /** Branches that should be open are folded, as too many are (see `treeRows`). */
  limited: boolean;
  /** There are tasks, none is under another, and none is in a loop. */
  nothingNested: boolean;
  /** The rows in order, for where focus goes when they change. */
  order: readonly RowPosition[];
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
      roots: [],
      children: new Map(),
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
    ...shape,
    empty: held.tasks.length === 0 ? emptyView(base, held.hiddenCount) : null,
    rows,
    nodes: treeNodes(views),
    expanded: views.filter(({ row }) => row.state === 'open').map(({ key }) => key),
    limited,
    // Tasks in a loop wait on each other, though none of them may be under another.
    nothingNested: held.tasks.length > 0 && shape.parents.size === 0 && held.inLoop.size === 0,
    order: views.map(({ key, row }) => ({ key, taskId: row.taskId })),
  };
}

/**
 * How the open places stored change when a row is pressed. Quasar's tree doesn't say which was: it
 * asks for the keys to be open from then on, `expanded`. Null if no row was. `everywhere`: the setting.
 */
export function pressedBranch(
  view: TreePageView,
  expanded: readonly string[],
  everywhere: boolean,
): ((places: readonly TreePlace[]) => TreePlace[]) | null {
  const [before, after] = [new Set(view.expanded), new Set(expanded)];
  const opened = expanded.find((key) => !before.has(key));
  const pressed = opened ?? view.expanded.find((key) => !after.has(key));
  const place = pressed === undefined ? undefined : view.rows.get(pressed)?.row.place;
  if (place === undefined) return null;
  return (places) =>
    opened === undefined
      ? foldPlace(view, { places, everywhere }, place)
      : openPlace(places, place);
}

/**
 * What a row's task is directly under, by title, the one it is under here first; null is the top
 * level. Empty for a task in only one place.
 */
export function rowPlaces({
  under,
  elsewhere,
  row,
}: Pick<TreeRowView, 'under' | 'elsewhere'> & {
  row: Pick<TreeRow, 'alsoRoot'>;
}): (string | null)[] {
  if (elsewhere.length === 0 && !row.alsoRoot) return [];
  const others = elsewhere.map(({ title }) => title);
  return [under?.title ?? null, ...others, ...(row.alsoRoot ? [null] : [])];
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
  'tree.scheduled',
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
  // The icon that tells it from the deadline isn't in the name.
  if (schedule !== null) add('tree.scheduled', { when: words(schedule) });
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

/** What has focus in the tree: a row, or a control in it, by its name there. */
export interface TreeFocus {
  key: string;
  control: string | null;
}

/**
 * Where focus goes when the rows change under it (see `focusAfterChange`): the same control if the row
 * is the same task's, or else the row itself, so that a key held down doesn't act on task after task.
 */
export function movedFocus(
  before: readonly RowPosition[],
  after: Pick<TreePageView, 'order' | 'parents'>,
  { key, control }: TreeFocus,
): TreeFocus | null {
  const to = focusAfterChange(before, after, key);
  if (to === null) return null;
  const taskOf = (place: string) => place.split('/').at(-1);
  return { key: to, control: taskOf(to) === taskOf(key) ? control : null };
}

/**
 * The row that a key pressed on a row goes to: the same one if it goes nowhere, or does something to
 * the row itself. Null for a key that means nothing to a tree, or if the row isn't there.
 */
export function rowForKey(
  { rows, order }: Pick<TreePageView, 'rows' | 'order'>,
  key: string,
  pressed: string,
): string | null {
  const row = rows.get(key)?.row;
  if (row === undefined) return null;
  const beside = (by: number) => order[order.findIndex((other) => other.key === key) + by]?.key;
  switch (pressed) {
    case 'ArrowDown':
      return beside(1) ?? key;
    case 'ArrowUp':
      return beside(-1) ?? key;
    case 'Home':
      return order[0]?.key ?? key;
    case 'End':
      return order.at(-1)?.key ?? key;
    case 'ArrowRight':
      return row.state === 'open' ? (beside(1) ?? key) : key;
    case 'ArrowLeft':
      return row.state === 'open' || row.place.length === 1
        ? key
        : placeKey(row.place.slice(0, -1));
    case 'Enter':
    case ' ':
    case 'Tab':
      return key;
    default:
      return null;
  }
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
  // screen and after the change. `starts[n]`: of the runs of n + 1 rows, where the one that starts
  // furthest down the page starts (the largest position). Longer runs start further up, so the
  // longest that starts below a position is found by halving.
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
    // Either one longer than any before, or this one starts further down than the one it replaces.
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
 * same with `samePlace` among all rows. Null when none is left. `onScreen` is a screenful, from the
 * top down: each of its rows may be compared with every copy of its task.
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

/** A row that is drawn, on screen or not. */
export interface DrawnRow extends PlacedRow {
  bottom: number;
}

/** The part of the window where rows are in sight, from its top: between the header and the tab bar. */
export interface Sight {
  top: number;
  bottom: number;
}

/** The drawn rows of which at least a part is in sight. */
export function rowsInSight(drawn: readonly DrawnRow[], sight: Sight): DrawnRow[] {
  return drawn.filter(({ top, bottom }) => bottom > sight.top && top < sight.bottom);
}

/**
 * The row to draw more rows around, while the page scrolls (`down`, or up): null while the drawn ones
 * go on for three quarters of a screen past the edge scrolled to, or are the last that way. It is the
 * row wholly in sight that is nearest that edge, and stays where it is. Null too if there is none:
 * see `rowWhereNoneIsDrawn`. `drawn` is from the top down.
 */
export function rowToDrawAround(
  drawn: readonly DrawnRow[],
  order: readonly RowPosition[],
  sight: Sight,
  down: boolean,
): PlacedRow | null {
  const end = down ? drawn.at(-1) : drawn[0];
  if (end === undefined || end.key === (down ? order.at(-1) : order[0])?.key) return null;
  const beyond = down ? end.bottom - sight.bottom : sight.top - end.top;
  if (beyond >= (sight.bottom - sight.top) * 0.75) return null;
  const whole = drawn.filter(({ top, bottom }) => top >= sight.top && bottom <= sight.bottom);
  const row = down ? whole.at(-1) : whole[0];
  return row === undefined ? null : { key: row.key, top: row.top };
}

/**
 * The key of the row to draw others around when the page has gone past all the drawn ones, as after a
 * long jump or in a fast fling on a slow phone: the first that starts in sight, if the rows that
 * aren't drawn share evenly the space the `tree` leaves for them, above or below. Null if there are
 * none that way. `drawn` is from the top down.
 */
export function rowWhereNoneIsDrawn(
  drawn: readonly DrawnRow[],
  order: readonly RowPosition[],
  sight: Sight,
  tree: Sight,
): string | null {
  const [first, last] = [drawn[0], drawn.at(-1)];
  if (first === undefined || last === undefined) return null;
  const from = order.findIndex(({ key }) => key === first.key);
  if (from === -1) return null;
  const below = last.bottom <= sight.top;
  const start = below ? from + drawn.length : 0;
  const count = below ? order.length - start : from;
  if (count <= 0) return null;
  const top = below ? last.bottom : tree.top;
  const height = ((below ? tree.bottom : first.top) - top) / count;
  const passed = Math.ceil((sight.top - top) / height);
  return order[start + Math.max(0, Math.min(passed, count - 1))]?.key ?? null;
}

/** The same rows, in the same order. */
export function sameOrder(a: readonly RowPosition[], b: readonly RowPosition[]): boolean {
  return a.length === b.length && a.every(({ key }, n) => key === b[n]?.key);
}

/**
 * How far the user has scrolled the page, which was at `since` and is `now` somewhere else: not what
 * the browser moved it, as it got too short to stay. `most` is how far it can be scrolled.
 */
export function scrolledBy(since: number, now: number, most: number): number {
  const by = now - Math.min(since, most);
  return Math.abs(by) > 1 ? by : 0;
}

/**
 * How much of a scroll was lost to a redraw that put the page where it belonged before the scroll: it
 * was at `before`, the scroll took it to `at`, and it is `now` somewhere else. 0 if it is still there.
 */
export function scrollLost(before: number, at: number, now: number): number {
  return Math.abs(now - at) < 1 ? 0 : at - before;
}
