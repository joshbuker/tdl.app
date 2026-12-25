import type { NoticeText, UndoController } from '@tdl/app-core';
import {
  can,
  openHardPrerequisites,
  isRecurring,
  nextOccurrence,
  userGraph,
  type Graph,
  type Id,
  type OccurrenceContext,
  type Validated,
} from '@tdl/domain';
import { accessData, type DeviceState, type EditOptions, type Replica } from '@tdl/sync';
import { notices } from '../shell/notices.ts';

// Completing a task with open hard prerequisites (Complete a task spec): the user is warned
// first, and can complete the task alone, complete the prerequisites too, or unlink them. Whatever
// they choose is one action, so one Undo reverts all of it (Undo spec).

export type CompleteChoice =
  { kind: 'alone' } | { kind: 'completeToo'; ids: Id[] } | { kind: 'unlink'; ids: Id[] };

/** What completing needs first: nothing, or the warning listing these prerequisites. */
export function beforeCompleting(
  g: Graph,
  taskId: Id,
): { kind: 'complete' } | { kind: 'warn'; prerequisiteIds: Id[] } {
  const open = openHardPrerequisites(g, taskId);
  return open.length === 0 ? { kind: 'complete' } : { kind: 'warn', prerequisiteIds: open };
}

/** One prerequisite in the warning. `editable`: the user may complete or unlink it. */
export interface PrerequisiteChoice {
  id: Id;
  title: string;
  editable: boolean;
}

/** The warning shown before completing a blocked task. */
export interface BlockedWarning {
  taskId: Id;
  title: string;
  /** By title. */
  prerequisites: PrerequisiteChoice[];
}

/**
 * The warning for completing `taskId`, or null when it can be completed at once. Only the
 * prerequisites the user can see count, and only direct ones (Plan 1b design).
 */
export function blockedWarning(state: DeviceState, userId: Id, taskId: Id): BlockedWarning | null {
  const access = accessData(state);
  const g = userGraph(access, state.tasks.values(), state.links.values(), userId);
  const next = beforeCompleting(g, taskId);
  if (next.kind === 'complete') return null;
  const prerequisites = next.prerequisiteIds
    .map((id) => ({
      id,
      title: g.tasks.get(id)?.title ?? '',
      editable: can(access, userId, 'edit', id),
    }))
    .sort((a, b) => a.title.localeCompare(b.title) || (a.id < b.id ? -1 : 1));
  return { taskId, title: g.tasks.get(taskId)?.title ?? '', prerequisites };
}

/** The Undo notice for completing `title` with `choice`. */
function noticeFor(title: string, choice: CompleteChoice): NoticeText {
  if (choice.kind === 'alone' || choice.ids.length === 0) return notices.completed(title);
  return choice.kind === 'completeToo'
    ? notices.completedWith(title, choice.ids.length)
    : notices.completedUnlinking(title, choice.ids.length);
}

/**
 * What a recurring task needs: when it is, in the account's zone, and how to say its next date
 * (the notice names it, and notice parameters are plain text).
 */
export interface RecurringContext {
  ctx: OccurrenceContext;
  dateText: (value: string) => string;
}

const notRecurring: Validated<void> = { ok: false, errors: [{ field: 'taskId', code: 'invalid' }] };

/**
 * Completes or skips the current occurrence of a recurring task as one held action: it moves to
 * the next one, and the notice names it. `invalid` when the task doesn't recur or is completed.
 */
async function moveOn(
  undo: UndoController,
  replica: Replica,
  taskId: Id,
  result: 'completed' | 'skipped',
  { ctx, dateText }: RecurringContext,
): Promise<Validated<void>> {
  const task = replica.state().tasks.get(taskId);
  if (task === undefined || task.completedAt !== null || !isRecurring(task)) return notRecurring;
  const next = dateText(nextOccurrence(task, ctx));
  const notice =
    result === 'completed'
      ? notices.nextOccurrence(task.title, next)
      : notices.skipped(task.title, next);
  return undo.edit(notice, async (options) => {
    const moved = await replica.completeOccurrence(taskId, result, ctx, options);
    return moved.ok ? { ok: true as const, value: undefined } : moved;
  });
}

/** "Skip this occurrence": the task moves to its next occurrence without completing the one it was on. */
export function skipOccurrence(
  undo: UndoController,
  replica: Replica,
  taskId: Id,
  ctx: OccurrenceContext,
  dateText: (value: string) => string,
): Promise<Validated<void>> {
  return moveOn(undo, replica, taskId, 'skipped', { ctx, dateText });
}

/** "Complete forever": completes a recurring task for good; its rule stays, so Undo or reopening brings it back. */
export async function completeForever(
  undo: UndoController,
  replica: Replica,
  taskId: Id,
  ctx: OccurrenceContext,
): Promise<Validated<void>> {
  const task = replica.state().tasks.get(taskId);
  if (task === undefined || task.completedAt !== null || !isRecurring(task)) return notRecurring;
  return undo.edit(notices.completedForever(task.title), (options) =>
    replica.completeForever(taskId, ctx, options),
  );
}

/**
 * Completes the task as one held action, with the chosen prerequisites completed or unlinked too.
 * A recurring task (`recurring` given) only completes its current occurrence.
 */
export async function completeTask(
  undo: UndoController,
  replica: Replica,
  taskId: Id,
  choice: CompleteChoice,
  now: () => string,
  recurring?: RecurringContext,
): Promise<Validated<void>> {
  const current = replica.state().tasks.get(taskId);
  if (recurring !== undefined && current !== undefined && isRecurring(current)) {
    return moveOn(undo, replica, taskId, 'completed', recurring);
  }
  const title = current?.title ?? '';
  const completedAt = now();
  let action: EditOptions = {};
  const result = await undo.edit(noticeFor(title, choice), async (options) => {
    action = options;
    const changes: (() => Promise<Validated<void>>)[] = [];
    if (choice.kind === 'completeToo') {
      for (const id of choice.ids) {
        changes.push(() => replica.setTaskField(id, 'completedAt', completedAt, options));
      }
    } else if (choice.kind === 'unlink') {
      const ticked = new Set(choice.ids);
      for (const l of replica.state().links.values()) {
        if (l.postrequisiteId === taskId && l.kind === 'hard' && ticked.has(l.prerequisiteId)) {
          changes.push(() => replica.removeLink(l.id, options));
        }
      }
    }
    changes.push(() => replica.setTaskField(taskId, 'completedAt', completedAt, options));
    for (const change of changes) {
      const done = await change();
      if (!done.ok) return done;
    }
    return { ok: true as const, value: undefined };
  });
  // Part of the action was made before one change failed: cancel it, so none of it happens.
  const held = undo.held();
  if (!result.ok && held?.kind === 'edit' && held.action === action.action) await undo.undo();
  return result;
}
