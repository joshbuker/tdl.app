import { can, isRecurring, type Id } from '@tdl/domain';
import { accessData, type DeviceState } from '@tdl/sync';

/** What the menu of a task's row can do. */
export type RowAction = 'open' | 'skip' | 'completeForever' | 'delete';

/**
 * What the menu of a task's row offers the user, in its order, by task detail's rules: an editor
 * skips and completes forever a task that repeats and isn't done, and whoever may delete it does.
 */
export function rowActions(state: DeviceState, userId: Id, taskId: Id): RowAction[] {
  const task = state.tasks.get(taskId);
  if (task === undefined) return ['open'];
  const access = accessData(state);
  const actions: RowAction[] = ['open'];
  if (isRecurring(task) && task.completedAt === null && can(access, userId, 'edit', taskId)) {
    actions.push('skip', 'completeForever');
  }
  if (can(access, userId, 'deleteTask', taskId)) actions.push('delete');
  return actions;
}
