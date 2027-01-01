// The Tree page (Tree view spec): which tasks a preset's tree holds, and how they nest.
import { findLoops, type Loop } from './graph/analysis.ts';
import type { Graph } from './graph/graph.ts';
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
function reachedFrom(from: Iterable<Id>, step: (id: Id) => Id[]): Set<Id> {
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
function openSteps(graph: Graph, follows: (l: Link) => boolean) {
  const isOpen = (id: Id) => graph.tasks.get(id)?.completedAt === null;
  const counts = (l: Link) => follows(l) && isOpen(l.prerequisiteId) && isOpen(l.postrequisiteId);
  return {
    after: (id: Id) => (graph.outgoing.get(id) ?? []).filter(counts).map((l) => l.postrequisiteId),
    before: (id: Id) => (graph.incoming.get(id) ?? []).filter(counts).map((l) => l.prerequisiteId),
  };
}

/** Which tasks the tree holds, in no order. */
function holdTasks(input: PresetInput, preset: BasePreset, view: PresetView, prepared: Prepared) {
  const { visibleTasks, graph, nextUp } = prepared;
  const loops = findLoops(graph);
  const steps = openSteps(graph, treeLinkTest(loops));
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

/** Whether the preset has the task, but its filters or toggles hide it on this page: on Tree, the tree doesn't hold it. */
export function isHiddenHere(input: PresetInput, preset: BasePreset, view: PresetView, taskId: Id, page: Page): boolean {
  const prepared = prepare(input);
  const task = prepared.visibleTasks.find((t) => t.id === taskId);
  if (task === undefined || !matcher(input, preset, prepared)(task)) return false;
  return page === 'tree' ? !holdTasks(input, preset, view, prepared).holds(taskId) : !showTest(input, preset, view, prepared)(task);
}
