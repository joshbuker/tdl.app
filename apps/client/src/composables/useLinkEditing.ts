import type { Id } from '@tdl/domain';
import type { DeviceState } from '@tdl/sync';
import { ref, type ComputedRef, type Ref } from 'vue';
import type { LinkedTask } from '../display/task-detail-display.ts';
import { taskOptions, type TaskOption } from '../display/task-display.ts';
import { errorKey, failureKey } from '../forms/account-forms.ts';
import { notices } from '../shell/notices.ts';
import type { ReadyState } from './useApp.ts';

export type LinkDirection = 'prerequisite' | 'postrequisite';

/**
 * Changing the open task's links in task detail, each held with an Undo notice: adding one from
 * a picker, unlinking, and editing a link's reason in a small dialog. It owns those dialogs' open,
 * error and saving state; an unlink that fails reports to `error`, task detail's own error line.
 */
export function useLinkEditing(
  ready: ComputedRef<ReadyState | null>,
  device: ComputedRef<DeviceState | null>,
  taskId: Ref<Id | null>,
  error: Ref<string | null>,
) {
  async function removeLink(linkId: Id): Promise<void> {
    const current = ready.value;
    if (current === null) return;
    error.value = failureKey(
      await current.undo.edit(notices.unlinked(), (options) =>
        current.replica.removeLink(linkId, options),
      ),
    );
  }

  // Edit reason: one held edit, saved from a small dialog.
  const editingReason = ref(false);
  const reasonLink = ref<LinkedTask | null>(null);
  const reasonError = ref<string | null>(null);
  /** A save is under way, so a second Save (a double click, or Enter then a click) does nothing. */
  const savingReason = ref(false);

  function openEditReason(link: LinkedTask): void {
    reasonLink.value = link;
    reasonError.value = null;
    editingReason.value = true;
  }

  async function saveReason(reason: string): Promise<void> {
    const current = ready.value;
    const link = reasonLink.value;
    if (current === null || link === null || savingReason.value) return;
    if (reason === link.reason) {
      editingReason.value = false;
      return;
    }
    savingReason.value = true;
    try {
      reasonError.value = failureKey(
        await current.undo.edit(notices.reasonEdited(), (options) =>
          current.replica.setLinkField(link.linkId, 'reason', reason, options),
        ),
      );
    } finally {
      savingReason.value = false;
    }
    if (reasonError.value === null) editingReason.value = false;
  }

  // Until the create dialog's linked mode (Task 11), "+ Add" picks an existing task.
  const addingLink = ref(false);
  const addingDirection = ref<LinkDirection>('prerequisite');
  const addLinkError = ref<string | null>(null);

  function openAddLink(direction: LinkDirection): void {
    addingDirection.value = direction;
    addLinkError.value = null;
    addingLink.value = true;
  }

  /** The tasks the picker offers for `search`. */
  function linkOptions(search: string): TaskOption[] {
    return device.value === null || taskId.value === null
      ? []
      : taskOptions(device.value, taskId.value, search);
  }

  async function addLink(otherId: Id): Promise<void> {
    const current = ready.value;
    const id = taskId.value;
    if (current === null || id === null) return;
    const [prerequisiteId, postrequisiteId] =
      addingDirection.value === 'prerequisite' ? [otherId, id] : [id, otherId];
    const result = await current.undo.edit(notices.linked(), (options) =>
      current.replica.addLink(prerequisiteId, postrequisiteId, 'hard', '', options),
    );
    if (!result.ok) {
      addLinkError.value = errorKey(result.rejection.code);
      return;
    }
    addingLink.value = false;
  }

  return {
    removeLink,
    editingReason,
    reasonLink,
    reasonError,
    savingReason,
    openEditReason,
    saveReason,
    addingLink,
    addingDirection,
    addLinkError,
    openAddLink,
    linkOptions,
    addLink,
  };
}
