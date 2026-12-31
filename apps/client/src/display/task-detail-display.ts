import type { Me } from '@tdl/app-core';
import {
  can,
  canMoveTask,
  canRestore,
  daysLeft,
  dateValueText,
  findLoops,
  isRecurring,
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
  type LinkKind,
  type List,
  type Person,
  type Progress,
  type Recurrence,
  type Task,
  type TrashMark,
  withTrashedAsCompleted,
} from '@tdl/domain';
import { accessData, listTrashMark, type DeviceState } from '@tdl/sync';
import { listChip } from './preset-display.ts';
import {
  durationText,
  fullDateText,
  scheduleText,
  type DateTextOptions,
  type Text,
} from './date-text.ts';
import { recurrenceText } from './recurrence-text.ts';
import { hasShareActions, peopleLabel, shareView } from './sharing-display.ts';
import { TRASH_PEOPLE_KEYS } from './trash-display.ts';
import {
  byLinkedTitle,
  idealAfter,
  tagChips,
  type IdealAfter,
  type ListChip,
  type TagChip,
  type ViewContext,
} from './task-display.ts';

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
  /** Hard ("Required" on screen) or soft ("Preferred"). */
  kind: LinkKind;
  /** Why the link exists, as the user wrote it; '' when there's none. */
  reason: string;
  done: boolean;
  nextUp: boolean;
  /** How many of the linked task's own hard prerequisites are open (its badge). */
  openPrerequisites: number;
  inLoop: boolean;
  redundant: boolean;
  /** The user may change the link's kind or reason, or unlink it: they may edit the tasks at both ends. */
  editable: boolean;
  /** One end repeats, so the link blocks nothing and is ignored (Recurring tasks spec). */
  ignored: boolean;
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
  /** How it repeats, as stored: kept even without a schedule, which stops it repeating. */
  recurrence: Recurrence | null;
  /** The occurrence it is on, which the schedule may have been moved from. */
  occurrence: string | null;
  /** It repeats now: it has a rule and a schedule. */
  recurring: boolean;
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

/** What task detail says of a task in the Trash, and what it offers there. */
export interface DetailTrash {
  /** When it was trashed (or its list, for a task trashed with its list). */
  at: string;
  /** Who trashed it, as the Trash page names them: "you", their name, or "someone". */
  trashedBy: { key: string } | { text: string };
  daysLeft: number;
  /** The user may restore it (for a task in a trashed list, restoring the list). */
  restorable: boolean;
  /** The user may permanently delete it: never a task in a trashed list, which goes with it. */
  deletable: boolean;
  /** The trashed list it's in, which restoring it restores too; null when trashed on its own. */
  listTitle: string | null;
}

export interface TaskDetailView {
  id: Id;
  title: string;
  notes: string;
  done: boolean;
  /** The user may change the task: its title, notes, completion and links. */
  editable: boolean;
  /** "+ Add prerequisite/postrequisite" is offered: editable, and it doesn't repeat (a recurring task can't be linked). */
  canAddLinks: boolean;
  /** In the Trash: read-only, even when there's no notice to show (`trash` null). */
  inTrash: boolean;
  /** The sharing dialog has something for the user to do. */
  canShare: boolean;
  /** The user may delete it (move it to the Trash): its list's owner or an editor of the list. */
  canDelete: boolean;
  /** The task's list, or null for a task shared on its own whose list isn't on the device. */
  list: DetailList | null;
  /** The other lists the user may move the task to, by title. */
  moveTo: DetailList[];
  /** Its tags, in the user's order. */
  tags: TagChip[];
  /** How its prerequisites, directly or through others, have got; null when it has none. */
  progress: Progress | null;
  /** How many of its direct hard prerequisites are open (the "1 open prerequisite" badge). */
  openPrerequisites: number;
  /** What the user would like done first; see `idealAfter`. */
  idealAfter: IdealAfter | null;
  /**
   * The task repeats and a link touches it (made by merged changes, as a recurring task can't be
   * linked): its links are ignored, and the flag offers to remove them or stop repeating.
   */
  repeatsWithLinks: boolean;
  /** The user may remove at least one of those links (the flag's "Remove links" is offered). */
  canRemoveLinks: boolean;
  /** By title. */
  prerequisites: LinkedTask[];
  /** By title. */
  postrequisites: LinkedTask[];
  dates: DetailDates;
  /** It repeats now: it has a rule and a schedule (`isRecurring`). */
  recurring: boolean;
  /**
   * The Trash notice: who, when, days left, Restore. Null for a live task, and for one trashed
   * only through a list that isn't on the device (`inTrash` still says it's in the Trash).
   */
  trash: DetailTrash | null;
}

/**
 * What a subtask edit refused because its task is in the Trash says (checked by keys.test.ts).
 * The task's own fields still save to the trashed copy (design: edits to a trashed task apply).
 */
export const NOT_SAVED_IN_TRASH_KEY = 'task.notSavedInTrash';

export const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** A list as pickers show it: its chip, and who owns it when it isn't the user. */
export function detailListOf(
  list: List,
  me: Pick<Me, 'userId'>,
  people: ReadonlyMap<Id, Person>,
): DetailList {
  return {
    ...listChip(list),
    owner:
      list.ownerId === me.userId
        ? null
        : { id: list.ownerId, person: people.get(list.ownerId) ?? null },
  };
}

/** Whether the user can change the task: not in the Trash, or once it's gone from the device. */
export function canEditTask(state: DeviceState, me: Me, taskId: Id): boolean {
  return state.tasks.has(taskId) && can(accessData(state), me.userId, 'edit', taskId);
}

/** The other lists the user may move a task to, by title: none for one in the Trash. */
function moveTargets(
  state: DeviceState,
  me: Pick<Me, 'userId'>,
  taskId: Id,
  people: ReadonlyMap<Id, Person>,
): DetailList[] {
  const task = state.tasks.get(taskId);
  if (task === undefined) return [];
  const access = accessData(state);
  return [...state.lists.values()]
    .filter((list) => list.id !== task.listId)
    .filter((list) => canMoveTask(access, me.userId, taskId, list.id))
    .sort((a, b) => a.title.localeCompare(b.title) || byText(a.id, b.id))
    .map((list) => detailListOf(list, me, people));
}

/**
 * The lists a title being edited can name: those the task can move to, and its own. And those in
 * `before`, which it could name when the typing started, while they are on the device: saving then
 * says that the task can't move there any more, rather than leaving their names in the title.
 */
export function titleLists(
  state: DeviceState,
  me: Pick<Me, 'userId'>,
  taskId: Id,
  people: ReadonlyMap<Id, Person>,
  before: readonly Id[] = [],
): DetailList[] {
  const own = state.lists.get(state.tasks.get(taskId)?.listId ?? '');
  const others = moveTargets(state, me, taskId, people);
  const now = own === undefined ? others : [detailListOf(own, me, people), ...others];
  const given = new Set(now.map(({ id }) => id));
  const earlier = before
    .filter((id) => !given.has(id))
    .flatMap((id) => state.lists.get(id) ?? [])
    .map((list) => detailListOf(list, me, people));
  return [...now, ...earlier];
}

/** Whether the task can go to a list made for it: the user's own, so only from one of theirs. */
export function canMoveToNewList(state: DeviceState, me: Pick<Me, 'userId'>, taskId: Id): boolean {
  return state.lists.get(state.tasks.get(taskId)?.listId ?? '')?.ownerId === me.userId;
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
  ctx: ViewContext,
): TaskDetailView | null {
  const access = accessData(state);
  const live = state.tasks.get(taskId);
  const trashed = live === undefined ? state.trash.tasks.get(taskId) : undefined;
  const task = live ?? trashed;
  if (task === undefined || !can(access, me.userId, 'view', taskId)) return null;

  const list = state.lists.get(task.listId) ?? state.trash.lists.get(task.listId);
  // A trashed task is read-only (Delete a task spec): nothing to change, move, share or delete.
  const inTrash = trashed !== undefined;

  // A trashed task's links are in the Trash with it, and so may their other ends be. Trashed
  // tasks count as completed in the graph, as everywhere (they block nothing); `records` keeps
  // their own completion for the rows.
  const graphTasks = inTrash
    ? [...withTrashedAsCompleted(state.tasks.values(), state.trash.tasks.values())]
    : [...state.tasks.values()];
  const graphLinks = inTrash
    ? [...state.links.values(), ...state.trash.links.values()]
    : [...state.links.values()];
  // Flags (blocked, next up, loops) come from the graph that ignores links with a repeating end;
  // the rows come from one that keeps them, so those links are still listed, as ignored.
  const graph = userGraph(access, graphTasks, graphLinks, me.userId);
  const rowGraph = userGraph(access, graphTasks, graphLinks, me.userId, {
    keepRecurringLinks: true,
  });
  const records = (id: Id): Task | undefined => state.tasks.get(id) ?? state.trash.tasks.get(id);
  const nextUp = nextUpTaskIds(graph);
  const editable = canEditTask(state, me, taskId);
  const linked = linkedTasks(
    graph,
    rowGraph,
    nextUp,
    (id) => editable && can(access, me.userId, 'edit', id),
    records,
  );
  const progress = prerequisiteProgress(graph, taskId, nextUp);
  return {
    id: task.id,
    title: task.title,
    notes: task.notes,
    done: task.completedAt !== null,
    editable,
    canAddLinks: editable && !isRecurring(task),
    inTrash,
    canShare:
      !inTrash && hasShareActions(shareView(state, me.userId, { kind: 'task', id: taskId })),
    canDelete: !inTrash && can(access, me.userId, 'deleteTask', taskId),
    list: list === undefined ? null : detailListOf(list, me, people),
    moveTo: moveTargets(state, me, taskId, people),
    tags: tagChips(state, taskId, ctx.tagOrder),
    progress: progress.total === 0 ? null : progress,
    openPrerequisites: openHardPrerequisites(graph, taskId).length,
    idealAfter: idealAfter(graph, taskId),
    repeatsWithLinks:
      !inTrash &&
      isRecurring(task) &&
      [...rowGraph.links.values()].some(
        (l) =>
          state.links.has(l.id) && (l.prerequisiteId === taskId || l.postrequisiteId === taskId),
      ),
    canRemoveLinks:
      !inTrash &&
      [...rowGraph.links.values()].some(
        (l) =>
          state.links.has(l.id) &&
          (l.prerequisiteId === taskId || l.postrequisiteId === taskId) &&
          can(access, me.userId, 'edit', l.prerequisiteId) &&
          can(access, me.userId, 'edit', l.postrequisiteId),
      ),
    prerequisites: linked(rowGraph.incoming.get(taskId) ?? [], (l) => l.prerequisiteId),
    postrequisites: linked(rowGraph.outgoing.get(taskId) ?? [], (l) => l.postrequisiteId),
    dates: detailDates(graph, task, ctx),
    recurring: isRecurring(task),
    trash: inTrash ? detailTrash(state, me, trashed, people, ctx.now) : null,
  };
}

/** The Trash notice of a trashed task: its own mark, or its list's when trashed with the list. */
function detailTrash(
  state: DeviceState,
  me: Me,
  task: Task & { trashed: TrashMark | null },
  people: ReadonlyMap<Id, Person>,
  now: Temporal.Instant,
): DetailTrash | null {
  const trashedList = state.trash.lists.get(task.listId);
  // The list's mark, even when the list isn't on the device (the task is granted on its own).
  const listMark = listTrashMark(state, task.listId);
  const mark = task.trashed ?? listMark;
  if (mark === undefined) return null;
  const access = accessData(state);
  const listTrashed = listMark !== undefined;
  const restorable = canRestore(access, me.userId, { type: 'task', id: task.id, listTrashed });
  return {
    at: mark.at,
    trashedBy: peopleLabel(
      people.get(mark.by) ?? null,
      mark.by === me.userId,
      'short',
      TRASH_PEOPLE_KEYS,
    ),
    daysLeft: daysLeft(mark.at, now),
    restorable,
    deletable: restorable && !listTrashed,
    listTitle: trashedList?.title ?? null,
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
    recurrence: task.recurrence,
    occurrence: task.occurrence,
    recurring: isRecurring(task),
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
  /** How the schedule repeats ("Every Sat"), shown with ↻; null when it doesn't. */
  repeat: Text | null;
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
    repeat:
      dates.recurring && dates.recurrence !== null ? recurrenceText(dates.recurrence, o) : null,
  };
}

/**
 * The rows of a task's links, by title, each with its reason and flagged if done, next up,
 * blocked, part of a loop or redundant. `editable` says whether the link to another task can be
 * changed.
 */
function linkedTasks(
  graph: Graph,
  rowGraph: Graph,
  nextUp: ReadonlySet<Id>,
  editable: (otherId: Id) => boolean,
  records: (id: Id) => Task | undefined,
): (links: readonly Link[], other: (l: Link) => Id) => LinkedTask[] {
  const inLoop = new Set(findLoops(graph).flatMap((loop) => loop.linkIds));
  const redundant = redundantLinkIds(graph);
  return (links, other) =>
    links
      .map((l): LinkedTask => {
        // The record itself, not the graph's copy: a trashed task counts as completed there.
        const task = graph.tasks.has(other(l)) ? records(other(l)) : undefined;
        const ends = [rowGraph.tasks.get(l.prerequisiteId), rowGraph.tasks.get(l.postrequisiteId)];
        return {
          linkId: l.id,
          taskId: other(l),
          title: task?.title ?? '',
          kind: l.kind,
          reason: l.reason,
          done: task !== undefined && task.completedAt !== null,
          nextUp: nextUp.has(other(l)),
          openPrerequisites: openHardPrerequisites(graph, other(l)).length,
          inLoop: inLoop.has(l.id),
          redundant: redundant.has(l.id),
          editable: editable(other(l)),
          ignored: ends.some((t) => t !== undefined && isRecurring(t)),
        };
      })
      .sort(byLinkedTitle);
}
