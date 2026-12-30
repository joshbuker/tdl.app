import { dateValueText, parseDateValue, parseDuration } from './dates.ts';
import { isId } from './ids.ts';
import { LIST_ICONS } from './lists.ts';
import type { LinkKind, Outcome } from './model.ts';
import { WEEKDAYS, type MonthlyOn, type Recurrence, type Weekday } from './recurrence.ts';
import { isPositionKey } from './subtasks.ts';
import { MAX_TEXT_LENGTH, MAX_TITLE_LENGTH, exceedsLength, normalizeTitle, storableText, type FieldError, type Validated } from './validation.ts';

// At most nine digits of a second, as Temporal reads no more.
const ISO_UTC = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{1,9})?Z$/;

function isIsoUtcInstant(value: string): boolean {
  const m = ISO_UTC.exec(value);
  if (m === null) return false;
  const [year, month, day, hour, minute, second] = m.slice(1, 7).map(Number) as [number, number, number, number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day &&
    hour < 24 &&
    minute < 60 &&
    second < 60
  );
}

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

const fail = (field: string, code: FieldError['code']): Validated<unknown> => ({ ok: false, errors: [{ field, code }] });
const ok = (value: unknown): Validated<unknown> => ({ ok: true, value });

function title(field: string, value: unknown): Validated<unknown> {
  if (typeof value !== 'string') return fail(field, 'required');
  const normalized = normalizeTitle(value);
  if (normalized === '') return fail(field, 'required');
  return exceedsLength(normalized, MAX_TITLE_LENGTH) ? fail(field, 'too-long') : ok(normalized);
}

function text(field: string, value: unknown): Validated<unknown> {
  if (typeof value !== 'string') return fail(field, 'invalid');
  const storable = storableText(value);
  return exceedsLength(storable, MAX_TEXT_LENGTH) ? fail(field, 'too-long') : ok(storable);
}

function dateField(field: string, value: unknown): Validated<unknown> {
  if (value === null) return ok(null);
  const parsed = typeof value === 'string' ? parseDateValue(value) : null;
  return parsed === null ? fail(field, 'invalid') : ok(dateValueText(parsed));
}

function durationField(field: string, value: unknown): Validated<unknown> {
  if (value === null) return ok(null);
  return typeof value === 'string' && parseDuration(value) !== null ? ok(value) : fail(field, 'invalid');
}

const TIME_FORM = /^([01]\d|2[0-3]):[0-5]\d$/;
const OUTCOME_RESULTS: readonly Outcome['result'][] = ['completed', 'skipped', 'completedForever'];

type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);
const isIntIn = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
const isWeekday = (value: unknown): value is Weekday => typeof value === 'string' && (WEEKDAYS as readonly string[]).includes(value);

function isPlainDate(value: unknown): value is string {
  return typeof value === 'string' && parseDateValue(value)?.kind === 'date';
}

function monthlyOn(on: unknown): MonthlyOn | null {
  if (!isObject(on)) return null;
  if ('day' in on) return isIntIn(on.day, 1, 31) ? { day: on.day } : null;
  if ('last' in on) return on.last === true ? { last: true } : null;
  const nth = on.nth;
  if ((nth === -1 || isIntIn(nth, 1, 4)) && isWeekday(on.weekday)) return { nth: nth as 1 | 2 | 3 | 4 | -1, weekday: on.weekday };
  return null;
}

/** A well-formed rule, rebuilt from its known fields (weekdays in ISO order); null if malformed. */
function recurrence(value: unknown): Recurrence | null {
  if (!isObject(value) || !isIntIn(value.every, 1, 999)) return null;
  if (value.time !== undefined && !(typeof value.time === 'string' && TIME_FORM.test(value.time))) return null;
  const base = { every: value.every, ...(value.time === undefined ? {} : { time: value.time }) };
  const unit = value.unit;
  if (value.kind === 'afterCompletion') {
    return unit === 'day' || unit === 'week' || unit === 'month' || unit === 'year' ? { kind: 'afterCompletion', unit, ...base } : null;
  }
  if (value.kind !== 'fixed' || !isPlainDate(value.anchor)) return null;
  const anchor = value.anchor;
  switch (unit) {
    case 'day':
      return { kind: 'fixed', unit, ...base, anchor };
    case 'week': {
      const days = value.weekdays;
      if (!Array.isArray(days) || days.length === 0 || !days.every(isWeekday) || new Set(days).size !== days.length) return null;
      return { kind: 'fixed', unit, ...base, weekdays: WEEKDAYS.filter((d) => days.includes(d)), anchor };
    }
    case 'month': {
      const on = monthlyOn(value.on);
      return on === null ? null : { kind: 'fixed', unit, ...base, on, anchor };
    }
    case 'year': {
      const { month, day } = value;
      // Any day some year's month has: 29 February is allowed, and falls on the 28th in other years.
      if (!isIntIn(month, 1, 12) || !isIntIn(day, 1, 31) || !isPlainDate(`2000-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`)) return null;
      return { kind: 'fixed', unit, ...base, month, day, anchor };
    }
    default:
      return null;
  }
}

function recurrenceField(field: string, value: unknown): Validated<unknown> {
  if (value === null) return ok(null);
  const rule = recurrence(value);
  return rule === null ? fail(field, 'invalid') : ok(rule);
}

function outcomeField(field: string, value: unknown): Validated<unknown> {
  if (value === null) return ok(null);
  if (!isObject(value) || !OUTCOME_RESULTS.includes(value.result as Outcome['result'])) return fail(field, 'invalid');
  if (typeof value.at !== 'string' || !isIsoUtcInstant(value.at)) return fail(field, 'invalid');
  const occurrence = dateField(field, value.occurrence);
  if (!occurrence.ok) return occurrence;
  return ok({ result: value.result, occurrence: occurrence.value, at: value.at });
}

/** Validates and normalizes one field value for a record type. Returns the normalized value or field errors. */
export function validateField(type: 'list' | 'task' | 'link' | 'subtask' | 'tag', field: string, value: unknown): Validated<unknown> {
  const key = `${type}.${field}`;
  switch (key) {
    case 'list.title':
    case 'task.title':
    case 'subtask.title':
    case 'tag.title':
      return title(field, value);
    case 'task.notes':
    case 'link.reason':
      return text(field, value);
    case 'task.completedAt':
      if (value === null) return ok(null);
      return typeof value === 'string' && isIsoUtcInstant(value) ? ok(value) : fail(field, 'invalid');
    case 'task.schedule':
    case 'task.occurrence':
    case 'task.deadline':
    case 'task.prioritizeDate':
      return dateField(field, value);
    case 'task.duration':
      return durationField(field, value);
    case 'task.recurrence':
      return recurrenceField(field, value);
    case 'task.outcome':
      return outcomeField(field, value);
    case 'list.color':
    case 'tag.color':
      return typeof value === 'string' && HEX_COLOR.test(value) ? ok(value.toLowerCase()) : fail(field, 'invalid');
    case 'list.icon':
    case 'tag.icon':
      return typeof value === 'string' && LIST_ICONS.includes(value) ? ok(value) : fail(field, 'invalid');
    case 'list.editorsCanShare':
      return typeof value === 'boolean' ? ok(value) : fail(field, 'invalid');
    case 'link.kind':
      return value === ('hard' satisfies LinkKind) || value === ('soft' satisfies LinkKind) ? ok(value) : fail(field, 'invalid');
    case 'subtask.position':
      return isPositionKey(value) ? ok(value) : fail(field, 'invalid');
    case 'subtask.checked':
      return typeof value === 'boolean' ? ok(value) : fail(field, 'invalid');
    // The task it became, written just before it's removed: only its history reads it.
    case 'subtask.convertedTo':
      return isId(value) ? ok(value) : fail(field, 'invalid');
    default:
      return fail(field, 'unknown-field');
  }
}
