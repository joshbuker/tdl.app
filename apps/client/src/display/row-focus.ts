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

/** A page's rows in one of its lists, as of a day of Upcoming: the list's key, and the rows' IDs in order. */
export interface RowGroup {
  key: string;
  ids: readonly Id[];
}

/**
 * Where focus goes when the row `removed` was the last of its list, on a page of several, and the
 * list went with it: as `focusAfterRemoval` over the rows of them all, or else the row itself, in
 * the list it moved to. Null when its list is still there, or no row is left.
 */
export function focusAfterGroupRemoval(
  before: readonly RowGroup[],
  after: readonly RowGroup[],
  removed: Id,
): Id | null {
  const group = before.find(({ ids }) => ids.includes(removed));
  if (group === undefined || after.some(({ key }) => key === group.key)) return null;
  const shown = after.flatMap(({ ids }) => ids);
  const next = focusAfterRemoval(
    before.flatMap(({ ids }) => ids),
    shown,
    removed,
  );
  return next ?? (shown.includes(removed) ? removed : null);
}
