import type { Id } from '@tdl/domain';

/**
 * Where focus goes when the row `removed` leaves a list of rows (e.g. a completed task, hidden):
 * the next row still shown, else the one before it, else null, for the list itself. `before` and
 * `after` are the rows' IDs in order.
 */
export function focusAfterRemoval(
  before: readonly Id[],
  after: readonly Id[],
  removed: Id,
): Id | null {
  const index = before.indexOf(removed);
  if (index === -1) return null;
  const shown = new Set(after);
  const next = before.slice(index + 1).find((id) => shown.has(id));
  if (next !== undefined) return next;
  return before.slice(0, index).findLast((id) => shown.has(id)) ?? null;
}
