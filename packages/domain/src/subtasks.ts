import { generateKeyBetween } from 'fractional-indexing';
import type { Id, Subtask } from './model.ts';

// The only module that uses `fractional-indexing` (see docs/design-decisions/fractional-indexing.md).

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Subtasks in display order: by `position`, then by ID, so equal keys sort the same on every device. */
export function orderSubtasks<T extends Pick<Subtask, 'id' | 'position'>>(subtasks: readonly T[]): T[] {
  return [...subtasks].sort((a, b) => compare(a.position, b.position) || compare(a.id, b.id));
}

/** A key that sorts after every key in `ordered`. */
export function positionAtEnd(ordered: readonly Pick<Subtask, 'position'>[]): string {
  let last: string | null = null;
  for (const { position } of ordered) if (last === null || position > last) last = position;
  return generateKeyBetween(last, null);
}

/**
 * Keys to write to move `id` to `toIndex` in `ordered` (which must be in display order): always the moved
 * subtask's new key, plus fresh keys for the neighbours first when the two neighbours have equal keys (two
 * devices added at the same place), because the library refuses equal bounds. Apply the entries in order.
 * An unknown `id`, an index outside the list or the subtask's current index gives no changes.
 */
export function positionsForMove(
  ordered: readonly Pick<Subtask, 'id' | 'position'>[],
  id: Id,
  toIndex: number,
): { id: Id; position: string }[] {
  const from = ordered.findIndex((s) => s.id === id);
  if (from === -1 || toIndex === from || toIndex < 0 || toIndex >= ordered.length) return [];
  const others = ordered.filter((s) => s.id !== id);
  const prev = others[toIndex - 1];
  const next = others[toIndex];
  const changes: { id: Id; position: string }[] = [];
  let upper = next?.position ?? null;
  if (prev !== undefined && next !== undefined && prev.position === next.position) {
    // Give `next` and every later subtask with the same key a fresh key above the tie, in order.
    const run = others.slice(toIndex).filter((s) => s.position === prev.position);
    const above = others.slice(toIndex + run.length)[0]?.position ?? null;
    let lower = prev.position;
    let first = '';
    for (const [i, s] of run.entries()) {
      lower = generateKeyBetween(lower, above);
      if (i === 0) first = lower;
      changes.push({ id: s.id, position: lower });
    }
    upper = first;
  }
  changes.push({ id, position: generateKeyBetween(prev?.position ?? null, upper) });
  return changes;
}

/** How many subtasks are checked, or null when there are none. */
export function subtaskProgress(subtasks: readonly Pick<Subtask, 'checked'>[]): { done: number; total: number } | null {
  if (subtasks.length === 0) return null;
  return { done: subtasks.filter((s) => s.checked).length, total: subtasks.length };
}

/** The library's base-62 digits; it doesn't reject other characters in a key's tail itself. */
const KEY_ALPHABET = /^[0-9A-Za-z]+$/;

/** True when `value` is a key the library accepts (it exports no validator, and throws on a malformed key). */
export function isPositionKey(value: unknown): value is string {
  if (typeof value !== 'string' || !KEY_ALPHABET.test(value)) return false;
  try {
    generateKeyBetween(value, null);
    return true;
  } catch {
    return false;
  }
}
