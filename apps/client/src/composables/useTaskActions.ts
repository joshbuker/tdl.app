import type { Id } from '@tdl/domain';
import type { RowAction } from '../display/row-actions.ts';
import { failureKey } from '../forms/account-forms.ts';
import { deleteTask } from '../forms/delete-task.ts';
import { useApp } from './useApp.ts';
import type { useCompleteTask } from './useCompleteTask.ts';
import { useNotices } from './useNotices.ts';

/**
 * What the menus of a task's row and of task detail do, each held with an Undo notice. Skip and
 * Complete forever are the caller's `useCompleteTask`, which says why one failed where the caller
 * has it say so; a refused Delete shows as an error notice.
 */
export function useTaskActions(
  complete: Pick<ReturnType<typeof useCompleteTask>, 'skip' | 'completeForever'>,
): { run(action: Exclude<RowAction, 'open'>, taskId: Id): Promise<void> } {
  const { state } = useApp();
  const showNotice = useNotices();

  async function moveToTrash(taskId: Id): Promise<void> {
    const current = state.value;
    if (current.kind !== 'ready') return;
    const key = failureKey(await deleteTask(current.undo, current.replica, taskId));
    if (key !== null) showNotice.error({ key });
  }

  return {
    async run(action, taskId) {
      switch (action) {
        case 'skip':
          return complete.skip(taskId);
        case 'completeForever':
          return complete.completeForever(taskId);
        case 'delete':
          return moveToTrash(taskId);
      }
    },
  };
}
