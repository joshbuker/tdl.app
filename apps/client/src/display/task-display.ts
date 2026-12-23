import type { Id } from '@tdl/domain';
import { HLC_PATTERN, type DeviceState, type HistoryEntry } from '@tdl/sync';

// What the list pages and task detail show, worked out from the replica's state. The rules come
// from @tdl/domain; this module only picks and orders.

export interface ListRow {
  id: Id;
  title: string;
}

export interface TaskRow {
  id: Id;
  title: string;
  completed: boolean;
  /** When it was completed (ISO 8601), shown under its title; null while incomplete. */
  completedAt: string | null;
  nextUp: boolean;
  /** The task's list, shown as a chip when a page's tasks span several lists; otherwise null. */
  list: ListChip | null;
}

/** A list's chip on a task row: its icon's SVG, on its colour, in the text colour that contrasts. */
export interface ListChip {
  id: Id;
  title: string;
  icon: string;
  color: string;
  textColor: string;
}

export interface TaskOption {
  value: Id;
  label: string;
}

export interface HistoryRow {
  entry: HistoryEntry;
  at: Date;
  mine: boolean;
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The user's lists, by title. */
export function listRows(state: DeviceState): ListRow[] {
  return [...state.lists.values()]
    .map(({ id, title }) => ({ id, title }))
    .sort((a, b) => a.title.localeCompare(b.title) || byText(a.id, b.id));
}

/**
 * The tasks a user can pick as a prerequisite of `taskId`, by title, whose title contains
 * `search` (ignoring case). Whether a link is allowed is checked when it is added.
 */
export function taskOptions(state: DeviceState, taskId: Id, search = ''): TaskOption[] {
  const needle = search.trim().toLocaleLowerCase();
  return [...state.tasks.values()]
    .filter((task) => task.id !== taskId && task.title.toLocaleLowerCase().includes(needle))
    .map((task) => ({ value: task.id, label: task.title }))
    .sort((a, b) => a.label.localeCompare(b.label) || byText(a.value, b.value));
}

/** When an operation was made, from its HLC. */
export function hlcTime(hlc: string): Date {
  const match = HLC_PATTERN.exec(hlc);
  if (match === null) throw new Error('invalid-hlc');
  return new Date(Number(match[1]));
}

/** History entries, newest first, with their time and whether the user made them. */
export function historyRows(entries: readonly HistoryEntry[], userId: Id): HistoryRow[] {
  return [...entries]
    .reverse()
    .map((entry) => ({ entry, at: hlcTime(entry.hlc), mine: entry.authorId === userId }));
}
