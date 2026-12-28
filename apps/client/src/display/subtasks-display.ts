import { orderSubtasks, subtaskProgress, type Id } from '@tdl/domain';
import type { DeviceState } from '@tdl/sync';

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
