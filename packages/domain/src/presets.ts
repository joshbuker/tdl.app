import { listRole, visibleTaskIds, type AccessData } from './access/resolver.ts';
import { activeGroup, groupTest } from './advanced-filter.ts';
import { dayOf, dayOfInstant, parseDateValue, todayIn, type DateValue } from './dates.ts';
import { activeFilters, filterTest, type FilterContext, type FilterRecords } from './filters.ts';
import type { Graph } from './graph/graph.ts';
import type { CreatedTask, Id, Link, Tag, Tagging, Task } from './model.ts';
import { isBlocked, nextUpTaskIds } from './next-up.ts';
import { LIST_PREFIX } from './preset-prefixes.ts';
import { taskDates, type TaskDates } from './scheduling.ts';
import { offersShowLater, type BasePreset, type PresetView } from './settings.ts';
import { taskSorter } from './sorting.ts';
import { tagIdOfPreset, taskIdsWithTagTitle } from './tags.ts';
import { userGraph } from './view.ts';

/** The preset that shows one list. */
export function listPresetId(listId: Id): BasePreset {
  return `${LIST_PREFIX}${listId}`;
}

/** The list a preset shows, or null for any other preset. */
export function listIdOfPreset(preset: BasePreset): Id | null {
  return preset.startsWith(LIST_PREFIX) ? preset.slice(LIST_PREFIX.length) : null;
}

export interface PresetInput {
  access: AccessData;
  /** The lists the user has now, trashed ones left out: a filter ignores any other (`access` knows trashed ones too). */
  lists: ReadonlyMap<Id, unknown>;
  tasks: Iterable<CreatedTask>;
  links: Iterable<Link>;
  userId: Id;
  defaultListId: Id;
  /** The account's time zone: "today" and every date are read in it. */
  timeZone: string;
  now: Temporal.Instant;
  /** The tags the user can see, for a tag's preset and the tags filter; none when absent. */
  tags?: ReadonlyMap<Id, Tag>;
  taggings?: Iterable<Tagging>;
}

export interface PresetResult {
  tasks: CreatedTask[];
  /** Tasks the preset matches that its filters or show/hide toggles hide. */
  hiddenCount: number;
  /** The tasks the user sees that are next up (see next-up.ts), for marking the rows. */
  nextUp: Set<Id>;
  /** The dates of every task shown (see scheduling.ts). */
  dates: Map<Id, TaskDates>;
  /** The graph the user sees, for what a row says of its links. */
  graph: Graph;
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Incomplete first, then by creation time, then by ID. */
function byDisplayOrder(a: CreatedTask, b: CreatedTask): number {
  return (
    Number(a.completedAt !== null) - Number(b.completedAt !== null) ||
    byText(a.createdAt, b.createdAt) ||
    byText(a.id, b.id)
  );
}

/** Today's order: the display order, with the completed ones in the order they were completed. */
function byTodayOrder(a: CreatedTask, b: CreatedTask): number {
  if (a.completedAt !== null && b.completedAt !== null) return byText(a.completedAt, b.completedAt) || byText(a.id, b.id);
  return byDisplayOrder(a, b);
}

/** The order a preset's tasks are in before its sorts; Upcoming's are by day first (`upcomingDays`). */
export function presetOrder(preset: BasePreset): (a: CreatedTask, b: CreatedTask) => number {
  return preset === 'today' ? byTodayOrder : byDisplayOrder;
}

const readDate = (text: string | null): DateValue | null => (text === null ? null : parseDateValue(text));

/** The day a task is scheduled for, in the account's zone, or null if it has no schedule. */
function scheduledDay(task: Task, zone: string): Temporal.PlainDate | null {
  const value = readDate(task.schedule);
  return value === null ? null : dayOf(value, zone);
}

/** Whether a completion time falls on `day` in `zone`; one that can't be read falls on none. */
function completedOn(completedAt: string, day: Temporal.PlainDate, zone: string): boolean {
  return dayOfInstant(completedAt, zone)?.equals(day) ?? false;
}

/** Today's tasks: incomplete ones scheduled today or earlier, flagged high priority, or with an effective deadline today or earlier; and those completed today. */
function dueToday(task: CreatedTask, dates: TaskDates, today: Temporal.PlainDate, zone: string): boolean {
  if (task.completedAt !== null) return completedOn(task.completedAt, today, zone);
  const scheduled = scheduledDay(task, zone);
  if (scheduled !== null && Temporal.PlainDate.compare(scheduled, today) <= 0) return true;
  if (dates.highPriority) return true;
  return dates.effectiveDeadline !== null && Temporal.PlainDate.compare(dayOf(dates.effectiveDeadline, zone), today) <= 0;
}

/** The tasks a built-in or list preset matches, before the filters and show/hide toggles. */
function matches(
  input: PresetInput,
  preset: Exclude<BasePreset, 'today' | 'upcoming'>,
  task: CreatedTask,
): boolean {
  const { access, userId } = input;
  switch (preset) {
    case 'inbox':
      return task.listId === input.defaultListId;
    case 'all':
      return true;
    case 'shared':
      return (
        listRole(access, userId, task.listId) === null &&
        access.grants.some((g) => g.userId === userId && g.target.kind === 'task' && g.target.id === task.id)
      );
    default:
      return task.listId === listIdOfPreset(preset);
  }
}

/** The visible tasks, the graph's dates, and next up: what every preset works from. */
export function prepare(input: PresetInput) {
  const tasks = [...input.tasks];
  const links = [...input.links];
  const visible = visibleTaskIds(input.access, input.userId);
  const g = userGraph(input.access, tasks, links, input.userId);
  const allDates = taskDates(g, { timeZone: input.timeZone, now: input.now });
  return {
    visibleTasks: tasks.filter((t) => visible.has(t.id)),
    graph: g,
    allDates,
    nextUp: nextUpTaskIds(g),
    // Copied, as the app gives a map's values, which can be walked only once, and a tag's page and the filters both read them.
    taggings: [...(input.taggings ?? [])],
    today: todayIn(input.timeZone, input.now),
  };
}

export type Prepared = ReturnType<typeof prepare>;

export function datesOfShown(all: Map<Id, TaskDates>, shown: Iterable<Task>): Map<Id, TaskDates> {
  const dates = new Map<Id, TaskDates>();
  for (const t of shown) dates.set(t.id, all.get(t.id) as TaskDates);
  return dates;
}

/** Where Upcoming lists a task: at its schedule, or without one at its own deadline. Null unless that is after today. */
function upcomingAt(task: Task, today: Temporal.PlainDate, zone: string): { value: DateValue; asDeadline: boolean } | null {
  const schedule = readDate(task.schedule);
  const value = schedule ?? readDate(task.deadline);
  if (value === null || Temporal.PlainDate.compare(dayOf(value, zone), today) <= 0) return null;
  return { value, asDeadline: schedule === null };
}

/** Which of the visible tasks a preset matches, before the filters and show/hide toggles. */
export function matcher(input: PresetInput, preset: BasePreset, { allDates, taggings, today }: Prepared): (task: CreatedTask) => boolean {
  if (preset === 'upcoming') return (t) => upcomingAt(t, today, input.timeZone) !== null;
  if (preset === 'today') return (t) => dueToday(t, allDates.get(t.id) as TaskDates, today, input.timeZone);
  const tagId = tagIdOfPreset(preset);
  if (tagId === null) return (t) => matches(input, preset, t);
  const tagged = taskIdsWithTagTitle(tagId, input.tags ?? new Map(), taggings);
  return (t) => tagged.has(t.id);
}

/** Which tasks pass the preset's filters: the advanced filter while it is on, even if nothing in it counts, otherwise the quick filters. */
function passesFilters(preset: BasePreset, view: PresetView, records: FilterRecords, ctx: FilterContext): (task: CreatedTask) => boolean {
  if (view.filterAdvanced === null) {
    const passes = filterTest(activeFilters(preset, view, records), ctx);
    // Next up always applies, whatever All or Any says of the filters.
    return (t) => (view.showBlocked || !isBlocked(t, ctx.nextUp)) && passes(t);
  }
  const group = activeGroup(view.filterAdvanced, records);
  return group === null ? () => true : groupTest(group, ctx);
}

/** Which of the tasks a preset matches it shows: those that pass its toggles, and its filters. */
export function showTest(input: PresetInput, preset: BasePreset, view: PresetView, { allDates, nextUp, taggings, today }: Prepared): (task: CreatedTask) => boolean {
  const zone = input.timeZone;
  const tags = input.tags ?? new Map<Id, Tag>();
  const ctx = { dates: allDates, today, timeZone: zone, tags, taggings, nextUp };
  const passes = passesFilters(preset, view, { lists: input.lists, tags }, ctx);
  return (t) => {
    // These toggles always apply, whatever the filters are.
    if (!view.showCompleted && t.completedAt !== null) return false;
    // What Today and Upcoming match by their own dates stays; every other page can defer tasks scheduled later.
    if (!view.showLater && offersShowLater(preset)) {
      const scheduled = scheduledDay(t, zone);
      if (scheduled !== null && Temporal.PlainDate.compare(scheduled, today) > 0) return false;
    }
    return passes(t);
  };
}

/** The tasks a preset shows the user, in display order and then by its sorts, and how many its filters and toggles hide. */
export function presetTasks(input: PresetInput, preset: Exclude<BasePreset, 'upcoming'>, view: PresetView): PresetResult {
  const prepared = prepare(input);
  const { visibleTasks, graph, allDates, nextUp } = prepared;
  const matched = visibleTasks
    .filter(matcher(input, preset, prepared))
    .sort(presetOrder(preset));
  const shown = matched.filter(showTest(input, preset, view, prepared));
  const sort = taskSorter(view.sorts, { graph, dates: allDates, timeZone: input.timeZone });
  return { tasks: sort(shown), hiddenCount: matched.length - shown.length, nextUp, dates: datesOfShown(allDates, shown), graph };
}

export interface UpcomingEntry {
  task: CreatedTask;
  /** The task is listed under its own deadline, having no schedule. */
  asDeadline: boolean;
}

export interface UpcomingDay {
  date: Temporal.PlainDate;
  entries: UpcomingEntry[];
}

export interface UpcomingResult extends Omit<PresetResult, 'tasks'> {
  days: UpcomingDay[];
}

/** A task Upcoming has, and where it lists it. */
interface UpcomingItem {
  task: CreatedTask;
  value: DateValue;
  asDeadline: boolean;
}

/** Those of the tasks that Upcoming has, in the order given. */
export function upcomingItems(tasks: readonly CreatedTask[], today: Temporal.PlainDate, zone: string): UpcomingItem[] {
  return tasks.flatMap((task) => {
    const at = upcomingAt(task, today, zone);
    return at === null ? [] : [{ task, ...at }];
  });
}

/** Upcoming's tasks, given in display order, by day, each day in the order of the sorts. */
export function upcomingDays(items: readonly UpcomingItem[], sort: ReturnType<typeof taskSorter>, zone: string): UpcomingDay[] {
  const byDay = new Map<string, { date: Temporal.PlainDate; items: UpcomingItem[] }>();
  for (const item of items) {
    const date = dayOf(item.value, zone);
    const key = date.toString();
    const day = byDay.get(key) ?? { date, items: [] };
    day.items.push(item);
    byDay.set(key, day);
  }
  // Before the sorts: timed entries first, by time; then the rest; each tie as given, in display order.
  const rank = (i: UpcomingItem) => (i.value.kind === 'dateTime' ? 0 : 1);
  const time = (i: UpcomingItem) => (i.value.kind === 'dateTime' ? i.value.at.epochMilliseconds : 0);
  const asDeadline = new Set(items.filter((i) => i.asDeadline).map((i) => i.task.id));
  return [...byDay.values()]
    .sort((a, b) => Temporal.PlainDate.compare(a.date, b.date))
    .map(({ date, items: ofDay }) => ({
      date,
      entries: sort(ofDay.sort((a, b) => rank(a) - rank(b) || time(a) - time(b)).map((i) => i.task)).map((task) => ({
        task,
        asDeadline: asDeadline.has(task.id),
      })),
    }));
}

/** Tasks scheduled after today, and unscheduled tasks with their own deadline after today, by day, each day in the order of the sorts. */
export function upcomingTasks(input: PresetInput, view: PresetView): UpcomingResult {
  const prepared = prepare(input);
  const { visibleTasks, graph, allDates, nextUp, today } = prepared;
  const zone = input.timeZone;
  const matched = upcomingItems(visibleTasks.sort(byDisplayOrder), today, zone);
  const shows = showTest(input, 'upcoming', view, prepared);
  const shown = matched.filter(({ task }) => shows(task));
  return {
    days: upcomingDays(shown, taskSorter(view.sorts, { graph, dates: allDates, timeZone: zone }), zone),
    hiddenCount: matched.length - shown.length,
    nextUp,
    dates: datesOfShown(allDates, shown.map((i) => i.task)),
    graph,
  };
}

/** Whether the tasks come from more than one list. */
export function spansLists(tasks: readonly Task[]): boolean {
  return new Set(tasks.map((t) => t.listId)).size > 1;
}
