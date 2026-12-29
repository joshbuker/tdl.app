import type { UndoController } from '@tdl/app-core';
import {
  firstOccurrence,
  newId,
  validateTaskInput,
  type DateField,
  type Id,
  type LinkKind,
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
import { applyTagChanges, type TagChanges } from './tag-picker.ts';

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
  /** Whether that link is hard (when left out) or soft. Converting a subtask always makes a hard one. */
  linkKind?: LinkKind;
  /** Dates to set on the new task, in the same action. */
  dates?: Partial<Record<DateField, string>>;
  /** Tags to put on it, new ones included, in the same action (`remove` is empty). */
  tags?: TagChanges;
  /**
   * A repeat to set once the dates are, in the same action: from `start`, its first occurrence (see
   * `Replica.setRecurrence`), else from the schedule. A schedule other than `start` then moves this
   * occurrence to it, keeping the occurrence on `start`.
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
 * and its repeat are set in the same action, and likewise all or nothing. So are its tags, except
 * that a tag deleted since it was chosen is left out. `hiddenHere` says whether the page showing
 * hides the new task, asked once all of it is there: the notice then says so too.
 */
export async function createTask(
  undo: UndoController,
  replica: Replica,
  target: CreateTarget,
  title: string,
  notes: string,
  hiddenHere?: (id: Id) => boolean,
): Promise<Validated<Id>> {
  const { link } = target;
  const notice =
    target.fromSubtask !== undefined
      ? notices.subtaskConverted(title.trim())
      : link === null
        ? notices.taskCreated(title.trim())
        : notices.createdLinked(title.trim(), link.side);
  const kind = target.fromSubtask === undefined ? (target.linkKind ?? 'hard') : 'hard';
  let action: EditOptions = {};
  const result = await undo.edit(notice, async (options): Promise<Validated<Id>> => {
    action = options;
    // The tags and the link start with the task, so a page about to go stores all or none.
    const id = newId();
    const [created, tagged, linked] = await Promise.all([
      replica.createTask(target.listId, title, notes, { ...options, id }),
      target.tags === undefined ? null : applyTagChanges(replica, id, target.tags, options),
      link === null ? null : addLinkTo(replica, link, id, kind, options),
    ]);
    if (!created.ok) return created;
    if (tagged?.ok === false) return tagged;
    if (linked?.ok === false) {
      const code = linked.rejection.code === 'recurring' ? 'recurring' : 'forbidden';
      return { ok: false, errors: [{ field: 'link', code }] };
    }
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
      // This occurrence moved off its slot (a day or time picked after the repeat): only it moves.
      const schedule = target.dates?.schedule;
      if (schedule !== undefined && repeat.start !== undefined && schedule !== repeat.start) {
        const moved = await replica.setTaskField(created.value, 'schedule', schedule, options);
        if (!moved.ok) return moved;
      }
    }
    if (target.fromSubtask === undefined) return created;
    const converted = await replica.convertSubtask(target.fromSubtask, created.value, options);
    return converted.ok ? created : converted;
  });
  // Something was made before another part was refused: cancel it, so none of it happens.
  const held = undo.held();
  if (!result.ok && held?.kind === 'edit' && held.action === action.action) await undo.undo();
  if (result.ok && action.action !== undefined && isHidden(hiddenHere, result.value)) {
    undo.amend(action.action, notices.hiddenByFilter(notice));
  }
  return result;
}

/** What `hiddenHere` answers; no if it fails, as the task has been created whatever the page shows. */
function isHidden(hiddenHere: ((id: Id) => boolean) | undefined, id: Id): boolean {
  try {
    return hiddenHere?.(id) ?? false;
  } catch (error) {
    console.error(error);
    return false;
  }
}

type Linked = Awaited<ReturnType<Replica['addLink']>>;

/** Links `otherId` on `link`'s side of its task. */
function addLinkTo(
  replica: Replica,
  link: { taskId: Id; side: LinkSide },
  otherId: Id,
  kind: LinkKind,
  options: EditOptions,
): Promise<Linked> {
  const { prerequisiteId, postrequisiteId } = linkEnds(link, otherId);
  return replica.addLink(prerequisiteId, postrequisiteId, kind, '', options);
}

/** Links an existing task on `link`'s side of its task, held with an Undo notice. */
export function linkTask(
  undo: UndoController,
  replica: Replica,
  link: { taskId: Id; side: LinkSide },
  otherId: Id,
  kind: LinkKind,
): Promise<Linked> {
  return undo.edit(notices.linked(), (options) => addLinkTo(replica, link, otherId, kind, options));
}

/** The create dialog's dates and the repeat set with the new task (`start`: its first occurrence). */
export interface CreateDates {
  values: Record<PickerKind, PickerValue>;
  repeat: { rule: Recurrence; start: string } | null;
}

/**
 * A picker's change in the create dialog. Choosing a repeat puts the date chip on its first
 * occurrence (`start`: typed, or the rule's own from the date picked). A day or time picked after
 * that moves only this occurrence, as in task detail: `start` stays, and the chip shows the day
 * picked, which is what is saved. No date, or a typed one-off, drops the repeat.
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
    return { values: next, repeat: state.repeat };
  }
  // Only the schedule repeats.
  if (kind !== 'schedule') return state;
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
