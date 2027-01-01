import type { Me } from '@tdl/app-core';
import {
  baseOf,
  blockedInTotal,
  contrastText,
  listColor,
  dayOf,
  isHiddenHere,
  isRecurring,
  listIdOfPreset,
  parseDateValue,
  parseDuration,
  presetTasks,
  presetView,
  sameTitle,
  isSavedPreset,
  savedIdOfPreset,
  spansLists,
  tagIdOfPreset,
  todayIn,
  upcomingTasks,
  type BasePreset,
  type CreatedTask,
  type TaskDates,
  type UpcomingEntry,
  type Id,
  type List,
  type Page,
  type PresetId,
  type PresetInput,
  type PresetResult,
  type Settings,
} from '@tdl/domain';
import { accessData, type DeviceState } from '@tdl/sync';
import { listControls } from './sharing-display.ts';
import { subtaskCounts } from './subtasks-display.ts';
import { pageContent } from './sync-display.ts';
import { listIcon, tagIcon } from '../shell/list-icons.ts';
import {
  idealAfter,
  tagChips,
  type ListChip,
  type TaskRow,
  type ViewContext,
} from './task-display.ts';

// What a preset's List page shows (Inbox, Shared with me, All tasks, a list, a tag or a saved one),
// worked out from the replica's state. Which tasks a preset matches is domain code (presetTasks);
// this module only picks what to show.

export type EmptyView =
  { kind: 'nothing'; messageKey: string } | { kind: 'filtered'; hiddenCount: number };

export interface PresetPageView {
  /** A built-in preset's i18n key, or null for a list, a tag or a saved preset. */
  titleKey: string | null;
  /** The title of a list, a tag or a saved preset, or null for a built-in preset (and for one not on the device). */
  title: string | null;
  rows: TaskRow[];
  /** Upcoming's tasks by day, earliest first (and `rows` is empty then); null on every other page. */
  days: { date: Temporal.PlainDate; rows: TaskRow[] }[] | null;
  /** Why there are no rows, or null when there are some. */
  empty: EmptyView | null;
  /** The list the page adds to (its empty state offers + Add task): the list, or the default list for Inbox and a tag, for a saved preset too; null elsewhere, or if the user can't add tasks there. */
  addToListId: Id | null;
  /** The list's owner, when it isn't the user; null for a saved preset, which isn't the list. */
  sharedBy: Id | null;
  /** As the slice's `pageContent`: a list or tag not synced yet is loading, not "not found". */
  content: 'found' | 'loading' | 'not-found';
  /** What the page says when its content isn't found (an i18n key). */
  notFoundKey: string;
}

export interface PresetHeaderView {
  /** The list the header's Share button shares, or null for no Share button. */
  shareListId: Id | null;
  /** The list's owner, when it isn't the user. */
  sharedBy: Id | null;
}

/** The one list a preset shows: the default list for Inbox, the list for a list's preset; none for a tag. */
function presetListId(me: Me, preset: BasePreset): Id | null {
  return preset === 'inbox' ? me.defaultListId : listIdOfPreset(preset);
}

function ownerIfNotMe(state: DeviceState, me: Me, listId: Id | null): Id | null {
  const ownerId = listId === null ? undefined : state.lists.get(listId)?.ownerId;
  return ownerId === undefined || ownerId === me.userId ? null : ownerId;
}

/**
 * What the header adds on a preset's page: Share for the list it shows, and who shares that list.
 * Nothing for a saved preset, also when it was made on a list: it isn't the list.
 */
export function presetHeaderView(state: DeviceState, me: Me, preset: PresetId): PresetHeaderView {
  const listId = isSavedPreset(preset) ? null : presetListId(me, preset);
  const share = listId !== null && listControls(state, me.userId, listId).share;
  return { shareListId: share ? listId : null, sharedBy: ownerIfNotMe(state, me, listId) };
}

/** A tag's icon in its colour, which the header shows before its name; null for any other preset. */
export function presetTagIcon(
  state: DeviceState,
  preset: PresetId,
): { icon: string; color: string } | null {
  if (isSavedPreset(preset)) return null;
  const tag = state.tags.get(tagIdOfPreset(preset) ?? '');
  return tag === undefined ? null : { icon: tagIcon(tag.icon), color: listColor(tag) };
}

/** The "nothing there" message of each kind of preset (i18n keys, checked by keys.test.ts). */
export const EMPTY_MESSAGE_KEYS = {
  inbox: 'empty.inbox',
  today: 'empty.today',
  upcoming: 'empty.upcoming',
  shared: 'empty.shared',
  all: 'empty.all',
  list: 'empty.list',
  tag: 'empty.tag',
} as const;

function emptyMessageKey(preset: BasePreset): string {
  if (tagIdOfPreset(preset) !== null) return EMPTY_MESSAGE_KEYS.tag;
  return preset === 'inbox' ||
    preset === 'today' ||
    preset === 'upcoming' ||
    preset === 'shared' ||
    preset === 'all'
    ? EMPTY_MESSAGE_KEYS[preset]
    : EMPTY_MESSAGE_KEYS.list;
}

/** What a page that isn't found says: a saved preset's, that what it was made from is gone (i18n keys, checked by keys.test.ts). */
export const NOT_FOUND_KEYS = {
  other: 'errors.not-found',
  savedList: 'errors.saved-list-gone',
  savedTag: 'errors.saved-tag-gone',
} as const;

/** What the domain's preset rules read, from the device's state. */
export function presetInput(
  state: DeviceState,
  me: Me,
  { timeZone, now }: Pick<ViewContext, 'timeZone' | 'now'>,
): PresetInput {
  return {
    access: accessData(state),
    lists: state.lists,
    tasks: state.tasks.values(),
    links: state.links.values(),
    userId: me.userId,
    defaultListId: me.defaultListId,
    timeZone,
    now,
    tags: state.tags,
    taggings: state.taggings.values(),
  };
}

/** Whether the preset has the task, but its filters or toggles hide it on this page of it. */
export function hiddenOnPreset(
  state: DeviceState,
  me: Me,
  settings: Settings,
  preset: PresetId,
  ctx: Pick<ViewContext, 'timeZone' | 'now'>,
  taskId: Id,
  page: Page,
): boolean {
  const base = baseOf(settings, preset);
  if (base === null) return false;
  return isHiddenHere(
    presetInput(state, me, ctx),
    base,
    presetView(settings, preset),
    taskId,
    page,
  );
}

/** What a preset's page has whether it is List or Tree: all but its tasks. */
export type PresetFrame = Omit<PresetPageView, 'rows' | 'days' | 'empty'>;

/** A page without its content: still loading, or not found. */
function emptyFrame(
  titleKey: string | null,
  title: string | null,
  content: PresetPageView['content'],
): PresetFrame {
  return {
    titleKey,
    title,
    addToListId: null,
    sharedBy: null,
    content,
    notFoundKey: NOT_FOUND_KEYS.other,
  };
}

/** A preset's page without its tasks. `base`: the preset whose tasks it shows; null while there are none to show. */
export function presetFrame(
  state: DeviceState,
  me: Me,
  settings: Settings,
  preset: PresetId,
): { frame: PresetFrame; base: BasePreset | null } {
  const saved = settings.saved.get(savedIdOfPreset(preset) ?? '');
  const base = baseOf(settings, preset);
  if (base === null) {
    return { frame: emptyFrame(null, null, pageContent(false, state, me.defaultListId)), base };
  }
  const listId = presetListId(me, base);
  const list = listId === null ? undefined : state.lists.get(listId);
  const tagId = tagIdOfPreset(base);
  const tag = tagId === null ? undefined : state.tags.get(tagId);
  // Built-in presets other than Inbox are there once the first sync has brought the user's data.
  const found =
    listId === null && tagId === null
      ? state.lists.has(me.defaultListId)
      : list !== undefined || tag !== undefined;
  const content = pageContent(found, state, me.defaultListId);
  const builtIn = saved === undefined && listIdOfPreset(base) === null && tagId === null;
  const titleKey = builtIn ? `presets.${base}` : null;
  const title = builtIn ? null : ((saved ?? list ?? tag)?.title ?? null);
  const goneKey = tagId === null ? NOT_FOUND_KEYS.savedList : NOT_FOUND_KEYS.savedTag;
  const notFoundKey = saved === undefined ? NOT_FOUND_KEYS.other : goneKey;
  if (content !== 'found') {
    return { frame: { ...emptyFrame(titleKey, title, content), notFoundKey }, base: null };
  }
  // A tag's tasks can be in any list, so a new one starts in the default list.
  const addTo = tagId === null ? listId : me.defaultListId;
  const canAdd = addTo !== null && listControls(state, me.userId, addTo).addTasks;
  const frame = {
    titleKey,
    title,
    addToListId: canAdd ? addTo : null,
    sharedBy: saved === undefined ? ownerIfNotMe(state, me, listId) : null,
    content,
    notFoundKey,
  };
  return { frame, base };
}

/** Why a page that was found shows no tasks. */
export function emptyView(base: BasePreset, hiddenCount: number): EmptyView {
  return hiddenCount > 0
    ? { kind: 'filtered', hiddenCount }
    : { kind: 'nothing', messageKey: emptyMessageKey(base) };
}

/** Makes the rows of a page's tasks. `tasks`: all those it has, which say whether rows name their list. */
export function rowMaker(
  state: DeviceState,
  base: BasePreset,
  ctx: ViewContext,
  tasks: readonly CreatedTask[],
  { nextUp, dates, graph }: Pick<PresetResult, 'nextUp' | 'dates' | 'graph'>,
): (entry: UpcomingEntry) => TaskRow {
  const tag = state.tags.get(tagIdOfPreset(base) ?? '');
  const showList = spansLists(tasks);
  const today = todayIn(ctx.timeZone, ctx.now);
  const counts = subtaskCounts(state);
  const blocks = blockedInTotal(graph);
  return ({ task, asDeadline }) => ({
    id: task.id,
    title: task.title,
    completed: task.completedAt !== null,
    completedAt: task.completedAt,
    nextUp: nextUp.has(task.id),
    ...dateFields(task, dates.get(task.id), today, ctx.timeZone, asDeadline),
    subtasks: counts.get(task.id) ?? null,
    repeats: isRecurring(task),
    // A task shared on its own may be in a list that isn't on the device: no name to show.
    list: showList ? listName(state, task.listId) : null,
    tags: tagChips(state, task.id, ctx.tagOrder).filter(
      (chip) => tag === undefined || !sameTitle(chip.title, tag.title),
    ),
    idealAfter: idealAfter(graph, task.id),
    hasNotes: task.notes.trim() !== '',
    blocks: task.completedAt === null ? blocks(task.id) : 0,
  });
}

/** What a preset's page shows, by its view in the settings: for a saved one, the tasks of the preset it was made from. */
export function presetPageView(
  state: DeviceState,
  me: Me,
  settings: Settings,
  preset: PresetId,
  ctx: ViewContext,
): PresetPageView {
  const { frame, base } = presetFrame(state, me, settings, preset);
  if (base === null) return { ...frame, rows: [], days: null, empty: null };

  const input = presetInput(state, me, ctx);
  const view = presetView(settings, preset);
  const result = base === 'upcoming' ? upcomingTasks(input, view) : presetTasks(input, base, view);
  const entries =
    'days' in result
      ? result.days.flatMap((day) => day.entries)
      : result.tasks.map((task) => ({ task, asDeadline: false }));
  const tasks = entries.map((entry) => entry.task);
  const toRow = rowMaker(state, base, ctx, tasks, result);
  const days =
    'days' in result
      ? result.days.map((day) => ({ date: day.date, rows: day.entries.map(toRow) }))
      : null;
  return {
    ...frame,
    rows: days === null ? entries.map(toRow) : [],
    days,
    empty: entries.length === 0 ? emptyView(base, result.hiddenCount) : null,
  };
}

/** A row's dates: the plan (missed once its day has passed unfinished), the effective deadline, and the flag. */
function dateFields(
  task: CreatedTask,
  dates: TaskDates | undefined,
  today: Temporal.PlainDate,
  zone: string,
  asDeadline: boolean,
): Pick<TaskRow, 'schedule' | 'deadline' | 'highPriority'> {
  const planned = task.schedule === null ? null : parseDateValue(task.schedule);
  const schedule =
    planned === null
      ? null
      : {
          value: planned,
          duration: task.duration === null ? null : parseDuration(task.duration),
          missed:
            task.completedAt === null &&
            Temporal.PlainDate.compare(dayOf(planned, zone), today) < 0,
        };
  const effective = dates?.effectiveDeadline ?? null;
  const deadline =
    effective === null
      ? null
      : {
          value: effective,
          implied: dates?.impliedDeadline != null,
          overdue: dates?.overdue ?? false,
          asDeadline,
        };
  return { schedule, deadline, highPriority: dates?.highPriority ?? false };
}

function listName(state: DeviceState, listId: Id): ListChip | null {
  const list = state.lists.get(listId);
  return list === undefined ? null : listChip(list);
}

/** A list's chip: its title, and its icon on its colour, in the text colour that contrasts. */
export function listChip(list: List): ListChip {
  const color = listColor(list);
  return {
    id: list.id,
    title: list.title,
    icon: listIcon(list.icon),
    color,
    textColor: contrastText(color),
  };
}
