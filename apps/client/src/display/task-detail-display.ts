import type { Me } from '@tdl/app-core';
import {
  can,
  canMoveTask,
  dateValueText,
  findLoops,
  nextUpTaskIds,
  openHardPrerequisites,
  parseDateValue,
  parseDuration,
  prerequisiteProgress,
  redundantLinkIds,
  taskDates,
  userGraph,
  type DateContext,
  type DateValue,
  type Graph,
  type Id,
  type Link,
  type List,
  type Person,
  type Progress,
  type Task,
} from '@tdl/domain';
import { accessData, type DeviceState } from '@tdl/sync';
import { listChip } from './preset-display.ts';
import {
  durationText,
  fullDateText,
  scheduleText,
  type DateTextOptions,
  type Text,
} from './date-text.ts';
import { hasShareActions, shareView } from './sharing-display.ts';
import type { ListChip } from './task-display.ts';

// What task detail shows, worked out from the replica's state: the task, its list and where it
// can move, and its linked tasks. Only tasks the user can see are shown (Sharing spec).

/** A list's owner when it isn't the user: their name once the app core knows it. */
export interface ListOwner {
  id: Id;
  person: Person | null;
}

/** A list in task detail: its chip, and who owns it when it isn't the user. */
export type DetailList = ListChip & { owner: ListOwner | null };

export interface LinkedTask {
  linkId: Id;
  /** The task at the other end of the link. */
  taskId: Id;
  title: string;
  /** Why the link exists, as the user wrote it; '' when there's none. */
  reason: string;
  done: boolean;
  nextUp: boolean;
  /** How many of the linked task's own hard prerequisites are open (its badge). */
  openPrerequisites: number;
  inLoop: boolean;
  redundant: boolean;
  /** The user may edit the link's reason or unlink it: they may edit the tasks at both ends. */
  editable: boolean;
}

/** A date passed down from a postrequisite, and the task it comes from. */
export interface ImpliedView {
  value: DateValue;
  fromTaskId: Id;
  fromTitle: string;
}

/** A task's dates, as stored (the pickers' form) and as worked out from the graph. */
export interface DetailDates {
  schedule: string | null;
  duration: string | null;
  deadline: string | null;
  prioritizeDate: string | null;
  impliedDeadline: ImpliedView | null;
  impliedPrioritizeDate: ImpliedView | null;
  overdue: boolean;
  /** Which deadline is the overdue one: the task's own, or the implied one when that is the earlier. */
  overdueOn: 'deadline' | 'implied' | null;
  highPriority: boolean;
  /** Prerequisites scheduled after the task, by title. */
  scheduledAfter: { taskId: Id; title: string }[];
}

export interface TaskDetailView {
  id: Id;
  title: string;
  notes: string;
  done: boolean;
  /** The user may change the task: its title, notes, completion and links. */
  editable: boolean;
  /** The sharing dialog has something for the user to do. */
  canShare: boolean;
  /** The user may delete it (move it to the Trash): its list's owner or an editor of the list. */
  canDelete: boolean;
  /** The task's list, or null for a task shared on its own whose list isn't on the device. */
  list: DetailList | null;
  /** The other lists the user may move the task to, by title. */
  moveTo: DetailList[];
  /** How its prerequisites, directly or through others, have got; null when it has none. */
  progress: Progress | null;
  /** How many of its direct hard prerequisites are open (the "1 open prerequisite" badge). */
  openPrerequisites: number;
  /** By title. */
  prerequisites: LinkedTask[];
  /** By title. */
  postrequisites: LinkedTask[];
  dates: DetailDates;
}

export const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** A list as pickers show it: its chip, and who owns it when it isn't the user. */
export function detailListOf(list: List, me: Me, people: ReadonlyMap<Id, Person>): DetailList {
  return {
    ...listChip(list),
    owner:
      list.ownerId === me.userId
        ? null
        : { id: list.ownerId, person: people.get(list.ownerId) ?? null },
  };
}

/**
 * Task detail for `taskId`, or null if the user can't see it (or it isn't on the device).
 * `people` are the names the app core knows, for the owners of shared lists.
 */
export function taskDetailView(
  state: DeviceState,
  me: Me,
  taskId: Id,
  people: ReadonlyMap<Id, Person>,
  ctx: DateContext,
): TaskDetailView | null {
  const access = accessData(state);
  const task = state.tasks.get(taskId);
  if (task === undefined || !can(access, me.userId, 'view', taskId)) return null;

  const detailList = (list: List): DetailList => detailListOf(list, me, people);
  const list = state.lists.get(task.listId);
  const moveTo = [...state.lists.values()]
    .filter((other) => other.id !== task.listId)
    .filter((other) => canMoveTask(access, me.userId, taskId, other.id))
    .sort((a, b) => a.title.localeCompare(b.title) || byText(a.id, b.id))
    .map(detailList);

  const graph = userGraph(access, state.tasks.values(), state.links.values(), me.userId);
  const nextUp = nextUpTaskIds(graph);
  const editable = can(access, me.userId, 'edit', taskId);
  const linked = linkedTasks(graph, nextUp, (id) => editable && can(access, me.userId, 'edit', id));
  const progress = prerequisiteProgress(graph, taskId, nextUp);
  return {
    id: task.id,
    title: task.title,
    notes: task.notes,
    done: task.completedAt !== null,
    editable,
    canShare: hasShareActions(shareView(state, me.userId, { kind: 'task', id: taskId })),
    canDelete: can(access, me.userId, 'deleteTask', taskId),
    list: list === undefined ? null : detailList(list),
    moveTo,
    progress: progress.total === 0 ? null : progress,
    openPrerequisites: openHardPrerequisites(graph, taskId).length,
    prerequisites: linked(graph.incoming.get(taskId) ?? [], (l) => l.prerequisiteId),
    postrequisites: linked(graph.outgoing.get(taskId) ?? [], (l) => l.postrequisiteId),
    dates: detailDates(graph, task, ctx),
  };
}

function detailDates(graph: Graph, task: Task, ctx: DateContext): DetailDates {
  const computed = taskDates(graph, ctx).get(task.id);
  const title = (id: Id): string => graph.tasks.get(id)?.title ?? '';
  const implied = (
    from: { value: DateValue; fromTaskId: Id } | null | undefined,
  ): ImpliedView | null => (from == null ? null : { ...from, fromTitle: title(from.fromTaskId) });
  return {
    schedule: task.schedule,
    duration: task.duration,
    deadline: task.deadline,
    prioritizeDate: task.prioritizeDate,
    impliedDeadline: implied(computed?.impliedDeadline),
    impliedPrioritizeDate: implied(computed?.impliedPrioritizeDate),
    overdue: computed?.overdue ?? false,
    overdueOn: overdueOn({
      overdue: computed?.overdue ?? false,
      deadline: task.deadline,
      impliedDeadline: implied(computed?.impliedDeadline),
      effectiveDeadline: computed?.effectiveDeadline ?? null,
    }),
    highPriority: computed?.highPriority ?? false,
    scheduledAfter: (computed?.scheduledAfter ?? [])
      .map((id) => ({ taskId: id, title: title(id) }))
      .sort((a, b) => a.title.localeCompare(b.title) || byText(a.taskId, b.taskId)),
  };
}

/**
 * Which deadline carries the "Overdue" flag: a task is overdue against its effective deadline,
 * the earlier of its own and the implied one (Deadlines spec). The own one wins a tie.
 */
export function overdueOn(d: {
  overdue: boolean;
  deadline: string | null;
  impliedDeadline: ImpliedView | null;
  effectiveDeadline: DateValue | null;
}): 'deadline' | 'implied' | null {
  if (!d.overdue || d.effectiveDeadline === null) return null;
  if (d.impliedDeadline === null) return 'deadline';
  const effective = dateValueText(d.effectiveDeadline);
  if (d.deadline !== null && effective === d.deadline) return 'deadline';
  return effective === dateValueText(d.impliedDeadline.value) ? 'implied' : 'deadline';
}

/** What task detail says about each date, as i18n keys and `Intl` text, with the full dates for hovering. */
export interface DetailDateLines {
  /** The schedule's parts, joined by " · ": its date and time (with range), and a duration that has no end time to show it by. */
  schedule: Text[];
  deadline: Text | null;
  prioritizeDate: Text | null;
  impliedDeadline: { when: Text; fromTaskId: Id; fromTitle: string } | null;
  impliedPrioritizeDate: { when: Text; fromTaskId: Id; fromTitle: string } | null;
  full: { schedule: string | null; deadline: string | null; prioritizeDate: string | null };
}

export function detailDateLines(dates: DetailDates, o: DateTextOptions): DetailDateLines {
  const read = (text: string | null): DateValue | null =>
    text === null ? null : parseDateValue(text);
  const schedule = read(dates.schedule);
  const duration = dates.duration === null ? null : parseDuration(dates.duration);
  const deadline = read(dates.deadline);
  const prioritize = read(dates.prioritizeDate);
  const whenOf = (value: DateValue | null): Text | null =>
    value === null ? null : scheduleText(value, null, o);
  const impliedOf = (from: ImpliedView | null): DetailDateLines['impliedDeadline'] =>
    from === null
      ? null
      : {
          when: scheduleText(from.value, null, o) as Text,
          fromTaskId: from.fromTaskId,
          fromTitle: from.fromTitle,
        };
  const parts: Text[] = [];
  const scheduled = scheduleText(schedule, duration, o);
  if (scheduled !== null) parts.push(scheduled);
  // A date has no end time to show a duration by; a duration with no date stands alone.
  if (duration !== null && schedule?.kind !== 'dateTime') parts.push(durationText(duration));
  const full = (value: DateValue | null): string | null =>
    value === null ? null : fullDateText(value, o);
  return {
    schedule: parts,
    deadline: whenOf(deadline),
    prioritizeDate: whenOf(prioritize),
    impliedDeadline: impliedOf(dates.impliedDeadline),
    impliedPrioritizeDate: impliedOf(dates.impliedPrioritizeDate),
    full: { schedule: full(schedule), deadline: full(deadline), prioritizeDate: full(prioritize) },
  };
}

/**
 * The rows of a task's links, by title, each with its reason and flagged if done, next up,
 * blocked, part of a loop or redundant. `editable` says whether the link to another task can be
 * changed.
 */
function linkedTasks(
  graph: Graph,
  nextUp: ReadonlySet<Id>,
  editable: (otherId: Id) => boolean,
): (links: readonly Link[], other: (l: Link) => Id) => LinkedTask[] {
  const inLoop = new Set(findLoops(graph).flatMap((loop) => loop.linkIds));
  const redundant = redundantLinkIds(graph);
  return (links, other) =>
    links
      .map((l): LinkedTask => {
        const task = graph.tasks.get(other(l));
        return {
          linkId: l.id,
          taskId: other(l),
          title: task?.title ?? '',
          reason: l.reason,
          done: task !== undefined && task.completedAt !== null,
          nextUp: nextUp.has(other(l)),
          openPrerequisites: openHardPrerequisites(graph, other(l)).length,
          inLoop: inLoop.has(l.id),
          redundant: redundant.has(l.id),
          editable: editable(other(l)),
        };
      })
      .sort((a, b) => a.title.localeCompare(b.title) || byText(a.linkId, b.linkId));
}
