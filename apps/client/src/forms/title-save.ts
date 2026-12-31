import type { UndoController } from '@tdl/app-core';
import {
  can,
  canMoveTask,
  newId,
  validateTaskInput,
  type AmbiguousName,
  type DateField,
  type FieldError,
  type Id,
  type OccurrenceContext,
  type Task,
  type TitleDate,
  type TitlePart,
  type Validated,
} from '@tdl/domain';
import {
  accessData,
  isLinked,
  recordTitle,
  tagIdsOf,
  type EditOptions,
  type Replica,
} from '@tdl/sync';
import { canMoveToNewList, titleLists } from '../display/task-detail-display.ts';
import { notices } from '../shell/notices.ts';
import { errorKey } from './account-forms.ts';
import { typedList } from './create-task.ts';
import {
  pickerChange,
  pickerValueOf,
  pickerValuesOf,
  typedResult,
  type DateChanges,
  type PickerKind,
  type PickerValue,
} from './date-picker.ts';
import { PickerBase, type PickerBasis } from './edit-base.ts';
import { sameRule } from './repeat-picker.ts';
import { applyTagChanges, withTypedTags, type TagChanges } from './tag-picker.ts';
import type { TitleOutcome } from './title-edit.ts';

// Saving a title edited in task detail, with the details typed in it (Natural-language entry spec).

/** A title without its details, and what those say. */
export interface TitleChange {
  title: string;
  listId?: Id;
  /** The title of a list to make in the same action, which the task then moves to. */
  newList?: string;
  tags?: TagChanges;
  schedule?: TitleDate;
  deadline?: string;
  prioritize?: string;
  /** A name typed in it that several lists or tags have is saved as text, as none was chosen. */
  isUnchosen?: true;
}

export function titleChange(
  title: string,
  parts: readonly TitlePart[],
  ambiguous: readonly AmbiguousName[] = [],
): TitleChange {
  const change: TitleChange = { title };
  if (ambiguous.length > 0) change.isUnchosen = true;
  const list = typedList(parts);
  if (list !== null) {
    if ('id' in list) change.listId = list.id;
    else change.newList = list.create;
  }
  const tags = withTypedTags(null, parts);
  if (tags !== null) change.tags = tags;
  for (const part of parts) {
    if (part.kind === 'schedule') change.schedule = part.date;
    else if (part.kind === 'deadline' || part.kind === 'prioritize') change[part.kind] = part.value;
  }
  return change;
}

/**
 * What typing in a title starts from: the task's title then, the lists it could name, and the
 * operation behind each date.
 */
export interface TitleStart {
  id: Id;
  title: string;
  listIds: readonly Id[];
  basedOn: PickerBasis;
}

export function titleStart(replica: Replica, id: Id): TitleStart {
  const dates = new PickerBase((field) => replica.writer({ type: 'task', id }, field));
  const state = replica.state();
  const title = recordTitle(state, { type: 'task', id }) ?? '';
  // Only their IDs matter here, so not whose they are.
  const lists = titleLists(state, { userId: replica.userId }, id, new Map());
  return { id, title, listIds: lists.map((list) => list.id), basedOn: dates.picking(false) };
}

/** Why a title with details isn't saved for a task in the Trash. */
export const IN_TRASH_KEY = 'titleParts.inTrash';

/**
 * Whether one of several lists or tags with the same name can be chosen in a task's title: not once
 * it's read-only, as it has no menu then. Saving it says why instead.
 */
export function canChooseName(replica: Replica, id: Id): boolean {
  const state = replica.state();
  return state.tasks.has(id) && can(accessData(state), replica.userId, 'edit', id);
}

/** How a save by `saveTitle` ended, for the title's box. */
export function titleOutcome(result: Validated<string>): TitleOutcome {
  if (result.ok) return { saved: result.value };
  const [error] = result.errors;
  // "This isn't valid" would seem to be about what was typed.
  const isInTrash = error?.field === 'taskId' && error.code === 'invalid';
  return { refused: isInTrash ? IN_TRASH_KEY : errorKey(error?.code ?? 'unknown') };
}

/**
 * What typing in a task's title that isn't saved yet started from, as `EditBase` is for a text
 * editor. It's for that task alone.
 */
export class TitleBase {
  private start: TitleStart | null = null;
  private readonly taskId: Id;

  constructor(taskId: Id) {
    this.taskId = taskId;
  }

  /** Call before each change to the text; `isUnsaved`: there was typing not saved yet before it. */
  typing(replica: Replica, isUnsaved: boolean): void {
    if (!isUnsaved) this.start = titleStart(replica, this.taskId);
  }

  /** The lists the title could name when the typing started, or none once it's saved or dropped. */
  listIds(isUnsaved: boolean): readonly Id[] {
    return isUnsaved ? (this.start?.listIds ?? []) : [];
  }

  /** `saveTitle`, from what the typing started from; `basedOn` is the operation behind its title. */
  async save(
    undo: UndoController,
    replica: Replica,
    change: TitleChange,
    ctx: OccurrenceContext,
    basedOn: Id | null,
  ): Promise<Validated<string>> {
    const start = (this.start ??= titleStart(replica, this.taskId));
    const result = await saveTitle(undo, replica, start, change, ctx, {
      ...start.basedOn,
      title: basedOn,
    });
    // Typing that went on meanwhile goes on from the title just saved.
    if (result.ok) this.start = { ...this.start, title: result.value };
    return result;
  }
}

/** What is left to write of a change: only what the task doesn't have already. */
interface Writes {
  title: string | null;
  listId: Id | null;
  newList: string | null;
  tags: TagChanges | null;
  dates: DateChanges;
  repeat: Extract<TitleDate, { kind: 'recurrence' }> | null;
  /** A one-off date replaces the repeat. */
  stopsRepeating: boolean;
}

/**
 * Saves a title and what was typed in it as one held edit: all or nothing, with one Undo. Returns the
 * title as stored. `task` is as it was when the typing started: a title that is still the same isn't
 * written, so a rename made elsewhere meanwhile stays. `basedOn`: the operation behind each field
 * then. What can be refused is checked before anything is written.
 */
export async function saveTitle(
  undo: UndoController,
  replica: Replica,
  task: { id: Id; title: string },
  change: TitleChange,
  ctx: OccurrenceContext,
  basedOn: PickerBasis & { title: Id | null },
): Promise<Validated<string>> {
  const state = replica.state();
  const stored = state.tasks.get(task.id) ?? state.trash.tasks.get(task.id);
  if (stored === undefined || !can(accessData(state), replica.userId, 'edit', task.id)) {
    return refused('taskId', 'forbidden');
  }
  const valid = validateTaskInput({ title: change.title });
  if (!valid.ok) return valid;
  const { title } = valid.value;
  const writes: Writes = {
    title: title === task.title || title === stored.title ? null : title,
    listId: change.listId === undefined || change.listId === stored.listId ? null : change.listId,
    newList: change.newList ?? null,
    tags: missingTags(replica, task.id, change.tags),
    ...dateWrites(stored, change, ctx.timeZone),
  };
  const refusal = refusalOf(replica, stored, writes, change.isUnchosen === true);
  if (refusal !== null) return refusal;

  const saved = { ok: true, value: writes.title ?? stored.title } as const;
  const isDetailed = hasDetails(writes);
  // Not even an empty edit, which would end the Undo of the one before.
  if (writes.title === null && !isDetailed) return saved;
  let action: EditOptions = {};
  const result = await undo.edit(
    isDetailed ? notices.taskChanged(saved.value) : notices.renamed(saved.value),
    async (options): Promise<Validated<string>> => {
      action = options;
      const results = await Promise.all(
        startWrites(replica, task.id, writes, ctx, options, basedOn),
      );
      return results.find((written) => !written.ok) ?? saved;
    },
  );
  // Something was written before another part was refused: cancel it, so none of it happens.
  const held = undo.held();
  if (!result.ok && held?.kind === 'edit' && held.action === action.action) await undo.undo();
  return result;
}

type Refused = Extract<Validated<never>, { ok: false }>;

const refused = (field: string, code: FieldError['code']): Refused => ({
  ok: false,
  errors: [{ field, code }],
});

/** Why the changes can't be made, or null. */
function refusalOf(
  replica: Replica,
  task: Task,
  writes: Writes,
  isUnchosen: boolean,
): Refused | null {
  const { userId } = replica;
  const state = replica.state();
  // In the Trash a title can still change, as typing in it from before it went there is kept.
  // A name nobody could choose isn't such typing.
  if (!state.tasks.has(task.id) && (isUnchosen || hasDetails(writes))) {
    return refused('taskId', 'invalid');
  }
  if (writes.repeat !== null && isLinked(state, userId, task.id)) {
    return refused('recurrence', 'linked');
  }
  const canMove =
    (writes.listId === null || canMoveTask(accessData(state), userId, task.id, writes.listId)) &&
    (writes.newList === null || canMoveToNewList(state, { userId }, task.id));
  return canMove ? null : refused('listId', 'forbidden');
}

/** Whether more than the title changes. */
const hasDetails = ({ listId, newList, tags, dates, repeat, stopsRepeating }: Writes): boolean =>
  stopsRepeating ||
  Object.keys(dates).length > 0 ||
  [listId, newList, tags, repeat].some((part) => part !== null);

/** What the dates typed change, as typing them in their pickers would: a length stays without a new one. */
function dateWrites(
  task: Task,
  { schedule, ...others }: TitleChange,
  zone: string,
): Pick<Writes, 'dates' | 'repeat' | 'stopsRepeating'> {
  const current = pickerValuesOf(task, zone);
  const changed = (kind: PickerKind, next: PickerValue): DateChanges => {
    const change = pickerChange(kind, current[kind], next, zone);
    return change.ok ? change.fields : {};
  };
  const dates: DateChanges = {};
  for (const kind of ['deadline', 'prioritize'] as const) {
    const typed = others[kind];
    if (typed !== undefined) Object.assign(dates, changed(kind, pickerValueOf(typed, null, zone)));
  }
  if (schedule?.kind === 'recurrence') {
    const isSet =
      task.recurrence !== null &&
      sameRule(task.recurrence, schedule.rule) &&
      task.schedule === schedule.schedule &&
      task.occurrence === schedule.schedule;
    return { dates, repeat: isSet ? null : schedule, stopsRepeating: false };
  }
  if (schedule === undefined) return { dates, repeat: null, stopsRepeating: false };
  const typed = typedResult(schedule, current.schedule, zone);
  if (typed.kind === 'dates') Object.assign(dates, changed('schedule', typed.value));
  return { dates, repeat: null, stopsRepeating: task.recurrence !== null };
}

/** The tags typed that the task doesn't have, or null for none. */
function missingTags(
  replica: Replica,
  taskId: Id,
  tags: TagChanges | undefined,
): TagChanges | null {
  if (tags === undefined) return null;
  const has = tagIdsOf(replica.state(), taskId);
  const missing: TagChanges = {
    add: tags.add.filter((id) => !has.has(id)),
    remove: tags.remove.filter((id) => has.has(id)),
    // A tag made with this title meanwhile is the one that is added (`applyTagChanges`).
    create: tags.create.filter((title) => !has.has(replica.tagTitled(title) ?? '')),
  };
  return Object.values(missing).every((changes: string[]) => changes.length === 0) ? null : missing;
}

/**
 * Starts every write at once, so a page about to go stores all of them or none. Each is checked
 * against those before it, though they aren't stored yet.
 */
function startWrites(
  replica: Replica,
  taskId: Id,
  writes: Writes,
  ctx: OccurrenceContext,
  action: EditOptions,
  basedOn: PickerBasis,
): Promise<Validated<unknown>>[] {
  const options = { ...action, basedOn };
  const started: Promise<Validated<unknown>>[] = [];
  if (writes.title !== null) {
    started.push(replica.setTaskField(taskId, 'title', writes.title, options));
  }
  // Before the date, as in the Schedule field.
  if (writes.stopsRepeating) started.push(replica.setRecurrence(taskId, null, ctx, options));
  for (const [field, value] of Object.entries(writes.dates)) {
    started.push(replica.setTaskField(taskId, field as DateField, value, options));
  }
  if (writes.repeat !== null) {
    const { rule, schedule: start } = writes.repeat;
    started.push(replica.setRecurrence(taskId, rule, ctx, { ...options, start }));
  }
  if (writes.tags !== null) started.push(applyTagChanges(replica, taskId, writes.tags, action));
  let { listId } = writes;
  if (writes.newList !== null) {
    listId = newId();
    started.push(replica.createList(writes.newList, { ...action, id: listId }));
  }
  if (listId !== null) started.push(replica.moveTask(taskId, listId, action));
  return started;
}
