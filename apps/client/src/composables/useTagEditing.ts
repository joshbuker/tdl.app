import { tagIdsOf } from '@tdl/sync';
import type { ComputedRef } from 'vue';
import { canEditTask, type TaskDetailView } from '../display/task-detail-display.ts';
import { failureKey } from '../forms/account-forms.ts';
import { saveTags, TagSelection, type TagEdit } from '../forms/tag-picker.ts';
import { errorNoticeOf, notices } from '../shell/notices.ts';
import { useDevice, type ReadyState } from './useApp.ts';
import { useNotices } from './useNotices.ts';

/**
 * Changing the tags of the task shown in task detail: what the picker opens with, or null when the
 * user can't change them. It's for that task alone, so ticks saved as the dialog moves to another
 * task still go to theirs. The dialog may have closed by then, so a refusal shows as a notice.
 */
export function useTagEditing(
  ready: ComputedRef<ReadyState | null>,
  view: ComputedRef<TaskDetailView | null>,
): { tagEdit: () => TagEdit | null } {
  const showNotice = useNotices();
  const device = useDevice();

  function tagEdit(): TagEdit | null {
    const current = ready.value;
    const task = view.value;
    if (current === null || task === null || !task.editable) return null;
    const { replica, undo, me } = current;
    return {
      selection: new TagSelection(tagIdsOf(replica.state(), task.id)),
      // Without a device (logging out), nothing says it can't be.
      editable: () => device.value === null || canEditTask(device.value, me, task.id),
      save: async (changes) => {
        if (!canEditTask(replica.state(), me, task.id)) {
          showNotice.error(notices.tagsNotSaved(task.title));
          return changes === null;
        }
        if (changes === null) return true;
        try {
          const key = failureKey(await saveTags(undo, replica, task.id, changes));
          if (key !== null) showNotice.error({ key });
          return key === null;
        } catch (error) {
          console.error(error);
          showNotice.error(errorNoticeOf(error));
          return false;
        }
      },
    };
  }

  return { tagEdit };
}
