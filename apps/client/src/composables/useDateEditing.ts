import type { ComputedRef, Ref } from 'vue';
import type { TaskDetailView } from '../display/task-detail-display.ts';
import { setDateFields } from '../forms/date-edit.ts';
import { failureKey } from '../forms/account-forms.ts';
import {
  pickerChange,
  pickerValuesOf,
  type PickerKind,
  type PickerValue,
} from '../forms/date-picker.ts';
import { useApp } from './useApp.ts';
import { useClock } from './useClock.ts';

/**
 * Changing a task's schedule, deadline or prioritize date from its pickers: each change sets only
 * the fields that differ, as one edit held with an Undo notice (the Undo spec).
 */
export function useDateEditing(
  view: ComputedRef<TaskDetailView | null>,
  error: Ref<string | null>,
): { changeDate: (kind: PickerKind, after: PickerValue) => Promise<boolean> } {
  const { state } = useApp();
  const { timeZone } = useClock();

  async function changeDate(kind: PickerKind, after: PickerValue): Promise<boolean> {
    const current = state.value.kind === 'ready' ? state.value : null;
    const task = view.value;
    if (current === null || task === null) return false;
    const zone = timeZone.value;
    const change = pickerChange(kind, pickerValuesOf(task.dates, zone)[kind], after, zone);
    // A time without a date: the picker says so itself.
    if (!change.ok) return false;
    if (Object.keys(change.fields).length === 0) return true;
    error.value = failureKey(
      await setDateFields(current.undo, current.replica, task, kind, change.fields),
    );
    return error.value === null;
  }

  return { changeDate };
}
