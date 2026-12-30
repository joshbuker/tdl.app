export interface FieldError {
  field: string;
  code:
    | 'required'
    | 'invalid'
    | 'unknown-field'
    | 'too-short'
    | 'too-long'
    | 'whitespace'
    | 'uppercase'
    | 'taken'
    | 'already-shared'
    | 'forbidden'
    | 'not-found'
    /** A recurrence for a task with live links: recurring tasks stay outside the dependency graph. */
    | 'linked'
    /** A link to or from a recurring task: recurring tasks stay outside the dependency graph. */
    | 'recurring'
    /** A recurrence typed into a date field other than the schedule (typed-dates.ts). */
    | 'recurrence-not-allowed';
}

export type Validated<T> = { ok: true; value: T } | { ok: false; errors: FieldError[] };

export const MAX_TITLE_LENGTH = 500;
export const MAX_TEXT_LENGTH = 100_000;

/** True when `value` has more than `max` code points (not UTF-16 units). */
export function exceedsLength(value: string, max: number): boolean {
  // A string of at most `max` UTF-16 units can't have more than `max` code points.
  if (value.length <= max) return false;
  let count = 0;
  for (let i = 0; i < value.length; i++) {
    count++;
    const unit = value.charCodeAt(i);
    // A high surrogate followed by a low surrogate is one code point.
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) i++;
    }
  }
  return count > max;
}

/** Half a surrogate pair: with the `u` flag, whole pairs are read as the character they make. */
const LONE_SURROGATE = /\p{Surrogate}/gu;

/**
 * `raw` without what the server's database can't store: NUL characters, and halves of surrogate
 * pairs. They can't be seen, and get in by pasting, or when something cuts an emoji in two.
 */
export function storableText(raw: string): string {
  return raw.replaceAll('\0', '').replace(LONE_SURROGATE, '');
}

/** Whether every string in a JSON value, keys included, can be stored (see `storableText`). */
export function isStorable(value: unknown): boolean {
  if (typeof value === 'string') return storableText(value) === value;
  if (typeof value !== 'object' || value === null) return true;
  return Object.entries(value).every(([key, item]) => isStorable(key) && isStorable(item));
}

/** Removes what can't be stored, then leading and trailing whitespace (including Unicode spaces), and nothing else. */
export function normalizeTitle(raw: string): string {
  return storableText(raw).trim();
}

export function validateTaskInput(input: {
  title: string;
  notes?: string;
}): Validated<{ title: string; notes: string }> {
  const title = normalizeTitle(input.title);
  if (title === '') return { ok: false, errors: [{ field: 'title', code: 'required' }] };
  const errors: FieldError[] = [];
  if (exceedsLength(title, MAX_TITLE_LENGTH)) errors.push({ field: 'title', code: 'too-long' });
  const notes = storableText(input.notes ?? '');
  if (exceedsLength(notes, MAX_TEXT_LENGTH)) errors.push({ field: 'notes', code: 'too-long' });
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: { title, notes } };
}

export function validateListInput(input: { title: string }): Validated<{ title: string }> {
  const title = normalizeTitle(input.title);
  if (title === '') return { ok: false, errors: [{ field: 'title', code: 'required' }] };
  if (exceedsLength(title, MAX_TITLE_LENGTH)) return { ok: false, errors: [{ field: 'title', code: 'too-long' }] };
  return { ok: true, value: { title } };
}
