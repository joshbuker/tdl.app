import type { Me, TaskHit } from '@tdl/app-core';
import { listIdOfPreset, type Id, type Person, type PresetId, type Settings } from '@tdl/domain';
import type { DeviceState } from '@tdl/sync';
import { listControls } from './sharing-display.ts';
import { byText, detailListOf, type DetailList } from './task-detail-display.ts';

// What the create dialog starts with and shows (Create a task spec): the list a new task goes
// to, the lists it can go to instead, and the possible duplicates of what's typed.

/**
 * Where the create dialog was opened from: anywhere (`plain`), on a preset whose own list is
 * `presetListId` (null for one without, such as Inbox or All tasks); or from task detail, to
 * create a prerequisite or postrequisite of `taskId` (`linked`).
 */
export type CreateContext =
  | { kind: 'plain'; presetListId: Id | null }
  | { kind: 'linked'; taskId: Id; side: 'prerequisite' | 'postrequisite' };

/** Whether the user may add tasks to the list (false for one not on the device). */
function canAddTo(state: DeviceState, me: Me, listId: Id): boolean {
  return listControls(state, me.userId, listId).addTasks;
}

/**
 * What a new task starts with: the preset's list, or the linked task's, when the user may add to
 * it; otherwise the default list.
 */
export function createDefaults(
  context: CreateContext,
  state: DeviceState,
  me: Me,
  settings: Settings,
): { listId: Id } {
  // Later plans' defaults (a default date, say) come from the settings; the list doesn't.
  void settings;
  const wanted =
    context.kind === 'plain'
      ? context.presetListId
      : (state.tasks.get(context.taskId)?.listId ?? null);
  return {
    listId: wanted !== null && canAddTo(state, me, wanted) ? wanted : me.defaultListId,
  };
}

/** The list of the preset in a page's address (`presetId`), or null when it has none. */
export function presetListIdOf(presetId: unknown): Id | null {
  return typeof presetId === 'string' ? listIdOfPreset(presetId as PresetId) : null;
}

/**
 * Whether + Add task is offered on a page: anywhere tasks go to the default list, and on a list
 * only if the user may add to it (not, say, a list they only view).
 */
export function canAddHere(state: DeviceState, me: Me, presetListId: Id | null): boolean {
  return presetListId === null || canAddTo(state, me, presetListId);
}

/** The lists a new task can go to: those the user may add to, by title. */
export function createListOptions(
  state: DeviceState,
  me: Me,
  people: ReadonlyMap<Id, Person>,
): DetailList[] {
  return [...state.lists.values()]
    .filter((list) => canAddTo(state, me, list.id))
    .sort((a, b) => a.title.localeCompare(b.title) || byText(a.id, b.id))
    .map((list) => detailListOf(list, me, people));
}

/** A possible duplicate: an existing task whose title matches what's typed. */
export interface DuplicateRow {
  taskId: Id;
  title: string;
  done: boolean;
  /** Its list's title, or null for a task shared on its own whose list isn't on the device. */
  list: string | null;
}

export interface DuplicatesView {
  /** At most the limit, in the order found: open tasks first, then done ones (TaskSearch.titles). */
  rows: DuplicateRow[];
  /** How many matched in all. */
  total: number;
  /** How many matched beyond those shown. */
  more: number;
}

/** The possible duplicates to show, at most `limit` of `hits`, from TaskSearch.titles. */
export function duplicateRows(hits: TaskHit[], state: DeviceState, limit: number): DuplicatesView {
  const found: DuplicateRow[] = [];
  for (const hit of hits) {
    const task = state.tasks.get(hit.taskId);
    if (task === undefined) continue;
    found.push({
      taskId: task.id,
      title: task.title,
      done: task.completedAt !== null,
      list: state.lists.get(task.listId)?.title ?? null,
    });
  }
  const rows = found.slice(0, limit);
  return { rows, total: found.length, more: found.length - rows.length };
}
