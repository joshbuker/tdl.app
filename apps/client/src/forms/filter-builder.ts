import {
  activeFilters,
  baseOf,
  groupOfQuickFilters,
  isFilterGroup,
  MAX_CONDITIONS,
  MAX_FILTER_IDS,
  MAX_GROUPS,
  OFFERED_GROUP_DEPTH,
  parseFilterGroup,
  parseLength,
  presetView,
  type FilterCondition,
  type FilterDay,
  type FilterGroup,
  type FilterRecords,
  type Id,
  type PresetId,
  type Settings,
  type BasePreset,
  type PresetView,
  defaultPresetView,
} from '@tdl/domain';
import type { PickerKind } from './date-picker.ts';

// The advanced filter's builder (Filtering and sorting): the filter as it is being built, with
// conditions that aren't finished yet, and what each change makes of it. Pure functions: every
// change gives a new draft. What it reads as is in display/advanced-filter-display.ts.

export type FilterField = FilterCondition['field'];

/** In the order they are offered. */
export const FILTER_FIELDS: readonly FilterField[] = [
  'list',
  'tags',
  'title',
  'notes',
  'effectiveDeadline',
  'deadline',
  'schedule',
  'prioritizeDate',
  'createdAt',
  'completedAt',
  'duration',
  'nextUp',
  'highPriority',
  'repeats',
];

/** How a day is given: today, a number of days from it, or a date. */
export const DRAFT_DAYS = ['today', 'ahead', 'ago', 'date'] as const;
export type DraftDay = (typeof DRAFT_DAYS)[number];

/** What a condition compares with, as it is in its boxes: it may be missing or make no sense yet. */
export type DraftValue =
  | { kind: 'none' }
  | { kind: 'ids'; ids: Id[] }
  | { kind: 'text'; text: string }
  /** `typed` is null while the box shows the stored length. */
  | { kind: 'length'; duration: string | null; typed: string | null }
  | { kind: 'day'; day: DraftDay; count: string; date: string | null };

export interface DraftCondition {
  key: string;
  field: FilterField;
  /** One of `opsOf` its field. */
  op: string;
  value: DraftValue;
}
export interface DraftGroup {
  key: string;
  match: 'all' | 'any';
  items: (DraftCondition | DraftGroup)[];
}
type DraftItem = DraftCondition | DraftGroup;

export function isDraftGroup(item: DraftItem): item is DraftGroup {
  return 'items' in item;
}

/** As the Deadline quick filter: each has what is overdue too. Stored as `due`, within one of these. */
const DUE_OPS = ['overdue', 'today', 'week'];
const DAY_OPS = ['on', 'notOn', 'before', 'after', 'onOrBefore', 'onOrAfter'];
const EMPTY_OPS = ['empty', 'notEmpty'];
const FLAG_OPS = ['yes', 'no'];

/** The comparisons a field offers, the one it starts with first. */
const OPS: Record<FilterField, readonly string[]> = {
  list: ['any', 'none'],
  tags: ['any', 'all', 'none', ...EMPTY_OPS],
  title: ['contains', 'notContains', 'is', 'isNot'],
  notes: ['contains', 'notContains', ...EMPTY_OPS],
  effectiveDeadline: [...DUE_OPS, ...DAY_OPS, ...EMPTY_OPS],
  deadline: [...DAY_OPS, ...EMPTY_OPS],
  schedule: [...DAY_OPS, ...EMPTY_OPS],
  prioritizeDate: [...DAY_OPS, ...EMPTY_OPS],
  createdAt: DAY_OPS,
  completedAt: [...DAY_OPS, ...EMPTY_OPS],
  duration: ['atMost', 'atLeast', ...EMPTY_OPS],
  nextUp: FLAG_OPS,
  highPriority: FLAG_OPS,
  repeats: FLAG_OPS,
};

export function opsOf(field: FilterField): readonly string[] {
  return OPS[field];
}

/** What a comparison needs beside it. */
export function valueKind(field: FilterField, op: string): DraftValue['kind'] {
  if ([...EMPTY_OPS, ...DUE_OPS, ...FLAG_OPS].includes(op)) return 'none';
  if (field === 'list' || field === 'tags') return 'ids';
  if (field === 'title' || field === 'notes') return 'text';
  return field === 'duration' ? 'length' : 'day';
}

/** The picker for a condition's date: "next week" there means what it does in the field compared, a Friday only for a deadline. */
export function pickerKindOf(field: FilterField): PickerKind {
  return field === 'deadline' || field === 'effectiveDeadline' ? 'deadline' : 'prioritize';
}

/** What a comparison starts with: nothing filled in, but a day is today. */
function startingValue(kind: DraftValue['kind']): DraftValue {
  switch (kind) {
    case 'none':
      return { kind };
    case 'ids':
      return { kind, ids: [] };
    case 'text':
      return { kind, text: '' };
    case 'length':
      return { kind, duration: null, typed: null };
    case 'day':
      return { kind, day: 'today', count: '', date: null };
  }
}

/** A length as it is typed ("45m"). */
export function lengthValue(typed: string): DraftValue {
  return { kind: 'length', duration: parseLength(typed), typed };
}

/** Ticks or unticks IDs that go together, such as those of tags with the same title. */
export function toggleIds(stored: readonly Id[], ids: readonly Id[]): Id[] {
  const others = stored.filter((id) => !ids.includes(id));
  return others.length === stored.length ? [...stored, ...ids] : others;
}

let made = 0;
const newKey = (): string => `item-${String(++made)}`;

function draftDay(day: FilterDay): DraftValue {
  if (day.kind === 'date') return { kind: 'day', day: 'date', count: '', date: day.date };
  if (day.days === 0) return { kind: 'day', day: 'today', count: '', date: null };
  const count = String(Math.abs(day.days));
  return { kind: 'day', day: day.days > 0 ? 'ahead' : 'ago', count, date: null };
}

function draftValue(condition: FilterCondition): DraftValue {
  if ('listIds' in condition) return { kind: 'ids', ids: condition.listIds };
  if ('tagIds' in condition) return { kind: 'ids', ids: condition.tagIds };
  if ('text' in condition) return { kind: 'text', text: condition.text };
  if ('duration' in condition) {
    return { kind: 'length', duration: condition.duration, typed: null };
  }
  return 'day' in condition ? draftDay(condition.day) : { kind: 'none' };
}

function draftCondition(condition: FilterCondition, key: string): DraftCondition {
  const op = 'within' in condition ? condition.within : condition.op;
  return { key, field: condition.field, op, value: draftValue(condition) };
}

/**
 * A stored filter, to build on. Made `like` another draft, items in the same places keep its keys,
 * and so their focus.
 */
export function draftOf(group: FilterGroup, like?: DraftGroup): DraftGroup {
  const items = group.items.map((item, index): DraftItem => {
    const before = like?.items[index];
    if (isFilterGroup(item)) {
      return draftOf(item, before !== undefined && isDraftGroup(before) ? before : undefined);
    }
    const kept = before !== undefined && !isDraftGroup(before) ? before.key : newKey();
    return draftCondition(item, kept);
  });
  return { key: like?.key ?? newKey(), match: group.match, items };
}

/** The number of days typed: a whole one, or null. */
const daysOf = (count: string): number | null =>
  /^\d+$/.test(count.trim()) ? Number(count.trim()) : null;

function storedDay({ day, count, date }: Extract<DraftValue, { kind: 'day' }>): FilterDay | null {
  if (day === 'date') return date === null ? null : { kind: 'date', date };
  const days = day === 'today' ? 0 : daysOf(count);
  if (days === null) return null;
  // Not -0, which isn't stored as 0.
  return { kind: 'relative', days: day === 'ago' && days > 0 ? -days : days };
}

/** A condition as it would be stored, whether or not that is allowed. */
function storedForm({ field, op, value }: DraftCondition): unknown {
  switch (value.kind) {
    case 'none':
      return DUE_OPS.includes(op) ? { field, op: 'due', within: op } : { field, op };
    case 'ids':
      return { field, op, [field === 'list' ? 'listIds' : 'tagIds']: value.ids };
    case 'text':
      return { field, op, text: value.text };
    case 'length':
      return { field, op, duration: value.duration };
    case 'day':
      return { field, op, day: storedDay(value) };
  }
}

/** What a condition stores, or null while it isn't finished. */
function conditionOf(draft: DraftCondition): FilterCondition | null {
  const parsed = parseFilterGroup({ match: 'all', items: [storedForm(draft)] })?.items[0];
  return parsed === undefined || isFilterGroup(parsed) ? null : parsed;
}

/** What to store: finished conditions only, without groups left empty; null when nothing is left. */
export function filterOf(draft: DraftGroup): FilterGroup | null {
  const items = draft.items.flatMap(
    (item) => (isDraftGroup(item) ? filterOf(item) : conditionOf(item)) ?? [],
  );
  return items.length === 0 ? null : { match: draft.match, items };
}

/** Why a condition isn't used: not filled in, a length or number that makes no sense, or too many IDs. */
export type DraftProblem = 'empty' | 'length' | 'days' | 'full';

export function problemOf(draft: DraftCondition): DraftProblem | null {
  if (conditionOf(draft) !== null) return null;
  const { value } = draft;
  if (value.kind === 'ids' && value.ids.length > MAX_FILTER_IDS) return 'full';
  if (value.kind === 'length' && (value.typed ?? '').trim() !== '') return 'length';
  if (value.kind === 'day' && value.day !== 'date' && value.count.trim() !== '') return 'days';
  return 'empty';
}

/** Whether two filters are stored the same. */
export function sameFilter(a: FilterGroup | null, b: FilterGroup | null): boolean {
  return JSON.stringify(parseFilterGroup(a)) === JSON.stringify(parseFilterGroup(b));
}

/** The draft with the item that has `key` changed, or left out for null. */
function withItem(
  draft: DraftGroup,
  key: string,
  change: (item: DraftItem) => DraftItem | null,
): DraftGroup {
  const items = draft.items.flatMap((item) => {
    if (item.key === key) return change(item) ?? [];
    return isDraftGroup(item) ? withItem(item, key, change) : item;
  });
  return { ...draft, items };
}

function withGroup(
  draft: DraftGroup,
  key: string,
  change: (group: DraftGroup) => DraftGroup,
): DraftGroup {
  if (draft.key === key) return change(draft);
  return withItem(draft, key, (item) => (isDraftGroup(item) ? change(item) : item));
}

function withCondition(
  draft: DraftGroup,
  key: string,
  change: (condition: DraftCondition) => DraftCondition,
): DraftGroup {
  return withItem(draft, key, (item) => (isDraftGroup(item) ? item : change(item)));
}

function startCondition(key: string, field: FilterField): DraftCondition {
  const op = opsOf(field)[0] ?? '';
  return { key, field, op, value: startingValue(valueKind(field, op)) };
}

const freshCondition = (): DraftCondition => startCondition(newKey(), FILTER_FIELDS[0] ?? 'list');

export function addCondition(draft: DraftGroup, groupKey: string): DraftGroup {
  return withGroup(draft, groupKey, (group) => ({
    ...group,
    items: [...group.items, freshCondition()],
  }));
}

/** Adds a group with one condition to fill in, matching the other way than the group it is in: the same way, it would change nothing. */
export function addGroup(draft: DraftGroup, groupKey: string): DraftGroup {
  return withGroup(draft, groupKey, (group) => {
    const match = group.match === 'all' ? 'any' : 'all';
    return {
      ...group,
      items: [...group.items, { key: newKey(), match, items: [freshCondition()] }],
    };
  });
}

export function removeItem(draft: DraftGroup, key: string): DraftGroup {
  return withItem(draft, key, () => null);
}

export function setField(draft: DraftGroup, key: string, field: FilterField): DraftGroup {
  return withCondition(draft, key, (condition) =>
    condition.field === field ? condition : startCondition(key, field),
  );
}

export function setOp(draft: DraftGroup, key: string, op: string): DraftGroup {
  return withCondition(draft, key, (condition) => {
    const kind = valueKind(condition.field, op);
    const value = condition.value.kind === kind ? condition.value : startingValue(kind);
    return { ...condition, op, value };
  });
}

export function setValue(draft: DraftGroup, key: string, value: DraftValue): DraftGroup {
  return withCondition(draft, key, (condition) => ({ ...condition, value }));
}

export function setMatch(draft: DraftGroup, groupKey: string, match: 'all' | 'any'): DraftGroup {
  return withGroup(draft, groupKey, (group) => ({ ...group, match }));
}

/** The item with `key`, how many groups it is in, and the one it is in directly. */
function findItem(
  draft: DraftGroup,
  key: string,
  level = 0,
): { item: DraftItem; level: number; parent: DraftGroup | null } | null {
  if (draft.key === key) return { item: draft, level, parent: null };
  for (const item of draft.items) {
    if (item.key === key) return { item, level: level + 1, parent: draft };
    const found = isDraftGroup(item) ? findItem(item, key, level + 1) : null;
    if (found !== null) return found;
  }
  return null;
}

/** The condition to fill in after something was added to a group: the last, or the last group's. */
function addedItem(draft: DraftGroup, groupKey: string): string {
  const group = findItem(draft, groupKey)?.item;
  const last = group !== undefined && isDraftGroup(group) ? group.items.at(-1) : undefined;
  if (last === undefined) return groupKey;
  return isDraftGroup(last) ? (last.items[0]?.key ?? last.key) : last.key;
}

/** Which item's box has focus after `key` is removed: the next, the previous, or its group. */
export function focusAfterRemoving(draft: DraftGroup, key: string): string {
  const parent = findItem(draft, key)?.parent;
  if (parent === undefined || parent === null) return draft.key;
  const index = parent.items.findIndex((item) => item.key === key);
  return (parent.items[index + 1] ?? parent.items[index - 1] ?? parent).key;
}

/** Which item's box takes over from `key`'s when the draft changes: its own while it is there. */
export function survivorOf(before: DraftGroup, now: DraftGroup, key: string): string {
  let [left, held] = [before, key];
  while (held !== left.key && findItem(now, held) === null) {
    const next = focusAfterRemoving(left, held);
    left = removeItem(left, held);
    held = next;
  }
  return held;
}

/** What is done in the builder. */
export type BuilderAction =
  | { kind: 'match'; group: string; match: 'all' | 'any' }
  | { kind: 'addCondition' | 'addGroup'; group: string }
  | { kind: 'remove'; key: string }
  | { kind: 'field'; key: string; field: FilterField }
  | { kind: 'op'; key: string; op: string }
  | { kind: 'value'; key: string; value: DraftValue };

/** Does it, and says where focus goes, when it moves: to a new condition's field, or an item's box. */
export function act(
  draft: DraftGroup,
  action: BuilderAction,
): { draft: DraftGroup; focus: { key: string; field: boolean } | null } {
  switch (action.kind) {
    case 'match':
      return { draft: setMatch(draft, action.group, action.match), focus: null };
    case 'addCondition':
    case 'addGroup': {
      const add = action.kind === 'addGroup' ? addGroup : addCondition;
      const now = add(draft, action.group);
      return { draft: now, focus: { key: addedItem(now, action.group), field: true } };
    }
    case 'remove': {
      const key = focusAfterRemoving(draft, action.key);
      return { draft: removeItem(draft, action.key), focus: { key, field: false } };
    }
    case 'field':
      return { draft: setField(draft, action.key, action.field), focus: null };
    case 'op':
      return { draft: setOp(draft, action.key, action.op), focus: null };
    case 'value':
      return { draft: setValue(draft, action.key, action.value), focus: null };
  }
}

/** How many conditions a draft holds, unfinished ones and all its groups' included. */
export function draftConditions(draft: DraftGroup): number {
  return draft.items.reduce(
    (count, item) => count + (isDraftGroup(item) ? draftConditions(item) : 1),
    0,
  );
}

/** How many groups a draft holds, itself included. */
function draftGroups(draft: DraftGroup): number {
  return draft.items.reduce(
    (count, item) => count + (isDraftGroup(item) ? draftGroups(item) : 0),
    1,
  );
}

/** Whether a group offers + Condition, and + Group: not past what a filter holds, or the levels offered. */
export function offersMore(
  draft: DraftGroup,
  groupKey: string,
): { condition: boolean; group: boolean } {
  const condition = draftConditions(draft) < MAX_CONDITIONS;
  const level = findItem(draft, groupKey)?.level ?? 0;
  const group = level < OFFERED_GROUP_DEPTH && draftGroups(draft) < MAX_GROUPS;
  return { condition, group: condition && group };
}

/** A condition without what is typed in its box. */
function untyped(condition: DraftCondition): DraftCondition {
  const { value } = condition;
  switch (value.kind) {
    case 'text':
    case 'length':
      return { ...condition, value: startingValue(value.kind) };
    case 'day':
      return { ...condition, value: { ...value, count: '' } };
    default:
      return condition;
  }
}

function withoutTyping(draft: DraftGroup): DraftGroup {
  return {
    ...draft,
    items: draft.items.map((item) => (isDraftGroup(item) ? withoutTyping(item) : untyped(item))),
  };
}

/** Whether a change is only typing in a box, which is stored once it pauses; any other is at once. */
export function isTyping(before: DraftGroup, now: DraftGroup): boolean {
  return JSON.stringify(withoutTyping(before)) === JSON.stringify(withoutTyping(now));
}

/** What a preset is filtered by, as the builder opens on it: the advanced filter, or the quick filters that count. Null for nothing. */
export function filterShown(
  settings: Settings,
  preset: PresetId,
  records: FilterRecords,
): FilterGroup | null {
  const base = baseOf(settings, preset);
  if (base === null) return null;
  const view = presetView(settings, preset);
  if (view.filterAdvanced !== null) return view.filterAdvanced;
  return quickFiltersOf(base, view, records);
}

function quickFiltersOf(
  base: BasePreset,
  view: PresetView,
  records: FilterRecords,
): FilterGroup | null {
  const group = groupOfQuickFilters(activeFilters(base, view, records), !view.showBlocked);
  return group.items.length === 0 ? null : group;
}

/** What a preset is filtered by before the user changes it (Today: next up), which a new saved one starts from. Null for nothing. */
export function defaultFilterOf(base: BasePreset, records: FilterRecords): FilterGroup | null {
  return quickFiltersOf(base, defaultPresetView(base), records);
}

/** Whether the user is in the middle of something: a condition that isn't finished, or an empty group. */
function isUnfinished(draft: DraftGroup): boolean {
  return draft.items.some((item) =>
    isDraftGroup(item) ? item.items.length === 0 || isUnfinished(item) : problemOf(item) !== null,
  );
}

/** A filter to build on, or an empty group for none. */
export function startDraft(filter: FilterGroup | null, like?: DraftGroup): DraftGroup {
  return draftOf(filter ?? { match: 'all', items: [] }, like);
}

/**
 * The open builder's draft once `filter` is what the preset is filtered by: another device may have
 * changed it. It stays as it is while it holds something unfinished, or a change of its own `waiting`
 * to be stored, which then wins.
 */
export function followFilter(
  draft: DraftGroup,
  filter: FilterGroup | null,
  waiting: boolean,
): DraftGroup {
  if (waiting || isUnfinished(draft) || sameFilter(filterOf(draft), filter)) return draft;
  return startDraft(filter, draft);
}
