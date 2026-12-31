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
  type TitleDate,
  type TitlePart,
  type Validated,
} from '@tdl/domain';
import type { EditOptions, Replica } from '@tdl/sync';
import { linkEnds, type LinkSide } from '../display/create-display.ts';
import { listIcon } from '../shell/list-icons.ts';
import { notices } from '../shell/notices.ts';
import { errorKey } from './account-forms.ts';
import {
  pickerValueOf,
  storedDate,
  typedResult,
  type PickerKind,
  type PickerResult,
  type PickerValue,
} from './date-picker.ts';
import { applyTagChanges, type TagChanges } from './tag-picker.ts';
import type { TitleDraft } from './title-draft.ts';

/** How a submit ended: the task was created, the box was refused as typed, or creating failed. */
export type SubmitResult = 'created' | 'invalid' | 'failed';

/** Where the title is typed: a `TitleDraft`, or what tells the page of its changes too. */
export type TypedTitle = Pick<TitleDraft, 'text' | 'snapshot' | 'reset' | 'restore'>;

/**
 * The create dialog's box: a title and notes, added as a new task (Create a task spec). A title
 * that can't be added (blank, or over 500 characters) stays with its error. Otherwise the box
 * empties at once, ready for the next task, and the tasks are created one after another, in the
 * order they were added, however quickly they're typed. If creating fails, the title as it was typed
 * and the notes come back with the error, unless something new has been typed.
 */
export class CreateEntry<T = void> {
  notes = '';
  /** The translation key of the error to show, or null. */
  error: string | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  /** `create` makes the task; `target` is what `submit` was given, e.g. the list chosen then. */
  constructor(
    private readonly typing: TypedTitle,
    private readonly create: (
      title: string,
      notes: string,
      target: T,
    ) => Promise<Validated<unknown>>,
  ) {}

  /** The user changed the title: any error was about the one before. */
  typed(): void {
    this.error = null;
  }

  reset(): void {
    this.typing.reset('', false);
    this.notes = '';
    this.error = null;
  }

  /**
   * Adds what's in the box, with `target` passed on to `create`. `title` is the one typed, without
   * the details recognized in it.
   */
  async submit(title: string, target: T): Promise<SubmitResult> {
    const { notes } = this;
    const typed = this.typing.snapshot();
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
    if (this.typing.text === '' && this.notes === '') {
      this.typing.restore(typed);
      this.notes = notes;
    }
    this.error = errorKey(code);
    return 'failed';
  }
}

/** Where a new task goes: its list, and the task it's linked to, if any, and on which side. */
export interface CreateTarget {
  listId: Id;
  /** The title of a list to make in the same action, which the task then goes to instead. */
  newList?: string;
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
 * and linked as one action, so Undo removes both; if the link can't be made, neither is. Its new
 * list, its dates and its repeat are made in the same action, and likewise all or nothing. So are
 * its tags, except that a tag deleted since it was chosen is left out. `hiddenHere` says whether the
 * page showing hides the new task, asked once all of it is there: the notice then says so too.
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
    // Everything about the task starts with it, so a page about to go stores all of it or none.
    // Each edit is checked against those before it, though they aren't stored yet.
    const id = newId();
    const { newList } = target;
    const listId = newList === undefined ? target.listId : newId();
    const [listed, created, tagged, linked, dated] = await Promise.all([
      newList === undefined ? null : replica.createList(newList, { ...options, id: listId }),
      replica.createTask(listId, title, notes, { ...options, id }),
      target.tags === undefined ? null : applyTagChanges(replica, id, target.tags, options),
      link === null ? null : addLinkTo(replica, link, id, kind, options),
      setDates(replica, id, target, options),
    ]);
    if (listed?.ok === false) return listed;
    if (!created.ok) return created;
    if (tagged?.ok === false) return tagged;
    if (linked?.ok === false) {
      const code = linked.rejection.code === 'recurring' ? 'recurring' : 'forbidden';
      return { ok: false, errors: [{ field: 'link', code }] };
    }
    if (!dated.ok) return dated;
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

/** Sets a new task's dates, then its repeat. Every change starts at once, as in `applyTagChanges`. */
async function setDates(
  replica: Replica,
  taskId: Id,
  { dates = {}, repeat }: CreateTarget,
  options: EditOptions,
): Promise<Validated<void>> {
  const changes = Object.entries(dates).map(([field, value]) =>
    replica.setTaskField(taskId, field as DateField, value, options),
  );
  if (repeat !== undefined) {
    const start = repeat.start === undefined ? {} : { start: repeat.start };
    changes.push(replica.setRecurrence(taskId, repeat.rule, repeat.ctx, { ...options, ...start }));
    // This occurrence moved off its slot (a day or time picked after the repeat): only it moves.
    const { schedule } = dates;
    if (schedule !== undefined && repeat.start !== undefined && schedule !== repeat.start) {
      changes.push(replica.setTaskField(taskId, 'schedule', schedule, options));
    }
  }
  const refused = (await Promise.all(changes)).find((result) => !result.ok);
  return refused ?? { ok: true, value: undefined };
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

/**
 * What the create dialog's chips show, and what is saved: the values typed in the title over those
 * picked, set as typing them in the pickers would. `picked` stays as it was, so a value that is
 * dismissed or deleted from the title gives its chip back.
 */
export function withTyped(
  picked: CreateDates,
  parts: readonly TitlePart[],
  ctx: OccurrenceContext,
): CreateDates {
  let shown = picked;
  const type = (kind: PickerKind, date: TitleDate): void => {
    const result = typedResult(date, shown.values[kind], ctx.timeZone);
    shown = pickCreate(shown, kind, result, ctx);
  };
  for (const part of parts) {
    if (part.kind === 'schedule') type('schedule', part.date);
    else if (part.kind === 'deadline' || part.kind === 'prioritize') {
      type(part.kind, { kind: 'date', value: part.value, duration: null });
    }
  }
  return shown;
}

/**
 * A picker's change to the values showing (`withTyped`), as the new picked values. Only that
 * picker's: a value typed for another stays the title's.
 */
export function pickShown(
  picked: CreateDates,
  shown: CreateDates,
  kind: PickerKind,
  result: PickerResult,
  ctx: OccurrenceContext,
): CreateDates {
  const next = pickCreate(shown, kind, result, ctx);
  return {
    values: { ...picked.values, [kind]: next.values[kind] },
    repeat: kind === 'schedule' ? next.repeat : picked.repeat,
  };
}

/** The list typed in the title, one there is or one to create, or null. */
export function typedList(parts: readonly TitlePart[]): { id: Id } | { create: string } | null {
  const [name] = parts.flatMap((part) => (part.kind === 'list' ? [part.name] : []));
  return name ?? null;
}

/** What the list's chip shows. */
export interface ListChip {
  title: string;
  icon: string;
  color: string | undefined;
}

/**
 * The chip of the list the task goes to: the one typed in the title, which may be a new one, else
 * the one picked. Null when it's no longer among `lists`.
 */
export function listChipOf(
  lists: readonly (ListChip & { id: Id })[],
  picked: Id | null,
  parts: readonly TitlePart[],
): ListChip | null {
  const typed = typedList(parts);
  if (typed !== null && 'create' in typed) {
    return { title: typed.create, icon: listIcon(''), color: undefined };
  }
  const id = typed?.id ?? picked;
  return lists.find((list) => list.id === id) ?? null;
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
