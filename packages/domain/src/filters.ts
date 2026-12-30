// A preset's quick filters (Filtering and sorting): which it offers, which count, which tasks pass
// them, and what a new task takes from them. The one place that decides it, for every page.
import { dayNumber, dayOf, durationMs, parseDuration } from './dates.ts';
import { orderLists } from './lists.ts';
import type { Id, Tag, Tagging, Task } from './model.ts';
import { LIST_PREFIX } from './preset-prefixes.ts';
import { once } from './once.ts';
import type { TaskDates } from './scheduling.ts';
import { DEFAULT_PRESET_VIEW, offersShowLater, type BasePreset, type DeadlineFilter, type PresetFilters, type PresetView, type TagFilter } from './settings.ts';
import { titleKey } from './tags.ts';

/** What a preset can filter by: no `list` on Inbox, a list's preset or Shared with me. */
export type FilterKind = 'list' | 'tags' | 'deadline' | 'fits';

/** How many days from today "Next 7 days" reaches, today not counted. */
const WEEK_DAYS = 7;

/** The filters a preset offers. A stored value for any other is ignored. */
export function offeredFilters(preset: BasePreset): FilterKind[] {
  const oneList = preset === 'inbox' || preset.startsWith(LIST_PREFIX);
  // Shared with me shows tasks whose lists the user can't see.
  return oneList || preset === 'shared' ? ['tags', 'deadline', 'fits'] : ['list', 'tags', 'deadline', 'fits'];
}

/** The records filters name: only those the user has now, trashed ones left out. */
export interface FilterRecords {
  lists: ReadonlyMap<Id, unknown>;
  tags: ReadonlyMap<Id, Pick<Tag, 'title'>>;
}

function activeTags(filter: TagFilter | null, tags: FilterRecords['tags']): TagFilter | null {
  if (filter === null || filter.mode === 'untagged') return filter;
  const tagIds = filter.tagIds.filter((id) => tags.has(id));
  return tagIds.length === 0 ? null : { mode: filter.mode, tagIds };
}

/** The filters that count: offered, and without lists and tags that are gone. None while the advanced filter is on, which takes over from them. */
export function activeFilters(preset: BasePreset, view: PresetView, records: FilterRecords): PresetFilters {
  if (view.filterAdvanced !== null) return { filterLists: [], filterTags: null, filterDeadline: null, filterFits: null, filterMatch: 'all' };
  return {
    filterLists: offeredFilters(preset).includes('list') ? view.filterLists.filter((id) => records.lists.has(id)) : [],
    filterTags: activeTags(view.filterTags, records.tags),
    filterDeadline: view.filterDeadline,
    filterFits: view.filterFits,
    filterMatch: view.filterMatch,
  };
}

/** Which of the filters are on. */
export function activeKinds(filters: PresetFilters): FilterKind[] {
  const kinds: FilterKind[] = [];
  if (filters.filterLists.length > 0) kinds.push('list');
  if (filters.filterTags !== null) kinds.push('tags');
  if (filters.filterDeadline !== null) kinds.push('deadline');
  if (filters.filterFits !== null) kinds.push('fits');
  return kinds;
}

/** The properties that are lists of IDs, in a view and in the filters it holds. */
const ID_LISTS: readonly string[] = ['filterLists', 'tagIds', 'listIds'];

/** A value as text, with the IDs in one order, since ticking the same lists or tags in another is no change. */
const comparable = (property: string, value: unknown): string =>
  JSON.stringify({ [property]: value }, (key, inner: unknown) => (ID_LISTS.includes(key) ? [...(inner as Id[])].sort() : inner));

/** Whether two views' property has the same value; list and tag IDs compare as sets. Both are as the settings give them, with their properties in one order. */
export function sameViewValue(property: keyof PresetView, a: PresetView, b: PresetView): boolean {
  return comparable(property, a[property]) === comparable(property, b[property]);
}

/** Whether what the preset shows differs from `original`, its default (`defaultViewOf`): the page, a toggle it offers, the filters that count, or the sorts. */
export function isChanged(preset: BasePreset, view: PresetView, original: PresetView, records: FilterRecords): boolean {
  /** Without what is ignored: filters that don't count, and a toggle that isn't offered. */
  const counted = (from: PresetView): PresetView => ({
    ...from,
    ...activeFilters(preset, from, records),
    showBlocked: from.filterAdvanced !== null || from.showBlocked,
    showLater: !offersShowLater(preset) || from.showLater,
  });
  const [now, before] = [counted(view), counted(original)];
  return (Object.keys(DEFAULT_PRESET_VIEW) as (keyof PresetView)[]).some((property) => !sameViewValue(property, now, before));
}

/** What the filters read of tasks beside the tasks themselves. */
export interface FilterContext {
  dates: ReadonlyMap<Id, TaskDates>;
  today: Temporal.PlainDate;
  /** The account's time zone. */
  timeZone: string;
  tags: FilterRecords['tags'];
  taggings: Iterable<Tagging>;
  /** The tasks that are next up (see next-up.ts). */
  nextUp: ReadonlySet<Id>;
}

/** The titles of tags, as keys: each tag's, and those of each task's tags. */
interface TagKeys {
  byTag: ReadonlyMap<Id, string>;
  byTask: ReadonlyMap<Id, ReadonlySet<string>>;
}

const tagKeysMade = new WeakMap<FilterContext, TagKeys>();

/** Made once for a context, as many conditions can be on tags, and its taggings may be walkable only once. */
function tagKeys(ctx: FilterContext): TagKeys {
  const made = tagKeysMade.get(ctx);
  if (made !== undefined) return made;
  const byTag = new Map([...ctx.tags].map(([id, tag]) => [id, titleKey(tag.title)]));
  const byTask = new Map<Id, Set<string>>();
  for (const { taskId, tagId } of ctx.taggings) {
    const key = byTag.get(tagId);
    if (key !== undefined) byTask.set(taskId, (byTask.get(taskId) ?? new Set()).add(key));
  }
  const keys = { byTag, byTask };
  tagKeysMade.set(ctx, keys);
  return keys;
}

/** Tags match by title, as a tag's page does; tags the user can't see don't count. */
export function tagTest(filter: TagFilter, ctx: FilterContext): (task: Task) => boolean {
  const { byTag, byTask } = tagKeys(ctx);
  if (filter.mode === 'untagged') return (task) => !byTask.has(task.id);
  const wanted = filter.tagIds.map((id) => byTag.get(id)).filter((key) => key !== undefined);
  const has = (task: Task) => (key: string) => byTask.get(task.id)?.has(key) ?? false;
  switch (filter.mode) {
    case 'any':
      return (task) => wanted.some(has(task));
    case 'all':
      return (task) => wanted.every(has(task));
    case 'none':
      return (task) => !wanted.some(has(task));
  }
}

/** The day (`dayNumber`) of a task's effective deadline, or null for none. Worked out once per task, for all that read it. */
export function effectiveDeadlineDay({ dates, timeZone }: FilterContext): (task: Task) => number | null {
  return once((task: Task) => {
    const deadline = dates.get(task.id)?.effectiveDeadline ?? null;
    return deadline === null ? null : dayNumber(dayOf(deadline, timeZone));
  });
}

/** Goes by the effective deadline's day (`effectiveDeadlineDay`), so implied deadlines count. */
export function deadlineTest<T extends Task>(filter: DeadlineFilter, { dates, today }: FilterContext, dayOfTask: (task: T) => number | null): (task: T) => boolean {
  if (filter === 'none') return (task) => dayOfTask(task) === null;
  if (filter === 'any') return (task) => dayOfTask(task) !== null;
  // Overdue tasks are still to be done or rescheduled, so Today and the next 7 days have them too.
  const overdue = (task: Task): boolean => dates.get(task.id)?.overdue === true;
  if (filter === 'overdue') return overdue;
  const first = dayNumber(today);
  const last = filter === 'today' ? first : dayNumber(today.add({ days: WEEK_DAYS }));
  return (task) => {
    if (overdue(task)) return true;
    const day = dayOfTask(task);
    return day !== null && day >= first && day <= last;
  };
}

/** How long a stored duration is, or null for none. */
export function lengthMs(duration: string | null): number | null {
  const parsed = duration === null ? null : parseDuration(duration);
  return parsed === null ? null : durationMs(parsed);
}

/** Whether a task passes the filters, which must be a preset's active ones (`activeFilters`). */
export function filterTest(filters: PresetFilters, ctx: FilterContext): (task: Task) => boolean {
  const { filterLists, filterTags, filterDeadline } = filters;
  const tests: ((task: Task) => boolean)[] = [];
  if (filterLists.length > 0) tests.push((task) => filterLists.includes(task.listId));
  if (filterTags !== null) tests.push(tagTest(filterTags, ctx));
  if (filterDeadline !== null) tests.push(deadlineTest(filterDeadline, ctx, effectiveDeadlineDay(ctx)));
  const available = lengthMs(filters.filterFits);
  if (available !== null) {
    tests.push((task) => {
      const length = lengthMs(task.duration);
      return length !== null && length <= available;
    });
  }
  if (tests.length === 0) return () => true;
  return filters.filterMatch === 'any' ? (task) => tests.some((test) => test(task)) : (task) => tests.every((test) => test(task));
}

/** The tags in the user's order, only the first of those with the same title. */
export function distinctTags(tagIds: readonly Id[], tagOrder: readonly Id[], tags: FilterRecords['tags']): Id[] {
  const chosen = tagIds.flatMap((id) => {
    const tag = tags.get(id);
    return tag === undefined ? [] : [{ id, title: tag.title }];
  });
  const byKey = new Map<string, Id>();
  for (const { id, title } of orderLists(chosen, tagOrder)) {
    const key = titleKey(title);
    if (!byKey.has(key)) byKey.set(key, id);
  }
  return [...byKey.values()];
}

/**
 * What new tasks start with: one list or null, and tags. Nothing under Any with two or more kinds
 * on. The filters must be a preset's active ones (`activeFilters`).
 */
export function filterDefaults(filters: PresetFilters, tagOrder: readonly Id[], records: FilterRecords): { listId: Id | null; tagIds: Id[] } {
  if (filters.filterMatch === 'any' && activeKinds(filters).length > 1) return { listId: null, tagIds: [] };
  const { filterLists, filterTags } = filters;
  const listId = filterLists.length === 1 ? (filterLists[0] ?? null) : null;
  if (filterTags === null || filterTags.mode === 'untagged' || filterTags.mode === 'none') return { listId, tagIds: [] };
  const tagIds = distinctTags(filterTags.tagIds, tagOrder, records.tags);
  return { listId, tagIds: filterTags.mode === 'all' || tagIds.length === 1 ? tagIds : [] };
}
