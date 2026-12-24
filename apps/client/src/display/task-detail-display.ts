import type { Me } from '@tdl/app-core';
import {
  can,
  canMoveTask,
  findLoops,
  nextUpTaskIds,
  openHardPrerequisites,
  prerequisiteProgress,
  redundantLinkIds,
  userGraph,
  type Graph,
  type Id,
  type Link,
  type List,
  type Person,
  type Progress,
} from '@tdl/domain';
import { accessData, type DeviceState } from '@tdl/sync';
import { listChip } from './preset-display.ts';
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

export interface TaskDetailView {
  id: Id;
  title: string;
  notes: string;
  done: boolean;
  /** The user may change the task: its title, notes, completion and links. */
  editable: boolean;
  /** The sharing dialog has something for the user to do. */
  canShare: boolean;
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
    list: list === undefined ? null : detailList(list),
    moveTo,
    progress: progress.total === 0 ? null : progress,
    openPrerequisites: openHardPrerequisites(graph, taskId).length,
    prerequisites: linked(graph.incoming.get(taskId) ?? [], (l) => l.prerequisiteId),
    postrequisites: linked(graph.outgoing.get(taskId) ?? [], (l) => l.postrequisiteId),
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
