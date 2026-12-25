import type { DateValue, Id } from '@tdl/domain';
import { HLC_PATTERN, type DeviceState, type HistoryEntry } from '@tdl/sync';
import { subtaskHistoryLabels, wallOf, type HistoryLabel } from './subtasks-display.ts';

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

export interface HistoryRow {
  entry: HistoryEntry;
  at: Date;
  mine: boolean;
  /** Its words when worked out here (subtask changes); null for TaskHistory to describe. */
  label: HistoryLabel | null;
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

const OUTCOME_COMPANIONS = new Set(['completedAt', 'schedule', 'occurrence']);
const RULE_COMPANIONS = new Set(['schedule', 'occurrence']);

const taskField = (entry: HistoryEntry): string | null =>
  entry.recordType === 'task' && 'field' in entry.change ? entry.change.field : null;

/**
 * The entries that only come with a recurring task's outcome or a new rule, and have its line:
 * completing sets completedAt (forever) or moves schedule and occurrence, and setting a rule sets
 * the first schedule. One action, one history line. Entries are in HLC order.
 */
function foldedIntoOutcome(entries: readonly HistoryEntry[]): Set<Id> {
  const folded = new Set<Id>();
  // The operations of one change are ticked together, so they share the wall-clock millisecond.
  const sameWall = (a: HistoryEntry, b: HistoryEntry): boolean =>
    a.authorId === b.authorId && wallOf(a.hlc) === wallOf(b.hlc);
  const near = (a: HistoryEntry, b: HistoryEntry): boolean =>
    a.recordId === b.recordId && sameWall(a, b);
  entries.forEach((entry, i) => {
    const field = taskField(entry);
    if (field === 'outcome') {
      for (let j = i - 1; j >= 0; j--) {
        const before = entries[j] as HistoryEntry;
        const name = taskField(before);
        if (name === null || !OUTCOME_COMPANIONS.has(name) || !near(before, entry)) break;
        folded.add(before.opId);
      }
      // Completing or skipping also unchecks the subtasks, after the outcome.
      for (let j = i + 1; j < entries.length; j++) {
        const after = entries[j] as HistoryEntry;
        const unchecked =
          after.recordType === 'subtask' &&
          'field' in after.change &&
          after.change.field === 'checked' &&
          after.change.value === false;
        if (!unchecked || !sameWall(after, entry)) break;
        folded.add(after.opId);
      }
    } else if (field === 'recurrence' && 'value' in entry.change && entry.change.value !== null) {
      for (let j = i + 1; j < entries.length; j++) {
        const after = entries[j] as HistoryEntry;
        const name = taskField(after);
        if (name === null || !RULE_COMPANIONS.has(name) || !near(after, entry)) break;
        folded.add(after.opId);
      }
    }
  });
  return folded;
}

/**
 * History entries, newest first, with their time and whether the user made them. A subtask change
 * is one row, labelled as a subtask change (see subtaskHistoryLabels).
 */
export function historyRows(entries: readonly HistoryEntry[], userId: Id): HistoryRow[] {
  const labels = subtaskHistoryLabels(entries);
  const folded = foldedIntoOutcome(entries);
  const rows: HistoryRow[] = [];
  for (const entry of [...entries].reverse()) {
    const label = labels.get(entry.opId) ?? null;
    if (label === 'skip' || folded.has(entry.opId)) continue;
    // A recurring task's occurrence moves with its schedule, which already has a line.
    if (
      entry.recordType === 'task' &&
      'field' in entry.change &&
      entry.change.field === 'occurrence'
    )
      continue;
    rows.push({ entry, at: hlcTime(entry.hlc), mine: entry.authorId === userId, label });
  }
  return rows;
}
