import { parseDateValue, todayIn, type Id } from '@tdl/domain';
import { ref, type Ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { hour12Of, renderText, scheduleText } from '../display/date-text.ts';
import { failureKey } from '../forms/account-forms.ts';
import {
  blockedWarning,
  completeForever,
  completeTask,
  skipOccurrence,
  type BlockedWarning,
  type CompleteChoice,
  type RecurringContext,
} from '../forms/complete-task.ts';
import { notices } from '../shell/notices.ts';
import { playCompletionSound } from '../shell/sounds.ts';
import { useApp, useDevice, useSettings } from './useApp.ts';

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
  const settings = useSettings();
  const { t, locale } = useI18n();

  const warning = ref<BlockedWarning | null>(null);
  const warningOpen = ref(false);
  const warningError = ref<string | null>(null);
  /** A choice is being made, so the warning's buttons do nothing more. */
  const choosing = ref(false);

  /** When it is in the account's zone, and how a next date reads: what a recurring task needs. */
  function recurringContext(): RecurringContext {
    const instant = Temporal.Now.instant();
    const timeZone = settings.value.timeZone;
    const o = {
      locale: locale.value,
      timeZone,
      hour12: hour12Of(settings.value.timeFormat),
      today: todayIn(timeZone, instant),
    };
    return {
      ctx: { now: instant, timeZone },
      dateText: (value) => {
        const date = parseDateValue(value);
        return date === null ? value : renderText(t, scheduleText(date, null, o));
      },
    };
  }

  async function complete(taskId: Id, choice: CompleteChoice): Promise<string | null> {
    const current = state.value;
    if (current.kind !== 'ready') return null;
    const result = await completeTask(
      current.undo,
      current.replica,
      taskId,
      choice,
      now,
      recurringContext(),
    );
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

  /** "Skip this occurrence" in task detail's menu: the next one, held with Undo. */
  async function skip(taskId: Id): Promise<void> {
    const current = state.value;
    if (current.kind !== 'ready') return;
    const { ctx, dateText } = recurringContext();
    error.value = failureKey(
      await skipOccurrence(current.undo, current.replica, taskId, ctx, dateText),
    );
  }

  /** "Complete forever" in task detail's menu: no next occurrence, held with Undo. */
  async function completeForeverTask(taskId: Id): Promise<void> {
    const current = state.value;
    if (current.kind !== 'ready') return;
    const result = await completeForever(
      current.undo,
      current.replica,
      taskId,
      recurringContext().ctx,
    );
    if (result.ok) playCompletionSound(true, controller.settings());
    error.value = failureKey(result);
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

  return {
    setCompleted,
    skip,
    completeForever: completeForeverTask,
    warning,
    warningOpen,
    warningError,
    choosing,
    choose,
  };
}
