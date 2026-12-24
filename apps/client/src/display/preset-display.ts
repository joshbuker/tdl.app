import type { Me } from '@tdl/app-core';
import {
  contrastText,
  listColor,
  listIdOfPreset,
  presetTasks,
  spansLists,
  type DateContext,
  type Id,
  type List,
  type PresetId,
  type PresetView,
} from '@tdl/domain';
import { accessData, type DeviceState } from '@tdl/sync';
import { listControls } from './sharing-display.ts';
import { pageContent } from './sync-display.ts';
import { listIcon } from '../shell/list-icons.ts';
import type { ListChip, TaskRow } from './task-display.ts';

// What a preset's List page shows (Inbox, Shared with me, All tasks, or a list), worked out from
// the replica's state. Which tasks a preset matches is domain code (presetTasks); this module only
// picks what to show.

/** The presets with a real List page: Today and Upcoming are placeholders until plan 2. */
export type ListedPreset = Exclude<PresetId, 'today' | 'upcoming'>;

export type EmptyView =
  { kind: 'nothing'; messageKey: string } | { kind: 'filtered'; hiddenCount: number };

export interface PresetPageView {
  /** A built-in preset's i18n key, or null for a list. */
  titleKey: string | null;
  /** A list's title, or null for a built-in preset (and for a list not on the device). */
  title: string | null;
  rows: TaskRow[];
  /** Why there are no rows, or null when there are some. */
  empty: EmptyView | null;
  /** The list the page adds to (its empty state offers + Add task): the list, or the default list for Inbox; null elsewhere, or if the user can't add tasks there. */
  addToListId: Id | null;
  /** The list's owner, when it isn't the user. */
  sharedBy: Id | null;
  /** As the slice's `pageContent`: a list not synced yet is loading, not "not found". */
  content: 'found' | 'loading' | 'not-found';
}

export interface PresetHeaderView {
  /** The list the header's Share button shares, or null for no Share button. */
  shareListId: Id | null;
  /** The list's owner, when it isn't the user. */
  sharedBy: Id | null;
}

/** The one list a preset shows: the default list for Inbox, the list for a list's preset. */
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

/** The "nothing there" message of each kind of preset (i18n keys, checked by keys.test.ts). */
export const EMPTY_MESSAGE_KEYS = {
  inbox: 'empty.inbox',
  shared: 'empty.shared',
  all: 'empty.all',
  list: 'empty.list',
} as const;

function emptyMessageKey(preset: ListedPreset): string {
  return preset === 'inbox' || preset === 'shared' || preset === 'all'
    ? EMPTY_MESSAGE_KEYS[preset]
    : EMPTY_MESSAGE_KEYS.list;
}

export function presetPageView(
  state: DeviceState,
  me: Me,
  preset: ListedPreset,
  view: PresetView,
  ctx: DateContext,
): PresetPageView {
  const listId = presetListId(me, preset);
  const list = listId === null ? undefined : state.lists.get(listId);
  // Built-in presets other than Inbox are there once the first sync has brought the user's data.
  const found = listId === null ? state.lists.has(me.defaultListId) : list !== undefined;
  const content = pageContent(found, state, me.defaultListId);
  const titleKey = listIdOfPreset(preset) === null ? `presets.${preset}` : null;
  const title = titleKey === null ? (list?.title ?? null) : null;
  if (content !== 'found') {
    return { titleKey, title, rows: [], empty: null, addToListId: null, sharedBy: null, content };
  }

  const access = accessData(state);
  const input = {
    access,
    tasks: state.tasks.values(),
    links: state.links.values(),
    userId: me.userId,
    defaultListId: me.defaultListId,
    timeZone: ctx.timeZone,
    now: ctx.now,
  };
  const { tasks, hiddenCount, nextUp } = presetTasks(input, preset, view);
  const showList = spansLists(tasks);
  const rows = tasks.map((task): TaskRow => ({
    id: task.id,
    title: task.title,
    completed: task.completedAt !== null,
    completedAt: task.completedAt,
    nextUp: nextUp.has(task.id),
    // A task shared on its own may be in a list that isn't on the device: no name to show.
    list: showList ? listName(state, task.listId) : null,
  }));

  let empty: EmptyView | null = null;
  if (rows.length === 0) {
    empty =
      hiddenCount > 0
        ? { kind: 'filtered', hiddenCount }
        : { kind: 'nothing', messageKey: emptyMessageKey(preset) };
  }
  const canAdd = listId !== null && listControls(state, me.userId, listId).addTasks;
  return {
    titleKey,
    title,
    rows,
    empty,
    addToListId: canAdd ? listId : null,
    sharedBy: ownerIfNotMe(state, me, listId),
    content,
  };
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
