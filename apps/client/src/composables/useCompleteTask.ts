import type { Id } from '@tdl/domain';
import { ref, type Ref } from 'vue';
import { failureKey } from '../forms/account-forms.ts';
import {
  blockedWarning,
  completeTask,
  type BlockedWarning,
  type CompleteChoice,
} from '../forms/complete-task.ts';
import { notices } from '../shell/notices.ts';
import { playCompletionSound } from '../shell/sounds.ts';
import { useApp, useDevice } from './useApp.ts';

const now = (): string => new Date().toISOString();

/**
 * A task's checkbox (Complete a task spec), from a row or task detail: completing a task with
 * open hard prerequisites opens the warning (CompleteBlockedDialog) first; anything else is done at
 * once. Each change is held with an Undo notice. Marking a task incomplete never warns. A failure
 * goes to `error`, the caller's error line, or to `warningError` while the warning is open.
 */
export function useCompleteTask(error: Ref<string | null>) {
  const { state, controller } = useApp();
  const device = useDevice();

  const warning = ref<BlockedWarning | null>(null);
  const warningOpen = ref(false);
  const warningError = ref<string | null>(null);
  /** A choice is being made, so the warning's buttons do nothing more. */
  const choosing = ref(false);

  async function complete(taskId: Id, choice: CompleteChoice): Promise<string | null> {
    const current = state.value;
    if (current.kind !== 'ready') return null;
    const result = await completeTask(current.undo, current.replica, taskId, choice, now);
    if (result.ok) playCompletionSound(true, controller.settings());
    return failureKey(result);
  }

  async function uncomplete(taskId: Id): Promise<string | null> {
    const current = state.value;
    if (current.kind !== 'ready') return null;
    const title = current.replica.state().tasks.get(taskId)?.title ?? '';
    const result = await current.undo.edit(notices.uncompleted(title), (options) =>
      current.replica.setTaskField(taskId, 'completedAt', null, options),
    );
    if (result.ok) playCompletionSound(false, controller.settings());
    return failureKey(result);
  }

  /** The checkbox changed: completes the task (warning first, if it's blocked), or reopens it. */
  async function setCompleted(taskId: Id, done: boolean): Promise<void> {
    const current = state.value;
    if (current.kind !== 'ready' || device.value === null) return;
    if (!done) {
      error.value = await uncomplete(taskId);
      return;
    }
    const blocked = blockedWarning(device.value, current.me.userId, taskId);
    if (blocked === null) {
      error.value = await complete(taskId, { kind: 'alone' });
      return;
    }
    warning.value = blocked;
    warningError.value = null;
    warningOpen.value = true;
  }

  /** A choice in the warning: done as one action, then the warning closes. */
  async function choose(choice: CompleteChoice): Promise<void> {
    const taskId = warning.value?.taskId;
    if (taskId === undefined || choosing.value) return;
    choosing.value = true;
    try {
      warningError.value = await complete(taskId, choice);
    } finally {
      choosing.value = false;
    }
    if (warningError.value === null) {
      warningOpen.value = false;
      error.value = null;
    }
  }

  return { setCompleted, warning, warningOpen, warningError, choosing, choose };
}
