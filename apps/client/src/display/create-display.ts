import type { Me, TaskHit } from '@tdl/app-core';
import {
  activeFilters,
  filterDefaults,
  groupDefaults,
  linkCheckerFor,
  listIdOfPreset,
  presetView,
  sameTitle,
  tagIdOfPreset,
  type DateField,
  type Id,
  type LinkRejection,
  type Person,
  type PresetId,
  type Settings,
  type Task,
} from '@tdl/domain';
import { accessData, tagIdsOf, type DeviceState } from '@tdl/sync';
import { listControls } from './sharing-display.ts';
import { byText, detailListOf, type DetailList } from './task-detail-display.ts';

// What the create dialog starts with and shows (Create a task spec): the list a new task goes
// to, the lists it can go to instead, and the possible duplicates of what's typed.

/**
 * Where the create dialog was opened from: anywhere (`plain`), over the page of `presetId`, or null
 * for a page that isn't a preset's; or from task detail, to create a prerequisite or postrequisite
 * of `taskId` (`linked`); or to convert one of its subtasks into a prerequisite task (`fromSubtask`).
 */
export type CreateContext =
  | { kind: 'plain'; presetId: PresetId | null; title?: string }
  | { kind: 'linked'; taskId: Id; side: LinkSide }
  | { kind: 'fromSubtask'; taskId: Id; subtaskId: Id };

/** The title the box starts with: search's "Add task ‹text›" passes the text; otherwise empty. */
export function initialTitle(context: CreateContext): string {
  return context.kind === 'plain' ? (context.title ?? '') : '';
}

/** What converting a subtask starts with: its title, and the original's dates, as stored, and tags. */
export interface SubtaskPrefill {
  title: string;
  dates: Pick<Task, DateField>;
  /** Those of the original's tags that the user can see. */
  tagIds: Id[];
}

/** The prefill for converting the context's subtask, or null for other contexts or a gone subtask. */
export function subtaskPrefill(context: CreateContext, state: DeviceState): SubtaskPrefill | null {
  if (context.kind !== 'fromSubtask') return null;
  const subtask = state.subtasks.get(context.subtaskId);
  const task = state.tasks.get(context.taskId);
  if (subtask === undefined || task === undefined) return null;
  const { schedule, duration, deadline, prioritizeDate } = task;
  return {
    title: subtask.title,
    dates: { schedule, duration, deadline, prioritizeDate },
    tagIds: [...tagIdsOf(state, task.id)].filter((id) => state.tags.has(id)),
  };
}

/** Which side of the linked task a new or chosen task goes: before it, or after it. */
export type LinkSide = 'prerequisite' | 'postrequisite';

/** The two ends of a link between `taskId` and `otherId`, the other on `side` of it. */
export function linkEnds(
  link: { taskId: Id; side: LinkSide },
  otherId: Id,
): { prerequisiteId: Id; postrequisiteId: Id } {
  return link.side === 'prerequisite'
    ? { prerequisiteId: otherId, postrequisiteId: link.taskId }
    : { prerequisiteId: link.taskId, postrequisiteId: otherId };
}

/** Whether the user may add tasks to the list (false for one not on the device). */
function canAddTo(state: DeviceState, me: Me, listId: Id): boolean {
  return listControls(state, me.userId, listId).addTasks;
}

/**
 * What a new task gets from the preset's page: its own list or tag (unless deleted) first, then the
 * list and tags filtered for. Of tags with the same title, only the first.
 */
function presetDefaults(
  preset: PresetId,
  state: DeviceState,
  settings: Settings,
): { listId: Id | null; tagIds: Id[] } {
  const view = presetView(settings, preset);
  const filtered =
    view.filterAdvanced === null
      ? filterDefaults(activeFilters(preset, view, state), settings.tagOrder, state)
      : groupDefaults(view.filterAdvanced, settings.tagOrder, state);
  const tag = state.tags.get(tagIdOfPreset(preset) ?? '');
  const tagIds =
    tag === undefined
      ? filtered.tagIds
      : [
          tag.id,
          ...filtered.tagIds.filter((id) => !sameTitle(state.tags.get(id)?.title ?? '', tag.title)),
        ];
  return { listId: listIdOfPreset(preset) ?? filtered.listId, tagIds };
}

/**
 * What a new task starts with: the list of the preset or its filters, or the linked task's, when
 * the user may add to it, otherwise the default list; and the tags of the preset and its filters.
 */
export function createDefaults(
  context: CreateContext,
  state: DeviceState,
  me: Me,
  settings: Settings,
): { listId: Id; tagIds: Id[] } {
  const wanted =
    context.kind !== 'plain'
      ? { listId: state.tasks.get(context.taskId)?.listId ?? null, tagIds: [] }
      : context.presetId === null
        ? { listId: null, tagIds: [] }
        : presetDefaults(context.presetId, state, settings);
  const { listId, tagIds } = wanted;
  return {
    listId: listId !== null && canAddTo(state, me, listId) ? listId : me.defaultListId,
    tagIds,
  };
}

/**
 * The list of the preset in a page's address (`presetId`), or null when it has none, as on a tag's
 * page: new tasks then go to the default list.
 */
export function presetListIdOf(presetId: unknown): Id | null {
  return typeof presetId === 'string' ? listIdOfPreset(presetId as PresetId) : null;
}

/** The tag of the preset in a page's address (`presetId`), or null when it has none. */
export function presetTagIdOf(presetId: unknown): Id | null {
  return typeof presetId === 'string' ? tagIdOfPreset(presetId as PresetId) : null;
}

/**
 * Whether + Add task is offered on a page: anywhere tasks go to the default list; on a list only
 * if the user may add to it (not, say, a list they only view); and on a tag only if it's on the
 * device (not one deleted, or not loaded yet).
 */
export function canAddHere(
  state: DeviceState,
  me: Me,
  presetListId: Id | null,
  presetTagId: Id | null,
): boolean {
  if (presetTagId !== null) return state.tags.has(presetTagId);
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

/** A match offered to link (Link tasks spec), disabled with the reason it can't be. */
export interface LinkCandidate {
  taskId: Id;
  disabled: LinkRejection['code'] | null;
}

/**
 * Each of `hits` still on the device, in order, as a task to link on the context's side of its
 * task: disabled when the link would be refused (the task itself, already linked, a loop, a
 * redundant link, a recurring task, or a task the user can't edit), by the rules the user's own graph gives.
 */
export function linkCandidates(
  hits: TaskHit[],
  context: Extract<CreateContext, { kind: 'linked' }>,
  state: DeviceState,
  me: Me,
): LinkCandidate[] {
  const check = linkCheckerFor(
    accessData(state),
    state.tasks.values(),
    state.links.values(),
    me.userId,
    { tasks: state.trash.tasks.values(), links: state.trash.links.values() },
  );
  const candidates: LinkCandidate[] = [];
  for (const { taskId } of hits) {
    if (!state.tasks.has(taskId)) continue;
    const { prerequisiteId, postrequisiteId } = linkEnds(context, taskId);
    const result = check(prerequisiteId, postrequisiteId);
    candidates.push({ taskId, disabled: result.ok ? null : result.rejection.code });
  }
  return candidates;
}

/** The translation keys of why a candidate can't be linked (checked by keys.test.ts). */
export const CANT_LINK_KEYS = [
  'create.cantLink.self',
  'create.cantLink.not-editable',
  'create.cantLink.recurring',
  'create.cantLink.exists',
  'create.cantLink.cycle',
  'create.cantLink.redundantBefore',
  'create.cantLink.redundantAfter',
] as const;

/**
 * Why a candidate can't be linked, as a translation key. A redundant prerequisite already comes
 * before the task, a redundant postrequisite already after it.
 */
export function cantLinkKey(
  code: LinkRejection['code'],
  side: LinkSide,
): (typeof CANT_LINK_KEYS)[number] {
  if (code === 'redundant') {
    return side === 'prerequisite'
      ? 'create.cantLink.redundantBefore'
      : 'create.cantLink.redundantAfter';
  }
  return `create.cantLink.${code}`;
}
