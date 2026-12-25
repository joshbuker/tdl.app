import type { Me } from '@tdl/app-core';
import {
  canRestore,
  daysLeft,
  trashGroups,
  type Id,
  type Person,
  type TrashMark,
} from '@tdl/domain';
import { accessData, type DeviceState } from '@tdl/sync';
import { peopleLabel } from './sharing-display.ts';

// The Trash page (docs/features/tasks/delete-task.md, docs/features/organization/lists.md): what's
// trashed, grouped by when, newest first. A trashed list is one item, with its tasks under it:
// they restore with it, and go with it when it's deleted for good.

/** How the Trash names who deleted an item: "you", their name, or "someone" until it's known. */
export const TRASH_PEOPLE_KEYS = { you: 'trash.you', someone: 'trash.someone' } as const;

/** Why a dimmed row can't be restored: a list (or a task in one) by its owner only. */
export const TRASH_CANT_RESTORE_KEYS = {
  list: 'trash.cantRestoreList',
  task: 'trash.cantRestoreTask',
} as const;

export interface TrashRow {
  kind: 'task' | 'list';
  id: Id;
  title: string;
  /** A task's list, when the list is on the device. */
  listTitle?: string;
  /** A list's number of tasks in the Trash. */
  taskCount?: number;
  trashedBy: { key: string } | { text: string };
  daysLeft: number;
  restorable: boolean;
  /** Can be selected to restore or delete for good with others. Never a task under its list. */
  selectable: boolean;
  /** Why it can't be restored (said to screen readers on the dimmed row), or null. */
  whyNotKey: string | null;
  /** A list's tasks: restorable as the list, never selectable. */
  children?: TrashRow[];
}

export type TrashGroupKey = 'today' | 'thisWeek' | 'earlier';

export interface TrashItemRef {
  type: 'task' | 'list';
  id: Id;
}

export interface TrashPageView {
  groups: { key: TrashGroupKey; rows: TrashRow[] }[];
  empty: boolean;
  /** The items Empty Trash deletes: those the user deleted, and still may delete for good. */
  ownItems: TrashItemRef[];
  ownCount: number;
}

const GROUP_KEYS: readonly TrashGroupKey[] = ['today', 'thisWeek', 'earlier'];

export function trashPageView(
  device: DeviceState,
  me: Me,
  people: (id: Id) => Person | null,
  clock: { now: Temporal.Instant; timeZone: string; weekStart: number },
): TrashPageView {
  const { trash } = device;
  const access = accessData(device);
  const who = (mark: TrashMark): TrashRow['trashedBy'] =>
    peopleLabel(people(mark.by), mark.by === me.userId, 'short', TRASH_PEOPLE_KEYS);

  const childrenOf = new Map<Id, { id: Id; title: string }[]>();
  const items: { trashed: TrashMark; row: TrashRow }[] = [];
  for (const task of trash.tasks.values()) {
    if (trash.lists.has(task.listId)) {
      const children = childrenOf.get(task.listId) ?? [];
      children.push(task);
      childrenOf.set(task.listId, children);
      continue;
    }
    // In a trashed list that isn't on the device (the task is granted on its own): the list's
    // mark says who and when, and only the list's owner can restore it, so it's dimmed.
    const listMark = trash.listMarks.get(task.listId);
    const trashed = listMark ?? task.trashed;
    if (trashed === null) continue;
    const restorable =
      listMark === undefined &&
      canRestore(access, me.userId, { type: 'task', id: task.id, listTrashed: false });
    const row: TrashRow = {
      kind: 'task',
      id: task.id,
      title: task.title,
      trashedBy: who(trashed),
      daysLeft: daysLeft(trashed.at, clock.now),
      restorable,
      selectable: restorable,
      whyNotKey: restorable ? null : TRASH_CANT_RESTORE_KEYS.task,
    };
    const listTitle = device.lists.get(task.listId)?.title;
    if (listTitle !== undefined) row.listTitle = listTitle;
    items.push({ trashed, row });
  }

  for (const list of trash.lists.values()) {
    const restorable = canRestore(access, me.userId, { type: 'list', id: list.id });
    const base = {
      trashedBy: who(list.trashed),
      daysLeft: daysLeft(list.trashed.at, clock.now),
      restorable,
      whyNotKey: restorable ? null : TRASH_CANT_RESTORE_KEYS.list,
    };
    const tasks = [...(childrenOf.get(list.id) ?? [])].sort(
      (a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id),
    );
    items.push({
      trashed: list.trashed,
      row: {
        kind: 'list',
        id: list.id,
        title: list.title,
        taskCount: tasks.length,
        ...base,
        selectable: restorable,
        children: tasks.map((t) => ({
          kind: 'task',
          id: t.id,
          title: t.title,
          ...base,
          selectable: false,
        })),
      },
    });
  }

  const grouped = trashGroups(items, clock.now, clock.timeZone, clock.weekStart);
  const groups = GROUP_KEYS.filter((key) => grouped[key].length > 0).map((key) => ({
    key,
    rows: grouped[key].map((item) => item.row),
  }));
  const ownItems = groups
    .flatMap((g) => g.rows)
    .filter((row) => row.restorable && isMine(device, me.userId, row))
    .map((row) => ({ type: row.kind, id: row.id }));
  return { groups, empty: groups.length === 0, ownItems, ownCount: ownItems.length };
}

function isMine(device: DeviceState, userId: Id, row: TrashRow): boolean {
  const mark =
    row.kind === 'list'
      ? device.trash.lists.get(row.id)?.trashed
      : device.trash.tasks.get(row.id)?.trashed;
  return mark?.by === userId;
}

/** A row's key, for selection: its kind and ID. */
export function rowKey(row: Pick<TrashRow, 'kind' | 'id'>): string {
  return `${row.kind}:${row.id}`;
}

/**
 * The selected items still selectable on the page, in its order: an item restored or deleted
 * elsewhere, or no longer the user's to restore, drops out of the selection.
 */
export function selectedItems(view: TrashPageView, keys: ReadonlySet<string>): TrashItemRef[] {
  return view.groups
    .flatMap((g) => g.rows)
    .filter((row) => row.selectable && keys.has(rowKey(row)))
    .map((row) => ({ type: row.kind, id: row.id }));
}
