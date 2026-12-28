import type { Id } from '@tdl/domain';
import type { ComputedRef, Ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { hour12Of, renderText } from '../display/date-text.ts';
import { recurrenceText } from '../display/recurrence-text.ts';
import type { TaskDetailView } from '../display/task-detail-display.ts';
import { setDateFields, setRecurrenceHeld } from '../forms/date-edit.ts';
import { failureKey } from '../forms/account-forms.ts';
import {
  pickerChange,
  pickerValuesOf,
  type PickerKind,
  type PickerResult,
} from '../forms/date-picker.ts';
import type { PickerBasis, PickerField } from '../forms/edit-base.ts';
import { useApp, useSettings } from './useApp.ts';
import { useClock } from './useClock.ts';

/**
 * Changing a task's schedule, deadline or prioritize date from its pickers: each change sets only
 * the fields that differ, as one edit held with an Undo notice (the Undo spec). The schedule's
 * repeat is set or stopped the same way; a typed one-off on a recurring task replaces its repeat.
 * `dateWriter` gives the operation behind a field of the task now, for the pickers to say what a
 * change started from (`basedOn`).
 */
export function useDateEditing(
  view: ComputedRef<TaskDetailView | null>,
  error: Ref<string | null>,
): {
  changeDate: (kind: PickerKind, result: PickerResult, basedOn: PickerBasis) => Promise<boolean>;
  dateWriter: (field: PickerField) => Id | null;
} {
  const { state } = useApp();
  const settings = useSettings();
  const { timeZone, today } = useClock();
  const { t, locale } = useI18n();

  function dateWriter(field: PickerField): Id | null {
    if (state.value.kind !== 'ready' || view.value === null) return null;
    return state.value.replica.writer({ type: 'task', id: view.value.id }, field);
  }

  async function changeDate(
    kind: PickerKind,
    result: PickerResult,
    basedOn: PickerBasis,
  ): Promise<boolean> {
    const current = state.value.kind === 'ready' ? state.value : null;
    const task = view.value;
    if (current === null || task === null) return false;
    const zone = timeZone.value;
    const ctx = { now: Temporal.Now.instant(), timeZone: zone };
    if (result.kind === 'repeat') {
      const o = {
        locale: locale.value,
        timeZone: zone,
        hour12: hour12Of(settings.value.timeFormat),
        today: today.value,
      };
      error.value = failureKey(
        await setRecurrenceHeld(current.undo, current.replica, task, result.rule, ctx, {
          ruleText: (rule) => renderText(t, recurrenceText(rule, o, 'inline')),
          basedOn,
          ...(result.start === undefined ? {} : { start: result.start }),
        }),
      );
      return error.value === null;
    }
    const change = pickerChange(kind, pickerValuesOf(task.dates, zone)[kind], result.value, zone);
    // A time without a date: the picker says so itself.
    if (!change.ok) return false;
    const replaceRepeat = result.replacesRepeat && task.dates.recurring;
    if (Object.keys(change.fields).length === 0 && !replaceRepeat) return true;
    error.value = failureKey(
      await setDateFields(current.undo, current.replica, task, kind, change.fields, {
        basedOn,
        ...(replaceRepeat ? { replaceRepeat: ctx } : {}),
      }),
    );
    return error.value === null;
  }

  return { changeDate, dateWriter };
}
