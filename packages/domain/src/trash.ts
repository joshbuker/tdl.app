// The Trash (docs/features/tasks/delete-task.md, docs/features/organization/lists.md): what's
// trashed, for how long, who may restore it, and how the Trash page groups it.
import { can, listRole, type AccessData } from './access/resolver.ts';
import { todayIn } from './dates.ts';
import type { Id, Task } from './model.ts';

/** Items are permanently deleted this many days (of 24 hours) after being trashed. */
export const TRASH_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * When and by whom an item was trashed: the wall-clock time of the `trash` operation's HLC (an ISO
 * instant), and its author. The same on every device and on the server.
 */
export interface TrashMark {
  at: string;
  by: Id;
}

/**
 * Whole days left before the item is permanently deleted, rounded up; 0 once its time is up, and
 * at most `TRASH_DAYS` when `now` is before `at` (the app's clock reads to the minute, and another
 * device's clock may be ahead).
 */
export function daysLeft(at: string, now: Temporal.Instant): number {
  const left = Temporal.Instant.from(at).epochMilliseconds + TRASH_DAYS * DAY_MS - now.epochMilliseconds;
  return Math.min(TRASH_DAYS, Math.max(0, Math.ceil(left / DAY_MS)));
}

/**
 * A trashed item to restore. A task in a trashed list is restored by restoring its list
 * (`listTrashed`), so it needs what restoring the list needs.
 */
export type TrashItemRef = { type: 'list'; id: Id } | { type: 'task'; id: Id; listTrashed: boolean };

/** Whether the user may trash the list: only its owner. */
export function canTrashList(access: AccessData, userId: Id, listId: Id): boolean {
  return listRole(access, userId, listId) === 'owner';
}

/**
 * Whether the user may restore the item: the same right as trashing it. A task: whoever may delete
 * it (the owner, or an editor through the list). A list, or a task in a trashed list: the list's owner.
 */
export function canRestore(access: AccessData, userId: Id, item: TrashItemRef): boolean {
  if (item.type === 'list') return canTrashList(access, userId, item.id);
  if (!item.listTrashed) return can(access, userId, 'deleteTask', item.id);
  const listId = access.tasks.get(item.id)?.listId;
  return listId !== undefined && canTrashList(access, userId, listId);
}

export interface TrashGroups<T> {
  today: T[];
  thisWeek: T[];
  earlier: T[];
}

/**
 * The Trash page's groups: trashed today, earlier this week, or before, by the days of `timeZone`
 * (the account's), with weeks starting on `weekStart` (ISO day of the week, 1 = Monday). Newest
 * first in each group.
 */
export function trashGroups<T extends { trashed: TrashMark }>(items: readonly T[], now: Temporal.Instant, timeZone: string, weekStart: number): TrashGroups<T> {
  const today = todayIn(timeZone, now);
  const weekBegins = today.subtract({ days: (today.dayOfWeek - weekStart + 7) % 7 });
  const groups: TrashGroups<T> = { today: [], thisWeek: [], earlier: [] };
  const newestFirst = [...items].sort((a, b) => Temporal.Instant.compare(Temporal.Instant.from(b.trashed.at), Temporal.Instant.from(a.trashed.at)));
  for (const item of newestFirst) {
    const day = Temporal.Instant.from(item.trashed.at).toZonedDateTimeISO(timeZone).toPlainDate();
    if (Temporal.PlainDate.compare(day, today) >= 0) groups.today.push(item);
    else if (Temporal.PlainDate.compare(day, weekBegins) >= 0) groups.thisWeek.push(item);
    else groups.earlier.push(item);
  }
  return groups;
}

/** Stands in for a completion time on a trashed task that isn't completed. */
const TRASHED_COMPLETED_AT = '1970-01-01T00:00:00Z';

/**
 * Live tasks and trashed ones, for the cycle check: a trashed task's links still count for cycles,
 * and the task counts as completed, so a path through it never makes a link redundant.
 */
export function withTrashedAsCompleted(live: Iterable<Task>, trashed: Iterable<Task>): Task[] {
  const tasks = [...live];
  for (const t of trashed) tasks.push(t.completedAt === null ? { ...t, completedAt: TRASHED_COMPLETED_AT } : t);
  return tasks;
}
