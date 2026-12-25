import type { UndoController } from '@tdl/app-core';
import {
  firstOccurrence,
  validateTaskInput,
  type DateField,
  type Id,
  type LinkRejection,
  type OccurrenceContext,
  type Recurrence,
  type Validated,
} from '@tdl/domain';
import type { EditOptions, Replica } from '@tdl/sync';
import { linkEnds, type LinkSide } from '../display/create-display.ts';
import { notices } from '../shell/notices.ts';
import { errorKey } from './account-forms.ts';
import {
  pickerValueOf,
  storedDate,
  type PickerKind,
  type PickerResult,
  type PickerValue,
} from './date-picker.ts';

/** How a submit ended: the task was created, the box was refused as typed, or creating failed. */
export type SubmitResult = 'created' | 'invalid' | 'failed';

/**
 * The create dialog's box: a title and notes, added as a new task (Create a task spec). A title
 * that can't be added (blank, or over 500 characters) stays with its error. Otherwise the box
 * empties at once, ready for the next task, and the tasks are created one after another, in the
 * order they were added, however quickly they're typed. If creating fails, the title and notes come
 * back with the error, unless something new has been typed.
 */
export class CreateEntry<T = void> {
  title = '';
  notes = '';
  /** The translation key of the error to show, or null. */
  error: string | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  /** `create` makes the task; `target` is what `submit` was given, e.g. the list chosen then. */
  constructor(
    private readonly create: (
      title: string,
      notes: string,
      target: T,
    ) => Promise<Validated<unknown>>,
  ) {}

  /**
   * The user typed a title: any error was about the one before. A title is one line, so line
   * breaks (pasted, say) become spaces.
   */
  type(title: string): void {
    this.title = title.replace(/\r\n|[\r\n]/g, ' ');
    this.error = null;
  }

  reset(): void {
    this.title = '';
    this.notes = '';
    this.error = null;
  }

  /** Adds what's in the box, with `target` passed on to `create`. */
  async submit(target: T): Promise<SubmitResult> {
    const { title, notes } = this;
    const valid = validateTaskInput({ title, notes });
    if (!valid.ok) {
      this.error = errorKey(valid.errors[0]?.code ?? 'unknown');
      return 'invalid';
    }
    this.reset();
    const created = this.queue.then(() => this.create(title, notes, target));
    this.queue = created.catch(() => undefined);
    let code: string | null;
    try {
      const result = await created;
      code = result.ok ? null : (result.errors[0]?.code ?? 'unknown');
    } catch (error) {
      console.error(error);
      code = 'unknown';
    }
    if (code === null) return 'created';
    if (this.title === '' && this.notes === '') {
      this.title = title;
      this.notes = notes;
    }
    this.error = errorKey(code);
    return 'failed';
  }
}

/** Where a new task goes: its list, and the task it's linked to, if any, and on which side. */
export interface CreateTarget {
  listId: Id;
  link: { taskId: Id; side: LinkSide } | null;
  /** Dates to set on the new task, in the same action. */
  dates?: Partial<Record<DateField, string>>;
  /**
   * A repeat to set once the dates are, in the same action: from the schedule, or from `start`
   * when it was typed with one (see `Replica.setRecurrence`).
   */
  repeat?: { rule: Recurrence; start?: string; ctx: OccurrenceContext };
  /**
   * Converting this subtask: it's removed in the same action, once the task is made and linked
   * (`link` names the original, with the new task as its prerequisite).
   */
  fromSubtask?: Id;
}

/**
 * Creates a task in the target's list, held with an Undo notice naming it. Linked, it's created
 * and linked as one action, so Undo removes both; if the link can't be made, neither is. Its dates
 * and its repeat are set in the same action, and likewise all or nothing.
 */
export async function createTask(
  undo: UndoController,
  replica: Replica,
  target: CreateTarget,
  title: string,
  notes: string,
): Promise<Validated<Id>> {
  const { link } = target;
  const notice =
    target.fromSubtask !== undefined
      ? notices.subtaskConverted(title.trim())
      : link === null
        ? notices.taskCreated(title.trim())
        : notices.createdLinked(title.trim(), link.side);
  let action: EditOptions = {};
  const result = await undo.edit(notice, async (options): Promise<Validated<Id>> => {
    action = options;
    const created = await replica.createTask(target.listId, title, notes, options);
    if (!created.ok) return created;
    for (const [field, value] of Object.entries(target.dates ?? {})) {
      const set = await replica.setTaskField(created.value, field as DateField, value, options);
      if (!set.ok) return set;
    }
    const repeat = target.repeat;
    if (repeat !== undefined) {
      const start = repeat.start === undefined ? {} : { start: repeat.start };
      const set = await replica.setRecurrence(created.value, repeat.rule, repeat.ctx, {
        ...options,
        ...start,
      });
      if (!set.ok) return set;
    }
    if (link === null) return created;
    const { prerequisiteId, postrequisiteId } = linkEnds(link, created.value);
    const linked = await replica.addLink(prerequisiteId, postrequisiteId, 'hard', '', options);
    if (!linked.ok) return { ok: false, errors: [{ field: 'link', code: 'forbidden' }] };
    if (target.fromSubtask === undefined) return created;
    const removed = await replica.removeSubtask(target.fromSubtask, options);
    return removed.ok ? created : removed;
  });
  // The task was created before its link was refused: cancel it, so none of it happens.
  const held = undo.held();
  if (!result.ok && held?.kind === 'edit' && held.action === action.action) await undo.undo();
  return result;
}

/** Links an existing task on `link`'s side of its task, held with an Undo notice. */
export function linkTask(
  undo: UndoController,
  replica: Replica,
  link: { taskId: Id; side: LinkSide },
  otherId: Id,
): Promise<{ ok: true; id: Id } | { ok: false; rejection: LinkRejection }> {
  const { prerequisiteId, postrequisiteId } = linkEnds(link, otherId);
  return undo.edit(notices.linked(), (options) =>
    replica.addLink(prerequisiteId, postrequisiteId, 'hard', '', options),
  );
}

/** The create dialog's dates and the repeat set with the new task (`start`: its first occurrence). */
export interface CreateDates {
  values: Record<PickerKind, PickerValue>;
  repeat: { rule: Recurrence; start: string } | null;
}

/**
 * A picker's change in the create dialog. The date chip always shows what will be saved: with a
 * repeat, the schedule is its first occurrence from the date picked (the date itself when it is
 * one), and that is the repeat's `start`. No date, or a typed one-off, drops the repeat.
 */
export function pickCreate(
  state: CreateDates,
  kind: PickerKind,
  result: PickerResult,
  ctx: OccurrenceContext,
): CreateDates {
  const values = state.values;
  if (result.kind === 'dates') {
    const next = { ...values, [kind]: result.value };
    if (kind !== 'schedule' || state.repeat === null) return { values: next, repeat: state.repeat };
    if (result.replacesRepeat || result.value.date === null) return { values: next, repeat: null };
    return withRepeat(next, state.repeat.rule, null, ctx);
  }
  if (result.rule === null) return { values, repeat: null };
  return withRepeat(values, result.rule, result.start ?? null, ctx);
}

/** The repeat starting on `start`, else on its first occurrence from the schedule; the chip shows it. */
function withRepeat(
  values: Record<PickerKind, PickerValue>,
  rule: Recurrence,
  start: string | null,
  ctx: OccurrenceContext,
): CreateDates {
  const stored = storedDate(values.schedule, ctx.timeZone);
  const first = start ?? firstOccurrence(rule, stored.ok ? stored.value : null, ctx);
  const duration = values.schedule.duration?.toString() ?? null;
  return {
    values: { ...values, schedule: pickerValueOf(first, duration, ctx.timeZone) },
    repeat: { rule, start: first },
  };
}
