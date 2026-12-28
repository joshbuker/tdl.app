import { contrastText, listColor, orderLists, type DateValue, type Id } from '@tdl/domain';
import { HLC_PATTERN, tagIdsOf, type DeviceState } from '@tdl/sync';
import { tagIcon } from '../shell/list-icons.ts';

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
  /** When it is planned for; `missed` when that day has passed and it isn't done (shown as its date, never as overdue). */
  schedule: { value: DateValue; duration: Temporal.Duration | null; missed: boolean } | null;
  /** Its effective deadline: its own, or the earlier one a task it blocks implies. */
  deadline: { value: DateValue; implied: boolean; overdue: boolean; asDeadline: boolean } | null;
  highPriority: boolean;
  /** How many of its subtasks are checked, shown as "1/3"; null when it has none. */
  subtasks: { done: number; total: number } | null;
  /** It repeats (has a rule and a schedule): the row shows ↻ after its date. */
  repeats: boolean;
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

/** A tag's chip on a task: as a list's. */
export interface TagChip {
  id: Id;
  title: string;
  icon: string;
  color: string;
  textColor: string;
}

/** A task's tags that the user can see, each once, in the user's order (`order`), the rest by title. */
export function tagChips(state: DeviceState, taskId: Id, order: readonly Id[]): TagChip[] {
  const chips = [...tagIdsOf(state, taskId)].flatMap((id): TagChip[] => {
    const tag = state.tags.get(id);
    if (tag === undefined) return [];
    const color = listColor(tag);
    return [
      { id, title: tag.title, icon: tagIcon(tag.icon), color, textColor: contrastText(color) },
    ];
  });
  return orderLists(chips, order);
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The user's lists, by title. */
export function listRows(state: DeviceState): ListRow[] {
  return [...state.lists.values()]
    .map(({ id, title }) => ({ id, title }))
    .sort((a, b) => a.title.localeCompare(b.title) || byText(a.id, b.id));
}

/** When an operation was made, from its HLC. */
export function hlcTime(hlc: string): Date {
  const match = HLC_PATTERN.exec(hlc);
  if (match === null) throw new Error('invalid-hlc');
  return new Date(Number(match[1]));
}
