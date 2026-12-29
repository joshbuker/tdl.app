// The advanced filter (Filtering and sorting): which of its conditions count, which tasks pass it,
// what a new task takes from it, and how quick filters become one. How it is stored is in
// filter-group.ts.
import { dayNumber, dayOf, dayOfInstant, parseDateValue, type DateValue } from './dates.ts';
import { isFilterGroup, type DateFilterField, type DayComparison, type FilterCondition, type FilterDay, type FilterGroup } from './filter-group.ts';
import { deadlineTest, distinctTags, effectiveDeadlineDay, lengthMs, tagTest, type FilterContext, type FilterRecords } from './filters.ts';
import type { CreatedTask, Id } from './model.ts';
import { isBlocked } from './next-up.ts';
import { once } from './once.ts';
import { isRecurring } from './recurrence.ts';
import type { PresetFilters } from './settings.ts';
import { titleKey } from './tags.ts';

/** A condition without the lists or tags that are gone, or null if it names no others. */
function activeCondition(condition: FilterCondition, records: FilterRecords): FilterCondition | null {
  if ('listIds' in condition) {
    const listIds = condition.listIds.filter((id) => records.lists.has(id));
    return listIds.length === 0 ? null : { ...condition, listIds };
  }
  if ('tagIds' in condition) {
    const tagIds = condition.tagIds.filter((id) => records.tags.has(id));
    return tagIds.length === 0 ? null : { ...condition, tagIds };
  }
  return condition;
}

/**
 * Without what doesn't count: conditions naming only gone lists or tags, and groups left empty;
 * gone IDs beside others are left out too. Null if nothing is left.
 */
export function activeGroup(group: FilterGroup, records: FilterRecords): FilterGroup | null {
  const items = group.items.flatMap((item) => (isFilterGroup(item) ? activeGroup(item, records) : activeCondition(item, records)) ?? []);
  return items.length === 0 ? null : { match: group.match, items };
}

type Test = (task: CreatedTask) => boolean;

/** What conditions read of a task. Each is worked out once per task, however many conditions read it. */
interface Readings {
  title: (task: CreatedTask) => string;
  notes: (task: CreatedTask) => string;
  length: (task: CreatedTask) => number | null;
  /** The day each date falls on in the account's zone, as `dayNumber`. */
  days: Record<DateFilterField, (task: CreatedTask) => number | null>;
}

function taskReadings(ctx: FilterContext): Readings {
  const { dates, timeZone } = ctx;
  const day = (read: (task: CreatedTask) => DateValue | null) =>
    once((task: CreatedTask) => {
      const value = read(task);
      return value === null ? null : dayNumber(dayOf(value, timeZone));
    });
  const instantDay = (read: (task: CreatedTask) => string | null) =>
    once((task: CreatedTask) => {
      const at = read(task);
      const value = at === null ? null : dayOfInstant(at, timeZone);
      return value === null ? null : dayNumber(value);
    });
  return {
    title: once((task) => titleKey(task.title)),
    notes: once((task) => titleKey(task.notes)),
    length: once((task) => lengthMs(task.duration)),
    days: {
      effectiveDeadline: effectiveDeadlineDay(ctx),
      deadline: day((task) => dates.get(task.id)?.deadline ?? null),
      schedule: day((task) => (task.schedule === null ? null : parseDateValue(task.schedule))),
      prioritizeDate: day((task) => dates.get(task.id)?.prioritizeDate ?? null),
      createdAt: instantDay((task) => task.createdAt),
      completedAt: instantDay((task) => task.completedAt),
    },
  };
}

const DAY_TESTS: Record<DayComparison, (day: number, wanted: number) => boolean> = {
  on: (day, wanted) => day === wanted,
  notOn: (day, wanted) => day !== wanted,
  before: (day, wanted) => day < wanted,
  after: (day, wanted) => day > wanted,
  onOrBefore: (day, wanted) => day <= wanted,
  onOrAfter: (day, wanted) => day >= wanted,
};

function dayTest(op: DayComparison, day: FilterDay, today: Temporal.PlainDate, read: (task: CreatedTask) => number | null): Test {
  const wanted = dayNumber(day.kind === 'date' ? Temporal.PlainDate.from(day.date) : today.add({ days: day.days }));
  return (task) => {
    const value = read(task);
    // "Is not" is true of a task without the date; no other comparison is.
    return value === null ? op === 'notOn' : DAY_TESTS[op](value, wanted);
  };
}

/** Empty text passes both negatives by itself. */
function textTest(op: 'contains' | 'notContains' | 'is' | 'isNot', text: string, read: (task: CreatedTask) => string): Test {
  const wanted = titleKey(text);
  switch (op) {
    case 'contains':
      return (task) => read(task).includes(wanted);
    case 'notContains':
      return (task) => !read(task).includes(wanted);
    case 'is':
      return (task) => read(task) === wanted;
    case 'isNot':
      return (task) => read(task) !== wanted;
  }
}

/** The test, or its opposite. */
const expecting = (wanted: boolean, test: Test): Test => (wanted ? test : (task) => !test(task));

function conditionTest(condition: FilterCondition, ctx: FilterContext, read: Readings): Test {
  switch (condition.field) {
    case 'list': {
      const listIds = new Set(condition.listIds);
      return expecting(condition.op === 'any', (task) => listIds.has(task.listId));
    }
    case 'tags':
      if ('tagIds' in condition) return tagTest({ mode: condition.op, tagIds: condition.tagIds }, ctx);
      return expecting(condition.op === 'empty', tagTest({ mode: 'untagged' }, ctx));
    case 'title':
      return textTest(condition.op, condition.text, read.title);
    case 'notes':
      if ('text' in condition) return textTest(condition.op, condition.text, read.notes);
      return expecting(condition.op === 'empty', (task) => task.notes.trim() === '');
    case 'duration': {
      if (!('duration' in condition)) return expecting(condition.op === 'empty', (task) => read.length(task) === null);
      const wanted = lengthMs(condition.duration) ?? 0;
      const atMost = condition.op === 'atMost';
      return (task) => {
        const length = read.length(task);
        return length !== null && (atMost ? length <= wanted : length >= wanted);
      };
    }
    case 'nextUp':
      return expecting(condition.op === 'yes', (task) => !isBlocked(task, ctx.nextUp));
    case 'highPriority':
      return expecting(condition.op === 'yes', (task) => ctx.dates.get(task.id)?.highPriority === true);
    case 'repeats':
      return expecting(condition.op === 'yes', isRecurring);
    default: {
      const day = read.days[condition.field];
      if ('within' in condition) return deadlineTest(condition.within, ctx, day);
      if ('day' in condition) return dayTest(condition.op, condition.day, ctx.today, day);
      // A completion time that can't be read is on no known day, but the task is completed.
      if (condition.field === 'completedAt') return expecting(condition.op === 'empty', (task) => task.completedAt === null);
      return expecting(condition.op === 'empty', (task) => day(task) === null);
    }
  }
}

/** Whether a task passes the filter, which must be without what is gone (`activeGroup`). An empty group is skipped. */
export function groupTest(group: FilterGroup, ctx: FilterContext): Test {
  const read = taskReadings(ctx);
  /** Null for a group with no condition in it. */
  const testOf = ({ match, items }: FilterGroup): Test | null => {
    const tests = items.flatMap((item) => (isFilterGroup(item) ? testOf(item) : conditionTest(item, ctx, read)) ?? []);
    if (tests.length === 0) return null;
    return match === 'any' ? (task) => tests.some((test) => test(task)) : (task) => tests.every((test) => test(task));
  };
  return testOf(group) ?? (() => true);
}

/** The conditions every match must pass: in groups under All, or with one item. */
function requiredConditions({ match, items }: FilterGroup): FilterCondition[] {
  if (match === 'any' && items.length > 1) return [];
  return items.flatMap((item) => (isFilterGroup(item) ? requiredConditions(item) : [item]));
}

/** What new tasks start with: the list, or null, and the tags that every match must have. */
export function groupDefaults(group: FilterGroup, tagOrder: readonly Id[], records: FilterRecords): { listId: Id | null; tagIds: Id[] } {
  const active = activeGroup(group, records);
  const lists: Id[] = [];
  const tags: Id[] = [];
  for (const condition of active === null ? [] : requiredConditions(active)) {
    if (condition.field === 'list' && condition.op === 'any' && condition.listIds.length === 1) lists.push(...condition.listIds);
    if (condition.field !== 'tags' || !('tagIds' in condition) || condition.op === 'none') continue;
    // Tags with the same title count as one.
    if (condition.op === 'all' || distinctTags(condition.tagIds, tagOrder, records.tags).length === 1) tags.push(...condition.tagIds);
  }
  // Lists that differ can't both be had; the first is as good as any.
  return { listId: lists[0] ?? null, tagIds: distinctTags(tags, tagOrder, records.tags) };
}

/**
 * The quick filters that are on, and Next up, as a filter that matches the same tasks. The filters
 * must be a preset's active ones (`activeFilters`).
 */
export function groupOfQuickFilters(filters: PresetFilters, nextUp: boolean): FilterGroup {
  const { filterLists, filterDeadline, filterTags, filterFits, filterMatch } = filters;
  const items: FilterCondition[] = [];
  // In the order of the row.
  if (filterLists.length > 0) items.push({ field: 'list', op: 'any', listIds: filterLists });
  if (filterDeadline === 'any' || filterDeadline === 'none') {
    items.push({ field: 'effectiveDeadline', op: filterDeadline === 'any' ? 'notEmpty' : 'empty' });
  } else if (filterDeadline !== null) {
    items.push({ field: 'effectiveDeadline', op: 'due', within: filterDeadline });
  }
  if (filterTags !== null) {
    items.push(filterTags.mode === 'untagged' ? { field: 'tags', op: 'empty' } : { field: 'tags', op: filterTags.mode, tagIds: filterTags.tagIds });
  }
  if (filterFits !== null) items.push({ field: 'duration', op: 'atMost', duration: filterFits });
  if (!nextUp) return { match: filterMatch, items };
  // Next up always applies as a quick filter, whatever All or Any says of the others.
  const others = filterMatch === 'any' && items.length > 0 ? [{ match: filterMatch, items }] : items;
  return { match: 'all', items: [...others, { field: 'nextUp', op: 'yes' }] };
}

/** How many conditions it holds, in all its groups. */
export function conditionCount(group: FilterGroup): number {
  return group.items.reduce((count, item) => count + (isFilterGroup(item) ? conditionCount(item) : 1), 0);
}
