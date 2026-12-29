// The advanced filter as it is stored (Filtering and sorting): conditions, in groups that match all
// or any of what they hold. What it matches is in advanced-filter.ts. This imports neither
// settings.ts nor filters.ts, as the settings need it.
import { parseDateValue, parseDuration } from './dates.ts';
import { isIdList } from './ids.ts';
import type { Id } from './model.ts';
import { exceedsLength, MAX_TITLE_LENGTH, normalizeTitle } from './validation.ts';

const DATE_FILTER_FIELDS = ['effectiveDeadline', 'deadline', 'schedule', 'prioritizeDate', 'createdAt', 'completedAt'] as const;
/** The dates conditions can be on: `deadline` is the task's own, `effectiveDeadline` counts implied ones. */
export type DateFilterField = (typeof DATE_FILTER_FIELDS)[number];
const DAY_COMPARISONS = ['on', 'notOn', 'before', 'after', 'onOrBefore', 'onOrAfter'] as const;
export type DayComparison = (typeof DAY_COMPARISONS)[number];
/** A date, or a number of days from today (negative is before it), worked out each time. */
export type FilterDay = { kind: 'date'; date: string } | { kind: 'relative'; days: number };

export type FilterCondition =
  | { field: 'list'; op: 'any' | 'none'; listIds: Id[] }
  | { field: 'tags'; op: 'any' | 'all' | 'none'; tagIds: Id[] }
  | { field: 'tags'; op: 'empty' | 'notEmpty' }
  | { field: 'title'; op: 'contains' | 'notContains' | 'is' | 'isNot'; text: string }
  | { field: 'notes'; op: 'contains' | 'notContains'; text: string }
  | { field: 'notes'; op: 'empty' | 'notEmpty' }
  /** As the Deadline quick filter: each has what is overdue too. */
  | { field: 'effectiveDeadline'; op: 'due'; within: 'overdue' | 'today' | 'week' }
  | { field: DateFilterField; op: DayComparison; day: FilterDay }
  | { field: Exclude<DateFilterField, 'createdAt'>; op: 'empty' | 'notEmpty' }
  /** A duration as tasks store it (`PT15M`). */
  | { field: 'duration'; op: 'atMost' | 'atLeast'; duration: string }
  | { field: 'duration'; op: 'empty' | 'notEmpty' }
  | { field: 'nextUp' | 'highPriority' | 'repeats'; op: 'yes' | 'no' };

export interface FilterGroup {
  match: 'all' | 'any';
  items: (FilterCondition | FilterGroup)[];
}

/** How many levels of groups the builder offers inside the outermost one. What is stored may go deeper. */
export const OFFERED_GROUP_DEPTH = 2;
/** How many levels of groups are stored, the outermost one counted. */
export const MAX_GROUP_DEPTH = 10;
/** How many conditions a filter can hold, in all its groups together. */
export const MAX_CONDITIONS = 200;
/** How many groups a filter can hold, the outermost one counted, so that empty ones can't fill the storage. */
export const MAX_GROUPS = 200;
/** How many lists, or tags, one filter or condition can hold. */
export const MAX_FILTER_IDS = 100;
/** How far from today a number of days can be, either way. */
export const MAX_RELATIVE_DAYS = 3650;

export function isFilterGroup(item: FilterCondition | FilterGroup): item is FilterGroup {
  return 'items' in item;
}

type Properties = Record<string, unknown>;

export const isObject = (v: unknown): v is Properties => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Distinct IDs, no more than a filter holds; there may be none. */
export const isFilterIds = (v: unknown): v is Id[] => isIdList(v) && v.length <= MAX_FILTER_IDS;

const oneOf = <T extends string>(options: readonly T[], v: unknown): v is T => (options as readonly unknown[]).includes(v);

/** The IDs a condition names, which can't be none, or null. */
const parseIds = (v: unknown): Id[] | null => (isFilterIds(v) && v.length > 0 ? [...v] : null);

/** Text to look for, trimmed, or null. */
function parseText(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const text = normalizeTitle(v);
  return text === '' || exceedsLength(text, MAX_TITLE_LENGTH) ? null : text;
}

function parseDay(v: unknown): FilterDay | null {
  if (!isObject(v) || Object.keys(v).length !== 2) return null;
  const { kind, date, days } = v;
  if (kind === 'date') return typeof date === 'string' && parseDateValue(date)?.kind === 'date' ? { kind, date } : null;
  if (kind !== 'relative' || typeof days !== 'number' || !Number.isInteger(days) || Math.abs(days) > MAX_RELATIVE_DAYS) return null;
  return { kind, days };
}

/** A condition that has only a field and a comparison. */
function parseBare({ field, op }: Properties): FilterCondition | null {
  switch (field) {
    case 'nextUp':
    case 'highPriority':
    case 'repeats':
      return oneOf(['yes', 'no'], op) ? { field, op } : null;
    case 'tags':
    case 'notes':
    case 'duration':
    case 'effectiveDeadline':
    case 'deadline':
    case 'schedule':
    case 'prioritizeDate':
    case 'completedAt':
      return oneOf(['empty', 'notEmpty'], op) ? { field, op } : null;
    default:
      return null;
  }
}

/** A condition that has one property more, its value. */
function parseValued(v: Properties): FilterCondition | null {
  const { field, op } = v;
  switch (field) {
    case 'list': {
      const listIds = parseIds(v.listIds);
      return listIds !== null && oneOf(['any', 'none'], op) ? { field, op, listIds } : null;
    }
    case 'tags': {
      const tagIds = parseIds(v.tagIds);
      return tagIds !== null && oneOf(['any', 'all', 'none'], op) ? { field, op, tagIds } : null;
    }
    case 'title': {
      const text = parseText(v.text);
      return text !== null && oneOf(['contains', 'notContains', 'is', 'isNot'], op) ? { field, op, text } : null;
    }
    case 'notes': {
      const text = parseText(v.text);
      return text !== null && oneOf(['contains', 'notContains'], op) ? { field, op, text } : null;
    }
    case 'duration': {
      const { duration } = v;
      const valid = typeof duration === 'string' && parseDuration(duration) !== null;
      return valid && oneOf(['atMost', 'atLeast'], op) ? { field, op, duration } : null;
    }
  }
  if (!oneOf(DATE_FILTER_FIELDS, field)) return null;
  if (field === 'effectiveDeadline' && op === 'due') {
    const { within } = v;
    return oneOf(['overdue', 'today', 'week'], within) ? { field, op, within } : null;
  }
  const day = parseDay(v.day);
  return day !== null && oneOf(DAY_COMPARISONS, op) ? { field, op, day } : null;
}

/** With the number of its properties checked, one it doesn't know leaves none for one it needs. */
function parseCondition(v: Properties): FilterCondition | null {
  const properties = Object.keys(v).length;
  return properties === 2 ? parseBare(v) : properties === 3 ? parseValued(v) : null;
}

/** Rebuilt from its known properties, or null if malformed or too big. */
export function parseFilterGroup(value: unknown): FilterGroup | null {
  let conditions = 0;
  let groups = 0;
  /** `depth` is the group's own level, the outermost being 1. */
  const parseGroup = (v: unknown, depth: number): FilterGroup | null => {
    if (depth > MAX_GROUP_DEPTH || ++groups > MAX_GROUPS || !isObject(v) || Object.keys(v).length !== 2) return null;
    const { match, items } = v;
    if (!oneOf(['all', 'any'], match) || !Array.isArray(items)) return null;
    const parsed: FilterGroup['items'] = [];
    for (const item of items as unknown[]) {
      if (!isObject(item)) return null;
      const isGroup = 'items' in item;
      if (!isGroup && ++conditions > MAX_CONDITIONS) return null;
      const result = isGroup ? parseGroup(item, depth + 1) : parseCondition(item);
      if (result === null) return null;
      parsed.push(result);
    }
    return { match, items: parsed };
  };
  return parseGroup(value, 1);
}
