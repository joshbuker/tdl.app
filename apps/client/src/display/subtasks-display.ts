import { orderSubtasks, subtaskProgress, type Id } from '@tdl/domain';
import type { DeviceState, HistoryEntry } from '@tdl/sync';

// What task detail's checklist and the task rows show of subtasks, worked out from the replica's
// state. Order and progress are domain rules (@tdl/domain); this module only picks.

export interface SubtaskRow {
  id: Id;
  title: string;
  checked: boolean;
  /** Move up applies: the user may edit, and it isn't first. */
  canMoveUp: boolean;
  /** Move down applies: the user may edit, and it isn't last. */
  canMoveDown: boolean;
}

export interface SubtasksView {
  /** How many are checked, for "Subtasks · 1 of 3 done"; null when there are none. */
  heading: { done: number; total: number } | null;
  rows: SubtaskRow[];
  /** The user may change the checklist: add, check, rename, move and delete. */
  editable: boolean;
}

/**
 * The task's checklist, in order. `editable`: the user may edit the task. A trashed task's
 * subtasks are in the Trash with it, and shown from there (read-only, as the task is).
 */
export function subtasksView(device: DeviceState, taskId: Id, editable: boolean): SubtasksView {
  const all = [...device.subtasks.values(), ...device.trash.subtasks.values()];
  const ordered = orderSubtasks(all.filter((s) => s.taskId === taskId));
  const rows = ordered.map(({ id, title, checked }, index) => ({
    id,
    title,
    checked,
    canMoveUp: editable && index > 0,
    canMoveDown: editable && index < ordered.length - 1,
  }));
  return { heading: subtaskProgress(ordered), rows, editable };
}

/** Each task's subtask progress, for the "1/3" on its row; tasks without subtasks aren't there. */
export function subtaskCounts(device: DeviceState): Map<Id, { done: number; total: number }> {
  const counts = new Map<Id, { done: number; total: number }>();
  for (const { taskId, checked } of device.subtasks.values()) {
    const count = counts.get(taskId) ?? { done: 0, total: 0 };
    count.total += 1;
    if (checked) count.done += 1;
    counts.set(taskId, count);
  }
  return counts;
}

/** A history entry's words, as an i18n key and what it names. */
export interface HistoryLabel {
  key: string;
  params: Record<string, string>;
}

/** The keys subtask history entries use (checked by keys.test.ts). */
export const SUBTASK_HISTORY_KEYS = [
  'history.subtaskAdded',
  'history.subtaskChecked',
  'history.subtaskUnchecked',
  'history.subtaskRenamed',
  'history.subtaskMoved',
  'history.subtaskRemoved',
] as const;

/** The wall-clock part of an HLC, which the operations of one change share. */
export const wallOf = (hlc: string): string => hlc.slice(0, 15);

/**
 * How task history shows its subtasks' operations (entries in HLC order, as `Replica.history`
 * gives them): each change as one entry naming the subtask, as it was called then. 'skip' marks
 * the operations that are part of another entry: a new subtask's title and position, and the
 * neighbours' new keys in a move. Task and link entries aren't in the map.
 */
export function subtaskHistoryLabels(
  entries: readonly HistoryEntry[],
): Map<Id, HistoryLabel | 'skip'> {
  const labels = new Map<Id, HistoryLabel | 'skip'>();
  const titles = new Map<Id, string>();
  /** Subtasks just created, whose first title and position belong to "Added". */
  const creating = new Map<Id, { opId: Id; title: boolean; position: boolean }>();
  let lastMove: HistoryEntry | null = null;
  const label = (
    key: (typeof SUBTASK_HISTORY_KEYS)[number] | 'history.other',
    id: Id,
  ): HistoryLabel => ({
    key,
    params: { title: titles.get(id) ?? '' },
  });

  for (const entry of entries) {
    if (entry.recordType !== 'subtask') {
      lastMove = null;
      continue;
    }
    const { opId, recordId: id, change } = entry;
    const previousMove = lastMove;
    lastMove = null;
    if ('kind' in change) {
      if (change.kind === 'createSubtask') {
        creating.set(id, { opId, title: false, position: false });
        labels.set(opId, label('history.subtaskAdded', id));
      } else {
        creating.delete(id);
        labels.set(opId, label('history.subtaskRemoved', id));
      }
      continue;
    }
    const created = creating.get(id);
    if (change.field === 'title' && typeof change.value === 'string') {
      titles.set(id, change.value);
      if (created !== undefined && !created.title) {
        created.title = true;
        labels.set(opId, 'skip');
        labels.set(created.opId, label('history.subtaskAdded', id));
      } else {
        labels.set(opId, label('history.subtaskRenamed', id));
      }
    } else if (change.field === 'position') {
      if (created !== undefined && !created.position) {
        created.position = true;
        labels.set(opId, 'skip');
        continue;
      }
      // A move writes the neighbours' keys first, then the moved subtask's, together.
      if (
        previousMove !== null &&
        previousMove.authorId === entry.authorId &&
        wallOf(previousMove.hlc) === wallOf(entry.hlc)
      ) {
        labels.set(previousMove.opId, 'skip');
      }
      labels.set(opId, label('history.subtaskMoved', id));
      lastMove = entry;
    } else if (change.field === 'checked') {
      labels.set(
        opId,
        label(change.value === true ? 'history.subtaskChecked' : 'history.subtaskUnchecked', id),
      );
    } else {
      labels.set(opId, label('history.other', id));
    }
    if (created?.title === true && created.position) creating.delete(id);
  }
  return labels;
}
