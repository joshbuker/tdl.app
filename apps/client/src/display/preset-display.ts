import type { Me } from '@tdl/app-core';
import {
  contrastText,
  listColor,
  dayOf,
  isHiddenHere,
  isRecurring,
  listIdOfPreset,
  parseDateValue,
  parseDuration,
  presetTasks,
  sameTitle,
  spansLists,
  tagIdOfPreset,
  todayIn,
  upcomingTasks,
  type CreatedTask,
  type TaskDates,
  type UpcomingEntry,
  type Id,
  type List,
  type PresetId,
  type PresetInput,
  type PresetView,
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

// What a preset's List page shows (Inbox, Shared with me, All tasks, a list or a tag), worked out from
// the replica's state. Which tasks a preset matches is domain code (presetTasks); this module only
// picks what to show.

export type EmptyView =
  { kind: 'nothing'; messageKey: string } | { kind: 'filtered'; hiddenCount: number };

export interface PresetPageView {
  /** A built-in preset's i18n key, or null for a list or tag. */
  titleKey: string | null;
  /** A list's or tag's title, or null for a built-in preset (and for one not on the device). */
  title: string | null;
  rows: TaskRow[];
  /** Upcoming's tasks by day, earliest first (and `rows` is empty then); null on every other page. */
  days: { date: Temporal.PlainDate; rows: TaskRow[] }[] | null;
  /** Why there are no rows, or null when there are some. */
  empty: EmptyView | null;
  /** The list the page adds to (its empty state offers + Add task): the list, or the default list for Inbox and a tag; null elsewhere, or if the user can't add tasks there. */
  addToListId: Id | null;
  /** The list's owner, when it isn't the user. */
  sharedBy: Id | null;
  /** As the slice's `pageContent`: a list or tag not synced yet is loading, not "not found". */
  content: 'found' | 'loading' | 'not-found';
}

export interface PresetHeaderView {
  /** The list the header's Share button shares, or null for no Share button. */
  shareListId: Id | null;
  /** The list's owner, when it isn't the user. */
  sharedBy: Id | null;
}

/** The one list a preset shows: the default list for Inbox, the list for a list's preset; none for a tag. */
function presetListId(me: Me, preset: PresetId): Id | null {
  return preset === 'inbox' ? me.defaultListId : listIdOfPreset(preset);
}

function ownerIfNotMe(state: DeviceState, me: Me, listId: Id | null): Id | null {
  const ownerId = listId === null ? undefined : state.lists.get(listId)?.ownerId;
  return ownerId === undefined || ownerId === me.userId ? null : ownerId;
}

/** What the header adds on a preset's page: Share for the list it shows, and who shares that list. */
export function presetHeaderView(state: DeviceState, me: Me, preset: PresetId): PresetHeaderView {
  const listId = presetListId(me, preset);
  const share = listId !== null && listControls(state, me.userId, listId).share;
  return { shareListId: share ? listId : null, sharedBy: ownerIfNotMe(state, me, listId) };
}

/** A tag's icon in its colour, which the header shows before its name; null for any other preset. */
export function presetTagIcon(
  state: DeviceState,
  preset: PresetId,
): { icon: string; color: string } | null {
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

function emptyMessageKey(preset: PresetId): string {
  if (tagIdOfPreset(preset) !== null) return EMPTY_MESSAGE_KEYS.tag;
  return preset === 'inbox' ||
    preset === 'today' ||
    preset === 'upcoming' ||
    preset === 'shared' ||
    preset === 'all'
    ? EMPTY_MESSAGE_KEYS[preset]
    : EMPTY_MESSAGE_KEYS.list;
}

/** What the domain's preset rules read, from the device's state. */
function presetInput(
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

/** Whether the preset has the task, but its page's filters or toggles hide it. */
export function hiddenOnPreset(
  state: DeviceState,
  me: Me,
  preset: PresetId,
  view: PresetView,
  ctx: Pick<ViewContext, 'timeZone' | 'now'>,
  taskId: Id,
): boolean {
  return isHiddenHere(presetInput(state, me, ctx), preset, view, taskId);
}

export function presetPageView(
  state: DeviceState,
  me: Me,
  preset: PresetId,
  view: PresetView,
  ctx: ViewContext,
): PresetPageView {
  const listId = presetListId(me, preset);
  const list = listId === null ? undefined : state.lists.get(listId);
  const tagId = tagIdOfPreset(preset);
  const tag = tagId === null ? undefined : state.tags.get(tagId);
  // Built-in presets other than Inbox are there once the first sync has brought the user's data.
  const found =
    listId === null && tagId === null
      ? state.lists.has(me.defaultListId)
      : list !== undefined || tag !== undefined;
  const content = pageContent(found, state, me.defaultListId);
  const builtIn = listIdOfPreset(preset) === null && tagId === null;
  const titleKey = builtIn ? `presets.${preset}` : null;
  const title = builtIn ? null : ((list ?? tag)?.title ?? null);
  if (content !== 'found') {
    return {
      titleKey,
      title,
      rows: [],
      days: null,
      empty: null,
      addToListId: null,
      sharedBy: null,
      content,
    };
  }

  const input = presetInput(state, me, ctx);
  const result =
    preset === 'upcoming' ? upcomingTasks(input, view) : presetTasks(input, preset, view);
  const { hiddenCount, nextUp, dates, graph } = result;
  const entries =
    'days' in result
      ? result.days.flatMap((day) => day.entries)
      : result.tasks.map((task) => ({ task, asDeadline: false }));
  const showList = spansLists(entries.map((entry) => entry.task));
  const today = todayIn(ctx.timeZone, ctx.now);
  const counts = subtaskCounts(state);
  const toRow = ({ task, asDeadline }: UpcomingEntry): TaskRow => ({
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
  });
  const days =
    'days' in result
      ? result.days.map((day) => ({ date: day.date, rows: day.entries.map(toRow) }))
      : null;
  const rows = days === null ? entries.map(toRow) : [];

  let empty: EmptyView | null = null;
  if (entries.length === 0) {
    empty =
      hiddenCount > 0
        ? { kind: 'filtered', hiddenCount }
        : { kind: 'nothing', messageKey: emptyMessageKey(preset) };
  }
  // A tag's tasks can be in any list, so a new one starts in the default list.
  const addTo = tagId === null ? listId : me.defaultListId;
  const canAdd = addTo !== null && listControls(state, me.userId, addTo).addTasks;
  return {
    titleKey,
    title,
    rows,
    days,
    empty,
    addToListId: canAdd ? addTo : null,
    sharedBy: ownerIfNotMe(state, me, listId),
    content,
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
