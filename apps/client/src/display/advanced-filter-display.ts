import type { Me } from '@tdl/app-core';
import {
  MAX_FILTER_IDS,
  MAX_RELATIVE_DAYS,
  type FilterRecords,
  type Id,
  type Settings,
} from '@tdl/domain';
import type { DeviceState } from '@tdl/sync';
import {
  DRAFT_DAYS,
  FILTER_FIELDS,
  isDraftGroup,
  opsOf,
  problemOf,
  type DraftCondition,
  type DraftDay,
  type DraftGroup,
  type DraftProblem,
  type FilterField,
} from '../forms/filter-builder.ts';
import { durationText, type Text } from './date-text.ts';
import { listRows, tagRows, type FilterText } from './filter-display.ts';

// What the advanced filter's builder says (Filtering and sorting): its fields, comparisons, lists
// and tags, what each part is named, and why a condition isn't used. What a change does is in
// forms/filter-builder.ts.

/** A choice, and the key of its words. */
export interface ChoiceItem<T extends string> {
  value: T;
  key: string;
}

export function fieldItems(): ChoiceItem<FilterField>[] {
  return FILTER_FIELDS.map((value) => ({ value, key: `advancedFilter.fields.${value}` }));
}

/** Lists and tags have words of their own; the other fields share theirs. */
function opKey(field: FilterField, op: string): string {
  const own = field === 'list' || field === 'tags' ? `${field}.` : '';
  return `advancedFilter.ops.${own}${op}`;
}

export function opItems(field: FilterField): ChoiceItem<string>[] {
  return opsOf(field).map((value) => ({ value, key: opKey(field, value) }));
}

export function dayItems(): ChoiceItem<DraftDay>[] {
  return DRAFT_DAYS.map((value) => ({ value, key: `advancedFilter.days.${value}` }));
}

const NOTES: Record<DraftProblem, FilterText> = {
  empty: { key: 'advancedFilter.notes.empty' },
  length: { key: 'quickFilters.lengthInvalid' },
  days: { key: 'advancedFilter.notes.days', params: { max: String(MAX_RELATIVE_DAYS) } },
  full: { key: 'advancedFilter.notes.full', params: { max: String(MAX_FILTER_IDS) } },
};
const GONE_KEYS = {
  list: { row: 'advancedFilter.gone.list', note: 'advancedFilter.notes.goneLists' },
  tags: { row: 'advancedFilter.gone.tags', note: 'advancedFilter.notes.goneTags' },
};
const CHOOSE_KEYS = { list: 'advancedFilter.choose.list', tags: 'advancedFilter.choose.tags' };

/** Every key this module names (checked by keys.test.ts). */
export const ADVANCED_FILTER_KEYS: readonly string[] = [
  ...fieldItems().map(({ key }) => key),
  ...new Set(FILTER_FIELDS.flatMap((field) => opItems(field).map(({ key }) => key))),
  ...dayItems().map(({ key }) => key),
  ...Object.values(NOTES).map(({ key }) => key),
  ...Object.values(GONE_KEYS).flatMap(({ row, note }) => [row, note]),
  ...Object.values(CHOOSE_KEYS),
  ...['condition', 'conditionInGroup', 'group'].map((name) => `advancedFilter.${name}`),
  ...['Condition', 'ConditionInGroup', 'Group'].map((name) => `advancedFilter.remove${name}`),
];

/** An item of a group, with the name it has for screen readers, and its ✕'s. */
export interface GroupItem {
  key: string;
  name: FilterText;
  removeLabel: FilterText;
  /** One of these is null. `path` numbers a group within those it is in: "1.2". */
  condition: DraftCondition | null;
  group: { draft: DraftGroup; path: string } | null;
}

/** What a group holds; `path` is its own, empty for the outermost. Conditions and groups are counted apart. */
export function groupItems(draft: DraftGroup, path: string): GroupItem[] {
  const conditions = draft.items.filter((item) => !isDraftGroup(item));
  const groups = draft.items.filter(isDraftGroup);
  return draft.items.map((item) => {
    if (isDraftGroup(item)) {
      const place = String(groups.indexOf(item) + 1);
      const own = path === '' ? place : `${path}.${place}`;
      const params = { group: own };
      return {
        key: item.key,
        name: { key: 'advancedFilter.group', params },
        removeLabel: { key: 'advancedFilter.removeGroup', params },
        condition: null,
        group: { draft: item, path: own },
      };
    }
    const place = { place: String(conditions.indexOf(item) + 1), of: String(conditions.length) };
    const [suffix, params] = path === '' ? ['', place] : ['InGroup', { ...place, group: path }];
    return {
      key: item.key,
      name: { key: `advancedFilter.condition${suffix}`, params },
      removeLabel: { key: `advancedFilter.removeCondition${suffix}`, params },
      condition: item,
      group: null,
    };
  });
}

/** A list, the tags with one title, or the ones that are gone, to tick. */
export interface ValueRow {
  key: string;
  ids: Id[];
  title: string | FilterText;
  icon: { name: string; color: string } | null;
  ticked: boolean;
}

/** What a condition on lists or tags can name, in the user's order, then what it names that is gone. */
export function valueRows(
  state: DeviceState,
  settings: Settings,
  me: Me,
  field: 'list' | 'tags',
  ids: readonly Id[],
): ValueRow[] {
  const rows =
    field === 'list'
      ? listRows(state, settings, me, ids).map((row) => ({ ...row, ids: [row.id] }))
      : tagRows(state, settings, ids);
  const known = rows.map(({ ids, title, icon, color, ticked }) => ({
    key: ids.join(),
    ids,
    title,
    icon: { name: icon, color },
    ticked,
  }));
  const records = field === 'list' ? state.lists : state.tags;
  const gone = ids.filter((id) => !records.has(id));
  if (gone.length === 0) return known;
  const title = { key: GONE_KEYS[field].row, count: gone.length };
  return [...known, { key: 'gone', ids: gone, title, icon: null, ticked: true }];
}

/** What the box of a condition on lists or tags says: those ticked, or what to choose. */
export function idsText(
  field: 'list' | 'tags',
  rows: readonly ValueRow[],
): (string | FilterText)[] {
  const ticked = rows.filter((row) => row.ticked).map((row) => row.title);
  return ticked.length === 0 ? [{ key: CHOOSE_KEYS[field] }] : ticked;
}

/** The length a condition has, as its box shows it: in minutes, if it isn't whole days or hours. */
export function lengthText(duration: string | null): Text | null {
  if (duration === null) return null;
  const length = Temporal.Duration.from(duration);
  const parts = [length.days, length.hours, length.minutes].filter((part) => part !== 0);
  if (parts.length < 2) return durationText(length);
  const minutes = length.total({
    unit: 'minutes',
    relativeTo: Temporal.PlainDate.from('2026-01-01'),
  });
  return durationText(Temporal.Duration.from({ minutes }));
}

/** Why a condition isn't used, or null when it is: it isn't finished, or all it names is gone. */
export function conditionNote(
  condition: DraftCondition,
  records: FilterRecords,
): FilterText | null {
  const problem = problemOf(condition);
  if (problem !== null) return NOTES[problem];
  const { field, value } = condition;
  if (value.kind !== 'ids' || (field !== 'list' && field !== 'tags')) return null;
  const known = field === 'list' ? records.lists : records.tags;
  return value.ids.some((id) => known.has(id)) ? null : { key: GONE_KEYS[field].note };
}
