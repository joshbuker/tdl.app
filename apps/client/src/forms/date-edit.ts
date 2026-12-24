import type { UndoController } from '@tdl/app-core';
import type { DateField, Id, Validated } from '@tdl/domain';
import type { EditOptions, Replica } from '@tdl/sync';
import { notices } from '../shell/notices.ts';
import type { DateChanges, PickerKind } from './date-picker.ts';

/**
 * Sets the fields a picker change touched (a schedule and its duration, say) as one held edit with
 * an Undo notice. If a field is refused, the ones already set are cancelled too: all or nothing.
 */
export async function setDateFields(
  undo: UndoController,
  replica: Replica,
  task: { id: Id; title: string },
  kind: PickerKind,
  changes: DateChanges,
): Promise<Validated<void>> {
  const fields = Object.entries(changes) as [DateField, string | null][];
  if (fields.length === 0) return { ok: true, value: undefined };
  let action: EditOptions = {};
  const result = await undo.edit(
    notices.dateChanged(kind, task.title),
    async (options): Promise<Validated<void>> => {
      action = options;
      for (const [field, value] of fields) {
        const set = await replica.setTaskField(task.id, field, value, options);
        if (!set.ok) return set;
      }
      return { ok: true, value: undefined };
    },
  );
  const held = undo.held();
  if (!result.ok && held?.kind === 'edit' && held.action === action.action) await undo.undo();
  return result;
}
