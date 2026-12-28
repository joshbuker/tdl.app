import type { Id, LinkKind } from '@tdl/domain';
import { ref, type ComputedRef, type Ref } from 'vue';
import type { LinkSide } from '../display/create-display.ts';
import type { LinkedTask } from '../display/task-detail-display.ts';
import { failureKey } from '../forms/account-forms.ts';
import { removeLinksOf, stopRepeating as stopRepeatingTask } from '../forms/recurring-links.ts';
import { notices } from '../shell/notices.ts';
import type { ReadyState } from './useApp.ts';
import { useClock } from './useClock.ts';
import { useCreateDialog } from './useCreateDialog.ts';

/**
 * Changing the open task's links in task detail, each held with an Undo notice: adding one
 * through the create dialog, linked to the task (a new task or an existing one), unlinking,
 * switching one between hard and soft, and editing a link's reason in a small dialog. It owns that
 * dialog's open, error and saving state; the others report to `error`, task detail's own error
 * line, when they fail.
 */
export function useLinkEditing(
  ready: ComputedRef<ReadyState | null>,
  taskId: Ref<Id | null>,
  error: Ref<string | null>,
) {
  const createDialog = useCreateDialog();
  const { now, timeZone } = useClock();

  /** "+ Add prerequisite" or "+ Add postrequisite": the create dialog, linked to the task. */
  function openAddLink(side: LinkSide): void {
    if (taskId.value !== null) createDialog.open({ kind: 'linked', taskId: taskId.value, side });
  }

  async function removeLink(linkId: Id): Promise<void> {
    const current = ready.value;
    if (current === null) return;
    error.value = failureKey(
      await current.undo.edit(notices.unlinked(), (options) =>
        current.replica.removeLink(linkId, options),
      ),
    );
  }

  /** Links whose kind is being stored: until it is, the state still shows the old one. */
  const settingKind = new Set<Id>();

  /**
   * Makes a link hard or soft. One that already is, or is being changed, is left alone: a second
   * click would otherwise be a second action, and Undo would revert only that one.
   */
  async function setLinkKind(linkId: Id, kind: LinkKind): Promise<void> {
    const current = ready.value;
    if (current === null || settingKind.has(linkId)) return;
    if (current.replica.state().links.get(linkId)?.kind === kind) return;
    settingKind.add(linkId);
    try {
      error.value = failureKey(
        await current.undo.edit(notices.linkKindChanged(kind), (options) =>
          current.replica.setLinkField(linkId, 'kind', kind, options),
        ),
      );
    } finally {
      settingKind.delete(linkId);
    }
  }

  /** The flag on a repeating task with links: "Remove links", one held action. */
  async function removeAllLinks(): Promise<void> {
    const current = ready.value;
    if (current === null || taskId.value === null) return;
    error.value = failureKey(
      await removeLinksOf(current.undo, current.replica, current.me.userId, taskId.value),
    );
  }

  /** The flag's "Stop repeating": clears the recurrence, held. */
  async function stopRepeating(title: string): Promise<void> {
    const current = ready.value;
    if (current === null || taskId.value === null) return;
    error.value = failureKey(
      await stopRepeatingTask(current.undo, current.replica, taskId.value, title, {
        now: now.value,
        timeZone: timeZone.value,
      }),
    );
  }

  // Edit reason: one held edit, saved from a small dialog.
  const editingReason = ref(false);
  const reasonLink = ref<LinkedTask | null>(null);
  /** The operation behind the reason the dialog opened with: it doesn't follow later changes. */
  let reasonBase: Id | null = null;
  const reasonError = ref<string | null>(null);
  /** A save is under way, so a second Save (a double click, or Enter then a click) does nothing. */
  const savingReason = ref(false);

  function openEditReason(link: LinkedTask): void {
    reasonLink.value = link;
    reasonBase = ready.value?.replica.writer({ type: 'link', id: link.linkId }, 'reason') ?? null;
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
    const basedOn = { reason: reasonBase };
    savingReason.value = true;
    try {
      reasonError.value = failureKey(
        await current.undo.edit(notices.reasonEdited(), (options) =>
          current.replica.setLinkField(link.linkId, 'reason', reason, { ...options, basedOn }),
        ),
      );
    } finally {
      savingReason.value = false;
    }
    if (reasonError.value === null) editingReason.value = false;
  }

  return {
    openAddLink,
    removeLink,
    setLinkKind,
    removeAllLinks,
    stopRepeating,
    editingReason,
    reasonLink,
    reasonError,
    savingReason,
    openEditReason,
    saveReason,
  };
}
