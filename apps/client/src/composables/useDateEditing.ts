import type { DateField } from '@tdl/domain';
import type { Validated } from '@tdl/domain';
import type { ComputedRef, Ref } from 'vue';
import type { TaskDetailView } from '../display/task-detail-display.ts';
import { failureKey } from '../forms/account-forms.ts';
import {
  pickerChange,
  pickerValuesOf,
  type PickerKind,
  type PickerValue,
} from '../forms/date-picker.ts';
import { notices } from '../shell/notices.ts';
import { useApp } from './useApp.ts';
import { useClock } from './useClock.ts';

/**
 * Changing a task's schedule, deadline or prioritize date from its pickers: each change sets only
 * the fields that differ, as one edit held with an Undo notice (the Undo spec).
 */
export function useDateEditing(
  view: ComputedRef<TaskDetailView | null>,
  error: Ref<string | null>,
): { changeDate: (kind: PickerKind, after: PickerValue) => Promise<void> } {
  const { state } = useApp();
  const { timeZone } = useClock();

  async function changeDate(kind: PickerKind, after: PickerValue): Promise<void> {
    const current = state.value.kind === 'ready' ? state.value : null;
    const task = view.value;
    if (current === null || task === null) return;
    const zone = timeZone.value;
    const change = pickerChange(kind, pickerValuesOf(task.dates, zone)[kind], after, zone);
    // A time without a date: the picker says so itself.
    if (!change.ok) return;
    const fields = Object.entries(change.fields) as [DateField, string | null][];
    if (fields.length === 0) return;
    error.value = failureKey(
      await current.undo.edit(
        notices.dateChanged(kind, task.title),
        async (options): Promise<Validated<void>> => {
          for (const [field, value] of fields) {
            const set = await current.replica.setTaskField(task.id, field, value, options);
            if (!set.ok) return set;
          }
          return { ok: true, value: undefined };
        },
      ),
    );
  }

  return { changeDate };
}
