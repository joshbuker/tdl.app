import type { UndoController } from '@tdl/app-core';
import type { DateField, Id, OccurrenceContext, Recurrence, Validated } from '@tdl/domain';
import type { EditOptions, Replica } from '@tdl/sync';
import { notices } from '../shell/notices.ts';
import type { DateChanges, PickerKind } from './date-picker.ts';
import type { PickerBasis } from './edit-base.ts';

/**
 * Sets the fields a picker change touched (a schedule and its duration, say) as one held edit with
 * an Undo notice. If a field is refused, the ones already set are cancelled too: all or nothing.
 * `replaceRepeat` (a typed one-off on a recurring task) clears its rule first, in the same edit,
 * even when the date itself doesn't change; the notice says it stopped repeating. `basedOn`: the
 * operation behind each field the picker showed.
 */
export async function setDateFields(
  undo: UndoController,
  replica: Replica,
  task: { id: Id; title: string },
  kind: PickerKind,
  changes: DateChanges,
  how: { replaceRepeat?: OccurrenceContext; basedOn?: PickerBasis } = {},
): Promise<Validated<void>> {
  const fields = Object.entries(changes) as [DateField, string | null][];
  const replaceRepeat = how.replaceRepeat;
  if (fields.length === 0 && replaceRepeat === undefined) return { ok: true, value: undefined };
  let action: EditOptions = {};
  const result = await undo.edit(
    replaceRepeat === undefined
      ? notices.dateChanged(kind, task.title)
      : notices.repeatReplaced(task.title),
    async (held): Promise<Validated<void>> => {
      action = held;
      const options = { ...held, basedOn: how.basedOn ?? {} };
      if (replaceRepeat !== undefined) {
        const cleared = await replica.setRecurrence(task.id, null, replaceRepeat, options);
        if (!cleared.ok) return cleared;
      }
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

/**
 * Sets a task's repeat (null stops it) as one held edit. Setting one moves the schedule to its first
 * occurrence: `start` when the repeat was typed with one, else the rule's own. The notice names
 * how it repeats, in `ruleText`'s words, fixed before the edit is made. `basedOn`: as for
 * `setDateFields`.
 */
export function setRecurrenceHeld(
  undo: UndoController,
  replica: Replica,
  task: { id: Id; title: string },
  rule: Recurrence | null,
  ctx: OccurrenceContext,
  how: { ruleText: (rule: Recurrence) => string; start?: string; basedOn?: PickerBasis },
): Promise<Validated<void>> {
  const notice =
    rule === null
      ? notices.repeatStopped(task.title)
      : notices.repeatSet(task.title, how.ruleText(rule));
  return undo.edit(notice, (options) =>
    replica.setRecurrence(task.id, rule, ctx, {
      ...options,
      basedOn: how.basedOn ?? {},
      ...(how.start === undefined ? {} : { start: how.start }),
    }),
  );
}
