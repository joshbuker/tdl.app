// The Tree page (Tree view spec): which tasks a preset's tree holds, how they nest, and the rows of its open branches.
import { findLoops, openLinkTest, type Loop } from './graph/analysis.ts';
import type { Graph } from './graph/graph.ts';
import { openHardPrerequisites } from './graph/progress.ts';
import type { CreatedTask, Id, Link } from './model.ts';
import {
  datesOfShown,
  matcher,
  prepare,
  presetOrder,
  showTest,
  upcomingDays,
  upcomingItems,
  type Prepared,
  type PresetInput,
  type PresetResult,
} from './presets.ts';
import type { BasePreset, Page, PresetView } from './settings.ts';
import { taskSorter } from './sorting.ts';

/** `after`: under each task, what waits on it. `before`: the tree reversed, with what each task waits on. */
export type TreeDirection = 'after' | 'before';

export interface TreeTasks extends Omit<PresetResult, 'tasks'> {
  /** Every task held, in the order each level lists them. `dates` covers them all. */
  tasks: CreatedTask[];
  /** Those outside the filter, held because they connect two that match. */
  connecting: ReadonlySet<Id>;
  /** Upcoming's tasks that are listed by their own deadline. */
  asDeadline: ReadonlySet<Id>;
  /** Tasks in a flagged loop, among those held. */
  inLoop: ReadonlySet<Id>;
  /** Those of `inLoop` that are roots wherever else they are: matching ones, unless Next up applies. */
  alwaysRoots: ReadonlySet<Id>;
}

/** Which links the tree follows: required ones that aren't part of a loop, so they never lead back to where they started. */
function treeLinkTest(loops: readonly Loop[]): (l: Link) => boolean {
  const loopLinks = new Set(loops.flatMap((loop) => loop.linkIds));
  return (l) => l.kind === 'hard' && !loopLinks.has(l.id);
}

/** Every task that one step or more leads to from any of `from`, found in one walk. */
function reachedFrom(from: Iterable<Id>, step: (id: Id) => readonly Id[]): Set<Id> {
  const reached = new Set<Id>();
  const walk = (ids: Iterable<Id>) => {
    for (const id of ids) for (const next of step(id)) reached.add(next);
  };
  walk(from);
  // Grows while it is walked.
  walk(reached);
  return reached;
}

/** The steps the tree takes between incomplete tasks, to what waits on a task and to what it waits on. */
function openSteps(graph: Graph) {
  const isOpen = openLinkTest(graph);
  const counts = (l: Link) => l.kind === 'hard' && isOpen(l);
  return {
    after: (id: Id) => (graph.outgoing.get(id) ?? []).filter(counts).map((l) => l.postrequisiteId),
    before: (id: Id) => (graph.incoming.get(id) ?? []).filter(counts).map((l) => l.prerequisiteId),
  };
}

/** Which tasks the tree holds, in no order. */
function holdTasks(input: PresetInput, preset: BasePreset, view: PresetView, prepared: Prepared) {
  const { visibleTasks, graph, nextUp } = prepared;
  const loops = findLoops(graph);
  const steps = openSteps(graph);
  const ofPreset = visibleTasks.filter(matcher(input, preset, prepared));
  const matching = ofPreset.filter(showTest(input, preset, { ...view, showBlocked: true }, prepared));
  const incomplete = matching.filter((t) => t.completedAt === null).map((t) => t.id);

  // Next up folds a blocked task under what it waits on, where the tree has that. An advanced filter
  // takes the place of every quick filter, this one too, which stays stored.
  const nextUpApplies = !view.showBlocked && view.filterAdvanced === null;
  let kept = incomplete;
  if (nextUpApplies) {
    const startable = incomplete.filter((id) => nextUp.has(id));
    const waiting = reachedFrom(startable, steps.after);
    kept = incomplete.filter((id) => nextUp.has(id) || waiting.has(id));
  }

  const matched = new Set([...kept, ...matching.filter((t) => t.completedAt !== null).map((t) => t.id)]);
  const before = reachedFrom(kept, steps.before);
  const connecting = new Set([...reachedFrom(kept, steps.after)].filter((id) => before.has(id) && !matched.has(id)));
  const holds = (id: Id) => matched.has(id) || connecting.has(id);
  const inLoop = new Set(loops.flatMap((loop) => loop.taskIds).filter(holds));
  const alwaysRoots = new Set(nextUpApplies ? [] : [...inLoop].filter((id) => matched.has(id)));
  return { ofPreset, holds, connecting, inLoop, alwaysRoots };
}

/** The tasks a preset's tree holds: those it shows, with what Next up folds under others, and the incomplete ones between them. */
export function treeTasks(input: PresetInput, preset: BasePreset, view: PresetView): TreeTasks {
  const prepared = prepare(input);
  const { visibleTasks, graph, allDates, nextUp, today } = prepared;
  const { ofPreset, holds, connecting, inLoop, alwaysRoots } = holdTasks(input, preset, view, prepared);
  const sort = taskSorter(view.sorts, { graph, dates: allDates, timeZone: input.timeZone });
  let tasks = visibleTasks.filter((t) => holds(t.id)).sort(presetOrder(preset));
  let asDeadline = new Set<Id>();
  if (preset === 'upcoming') {
    // One tree in date order. The connecting tasks come last, as most have no day here.
    const items = upcomingItems(
      tasks.filter((t) => !connecting.has(t.id)),
      today,
      input.timeZone,
    );
    const entries = upcomingDays(items, sort, input.timeZone).flatMap((day) => day.entries);
    tasks = [...entries.map((entry) => entry.task), ...sort(tasks.filter((t) => connecting.has(t.id)))];
    asDeadline = new Set(entries.filter((entry) => entry.asDeadline).map((entry) => entry.task.id));
  } else {
    tasks = sort(tasks);
  }
  return {
    tasks,
    connecting,
    asDeadline,
    inLoop,
    alwaysRoots,
    hiddenCount: ofPreset.filter((t) => !holds(t.id)).length,
    nextUp,
    dates: datesOfShown(allDates, tasks),
    graph,
  };
}

/** How the tasks held nest. Every list is in the order of `TreeTasks.tasks`, and a task has no entry where its list would be empty. */
export interface TreeShape {
  roots: readonly Id[];
  children: ReadonlyMap<Id, readonly Id[]>;
  parents: ReadonlyMap<Id, readonly Id[]>;
}

function push(map: Map<Id, Id[]>, key: Id, id: Id): void {
  const ids = map.get(key);
  if (ids === undefined) map.set(key, [id]);
  else ids.push(id);
}

/** A task goes under each task held that it waits on, or reversed under each that waits on it, but never an incomplete one under a completed one. */
export function treeShape(held: TreeTasks, direction: TreeDirection): TreeShape {
  const { graph, tasks, alwaysRoots } = held;
  const follows = treeLinkTest(findLoops(graph));
  const completed = new Map(tasks.map((t) => [t.id, t.completedAt !== null]));
  /** Each task's parents, once each however many links there are, in no order. */
  const above = new Map<Id, Set<Id>>();
  for (const l of graph.links.values()) {
    const [parent, child] = direction === 'after' ? [l.prerequisiteId, l.postrequisiteId] : [l.postrequisiteId, l.prerequisiteId];
    if (!follows(l) || !completed.has(parent) || !completed.has(child)) continue;
    if (completed.get(parent) === true && completed.get(child) === false) continue;
    above.set(child, (above.get(child) ?? new Set()).add(parent));
  }
  // Each is filled in the order of the tasks, so its lists are in that order.
  const children = new Map<Id, Id[]>();
  for (const { id } of tasks) for (const parent of above.get(id) ?? []) push(children, parent, id);
  const parents = new Map<Id, Id[]>();
  for (const { id } of tasks) for (const child of children.get(id) ?? []) push(parents, child, id);
  return { roots: tasks.map((t) => t.id).filter((id) => alwaysRoots.has(id) || !parents.has(id)), children, parents };
}

/** The way down to a task: its root first, the task itself last. */
export type TreePlace = readonly Id[];

export interface OpenBranches {
  places: readonly TreePlace[];
  /** The setting: open anywhere is open everywhere. */
  everywhere: boolean;
}

export interface TreeRow {
  taskId: Id;
  place: TreePlace;
  state: 'leaf' | 'folded' | 'open';
  /** While folded: how many different tasks are anywhere inside. Otherwise 0. */
  inside: number;
  /** For the badge: its open required prerequisites, if the tree shows none of them. Otherwise 0, as for a loop's tasks, which have their own badge. */
  openPrerequisites: number;
  /** The other tasks it is directly under, in the tree's order. */
  elsewhere: readonly Id[];
  /** It is here under a task, and is also a root. */
  alsoRoot: boolean;
}

/** The most rows from open branches. Roots don't count. */
export const MAX_TREE_ROWS = 5000;
/** The most open places kept for each direction. */
export const MAX_OPEN_PLACES = 500;

/** What a stored place opens: the rows whose place ends in `end`, or only the one whose place is exactly that. */
interface PlaceReading {
  end: TreePlace;
  exact: boolean;
}

/** Reads stored places in the tree as it is now, as what was above a task when it was opened may have changed since. */
function placeReader(shape: TreeShape, everywhere: boolean): (stored: TreePlace) => PlaceReading {
  if (everywhere) return (stored) => ({ end: stored.slice(-1), exact: false });
  const roots = new Set(shape.roots);
  const under = new Map<Id, Set<Id>>();
  const isUnder = (child: Id, parent: Id) => {
    let children = under.get(parent);
    if (children === undefined) under.set(parent, (children = new Set(shape.children.get(parent))));
    return children.has(child);
  };
  return (stored) => {
    // The longest end of the place in which each task is still directly above the next.
    let start = stored.length - 1;
    while (start > 0 && isUnder(stored[start] as Id, stored[start - 1] as Id)) start--;
    const end = stored.slice(Math.max(start, 0));
    return { end, exact: end[0] !== undefined && roots.has(end[0]) };
  };
}

/** The ends that open rows, by their last task, then the one above it, and so on up. */
interface EndNode {
  above: Map<Id, EndNode>;
  /** An end starts here, and opens the rows that `PlaceReading.exact` says. */
  opens: 'exact' | 'any' | null;
}

/** Whether any of the readings opens the row at a place. */
function openTest(readings: readonly PlaceReading[]): (place: TreePlace) => boolean {
  const ends: EndNode = { above: new Map(), opens: null };
  for (const { end, exact } of readings) {
    let node = ends;
    for (const id of end.toReversed()) {
      let next = node.above.get(id);
      if (next === undefined) node.above.set(id, (next = { above: new Map(), opens: null }));
      node = next;
    }
    node.opens = exact ? 'exact' : 'any';
  }
  return (place) => {
    let node: EndNode | undefined = ends;
    for (let i = place.length - 1; i >= 0; i--) {
      node = node.above.get(place[i] as Id);
      if (node === undefined) return false;
      if (node.opens === 'any' || (node.opens === 'exact' && i === 0)) return true;
    }
    return false;
  };
}

/** What a row says of its task wherever it is, each worked out once, when a row first needs it. */
function taskFacts(held: TreeTasks, shape: TreeShape) {
  const holds = new Set(held.tasks.map((t) => t.id));
  const memo = (read: (id: Id) => number) => {
    const values = new Map<Id, number>();
    return (id: Id) => {
      let value = values.get(id);
      if (value === undefined) values.set(id, (value = read(id)));
      return value;
    };
  };
  return {
    inside: memo((id) => reachedFrom([id], (from) => shape.children.get(from) ?? []).size),
    openPrerequisites: memo((id) => {
      if (held.inLoop.has(id)) return 0;
      const open = openHardPrerequisites(held.graph, id);
      return open.some((prerequisite) => holds.has(prerequisite)) ? 0 : open.length;
    }),
  };
}

/**
 * The rows to show, from the top down. `limited`: branches that should be open are folded, as the
 * rows from open branches reached `maxRows`. Roots don't count.
 */
export function treeRows(held: TreeTasks, shape: TreeShape, open: OpenBranches, maxRows = MAX_TREE_ROWS): { rows: TreeRow[]; limited: boolean } {
  const isOpen = openTest(open.places.map(placeReader(shape, open.everywhere)));
  const facts = taskFacts(held, shape);
  const roots = new Set(shape.roots);
  const rows: TreeRow[] = [];
  let branchRows = 0;
  let limited = false;
  /** The places still to come, the next one last. */
  const toCome: TreePlace[] = shape.roots.map((id) => [id]).reverse();
  for (let place = toCome.pop(); place !== undefined; place = toCome.pop()) {
    const taskId = place.at(-1) as Id;
    const children = shape.children.get(taskId) ?? [];
    let state: TreeRow['state'] = children.length === 0 ? 'leaf' : 'folded';
    if (state === 'folded' && isOpen(place)) {
      if (branchRows + children.length > maxRows) {
        limited = true;
      } else {
        state = 'open';
        branchRows += children.length;
        for (const child of children.toReversed()) toCome.push([...place, child]);
      }
    }
    const parent = place.at(-2);
    rows.push({
      taskId,
      place,
      state,
      inside: state === 'folded' ? facts.inside(taskId) : 0,
      openPrerequisites: facts.openPrerequisites(taskId),
      elsewhere: (shape.parents.get(taskId) ?? []).filter((id) => id !== parent),
      alsoRoot: parent !== undefined && roots.has(taskId),
    });
  }
  return { rows, limited };
}

const placeKey = (place: TreePlace): string => JSON.stringify(place);

/** The stored places once the one given is opened: it comes first, once. */
export function openPlace(places: readonly TreePlace[], place: TreePlace): TreePlace[] {
  const key = placeKey(place);
  return [place, ...places.filter((stored) => placeKey(stored) !== key)];
}

/** The stored places without any that opens the row at the one given. What is open inside it stays stored. */
export function foldPlace(shape: TreeShape, { places, everywhere }: OpenBranches, place: TreePlace): TreePlace[] {
  const read = placeReader(shape, everywhere);
  return places.filter((stored) => !openTest([read(stored)])(place));
}

/** Each place cut to what follows its last task not in `known`; those with nothing left go, and so do repeats. At most MAX_OPEN_PLACES, newest first. */
export function trimPlaces(places: readonly TreePlace[], known: ReadonlySet<Id>): TreePlace[] {
  const trimmed = new Map<string, TreePlace>();
  for (const stored of places) {
    const place = stored.slice(stored.findLastIndex((id) => !known.has(id)) + 1);
    const key = placeKey(place);
    if (place.length > 0 && !trimmed.has(key)) trimmed.set(key, place);
  }
  return [...trimmed.values()].slice(0, MAX_OPEN_PLACES);
}

/** Whether the preset has the task, but its filters or toggles hide it on this page: on Tree, the tree doesn't hold it. */
export function isHiddenHere(input: PresetInput, preset: BasePreset, view: PresetView, taskId: Id, page: Page): boolean {
  const prepared = prepare(input);
  const task = prepared.visibleTasks.find((t) => t.id === taskId);
  if (task === undefined || !matcher(input, preset, prepared)(task)) return false;
  return page === 'tree' ? !holdTasks(input, preset, view, prepared).holds(taskId) : !showTest(input, preset, view, prepared)(task);
}
