import {
  dayOf,
  parseDateValue,
  parseDuration,
  validateField,
  type DateValue,
  type Id,
  type Outcome,
  type Recurrence,
} from '@tdl/domain';
import type { HistoryEntry, JsonValue } from '@tdl/sync';
import {
  absoluteDate,
  durationText,
  shortDay,
  timeText,
  type DateTextOptions,
  type Text,
} from '../date-text.ts';
import { recurrenceText } from '../recurrence-text.ts';
import { outcomeIn } from './grouping.ts';
import { fieldOf, kindOf, valueOf, type HistoryIndex } from './history-index.ts';

// How the changes in a task's Activity read. All words are i18n keys, or text the user or `Intl` made.

export interface ActivityContext extends DateTextOptions {
  userId: Id;
  /** Null: the viewer can't see it. */
  listTitle(id: Id): string | null;
  /**
   * The current title of a task at the other end of a link in the history, or of one a subtask
   * became. For a link's, null means permanently deleted, never hidden or not loaded: losing access
   * to a task drops its links' operations, so when a link is still in the history and its task is
   * neither live nor in the Trash (`Replica.state()`), that task was permanently deleted. For a
   * task a subtask became, null can also mean the viewer can't see it, and nothing is said of it.
   */
  taskTitle(id: Id): string | null;
  /**
   * A tag's current title, or a deleted one's last. Null: this device can't name it, and nothing
   * may say that a tag is there.
   */
  tagTitle(id: Id): string | null;
}

/** The context, with the words of dates it has worked out before. */
export interface LineContext extends ActivityContext {
  dateText(value: string): Text | null;
}

/**
 * The words of the dates read so far, by value, for the options in `for`. Kept between calls, as
 * formatting them is most of the work, and a task's history is worked out again at every change.
 */
let dateTexts = { for: '', texts: new Map<string, Text | null>() };
/** Emptied when it holds this many, so it doesn't grow for as long as the app is open. */
const MAX_DATE_TEXTS = 10_000;

export function lineContext(ctx: ActivityContext): LineContext {
  const { locale, timeZone, hour12, today } = ctx;
  // Of today, only the year changes how a date reads (see `shortDay`).
  const options = JSON.stringify([locale, timeZone, hour12, today.year]);
  if (dateTexts.for !== options) dateTexts = { for: options, texts: new Map() };
  const { texts } = dateTexts;
  return {
    ...ctx,
    dateText: (value) => {
      let text = texts.get(value);
      if (text === undefined) {
        const date = parseDateValue(value);
        text = date === null ? null : absoluteDate(date, ctx);
        if (texts.size >= MAX_DATE_TEXTS) texts.clear();
        texts.set(value, text);
      }
      return text;
    },
  };
}

/** A text that names tags, whose words depend on how many: each list is their names and the words between. */
export interface TagsText {
  key: (typeof ACTIVITY_KEYS)[number];
  count: number;
  lists: Record<string, readonly Text[]>;
}

export interface ActivityLine {
  label: Text | TagsText;
  /** What it was, as its author saw it; left out when it was nothing, or isn't known. */
  from?: Text;
  /** What it became; left out when it was cleared. */
  to?: Text;
}

/** The keys these texts use (checked by keys.test.ts). */
export const ACTIVITY_KEYS = [
  'activity.renamed',
  'activity.scheduleSet',
  'activity.scheduleChanged',
  'activity.scheduleCleared',
  'activity.durationSet',
  'activity.durationChanged',
  'activity.durationCleared',
  'activity.deadlineSet',
  'activity.deadlineChanged',
  'activity.deadlineCleared',
  'activity.prioritizeDateSet',
  'activity.prioritizeDateChanged',
  'activity.prioritizeDateCleared',
  'activity.repeatChanged',
  'activity.moved',
  'activity.anotherList',
  'activity.trashed',
  'activity.restored',
  'activity.prerequisiteAdded',
  'activity.prerequisiteRemoved',
  'activity.prerequisiteReason',
  'activity.prerequisiteReasonCleared',
  'activity.postrequisiteAdded',
  'activity.postrequisiteRemoved',
  'activity.postrequisiteReason',
  'activity.postrequisiteReasonCleared',
  'activity.prerequisitePreferred',
  'activity.prerequisiteRequired',
  'activity.postrequisitePreferred',
  'activity.postrequisiteRequired',
  'activity.tagsAdded',
  'activity.tagsRemoved',
  'activity.tagsChanged',
  'activity.tagDeleted',
  'activity.quoted',
  'activity.deletedTask',
  'activity.subtaskConverted',
  'activity.keptYours',
  'activity.keptTheirs',
  'activity.keptChange',
  'activity.keptVersion',
  'activity.keptMove',
  'activity.keptSchedule',
  'activity.keptDuration',
  'activity.keptDeadline',
  'activity.keptPrioritizeDate',
  'history.createTask',
  'history.notes',
  'history.completed',
  'history.uncompleted',
  'history.completedOccurrence',
  'history.completedOccurrenceAt',
  'history.completedForever',
  'history.skipped',
  'history.repeatSet',
  'history.repeatStopped',
  'history.linkChanged',
  'history.subtaskAdded',
  'history.subtaskChecked',
  'history.subtaskUnchecked',
  'history.subtaskRenamed',
  'history.subtaskMoved',
  'history.subtaskRemoved',
  'history.other',
] as const;

const say = (key: (typeof ACTIVITY_KEYS)[number], params?: Record<string, string | Text>): Text =>
  params === undefined ? { key } : { key, params };

const quoted = (title: string): Text => say('activity.quoted', { title });
/** Something the user wrote; null when it's empty. */
const written = (value: JsonValue): Text | null =>
  typeof value === 'string' && value !== '' ? { text: value } : null;

function line(
  label: Text | TagsText,
  from: Text | null = null,
  to: Text | null = null,
): ActivityLine {
  return { label, ...(from === null ? {} : { from }), ...(to === null ? {} : { to }) };
}

/**
 * What an operation changed, in words; null when it's about tags that can't be named, so has no
 * entry. `parts`: the operations that are part of its entry.
 */
export function lineOf(
  op: HistoryEntry,
  index: HistoryIndex,
  ctx: LineContext,
  parts: readonly HistoryEntry[],
): ActivityLine | null {
  if (op.recordType === 'tagging') return taggingLine([op, ...parts], index, ctx);
  if (op.recordType === 'tag') {
    // The only operation of a tag itself in a task's history is its deletion.
    const title = ctx.tagTitle(op.recordId);
    return title === null ? null : line(say('activity.tagDeleted', { tag: quoted(title) }));
  }
  if (op.recordType === 'link') return linkLine(op, index, ctx);
  if (op.recordType === 'subtask') return line(subtaskLabel(op, index, ctx, parts));
  const { change } = op;
  if ('field' in change) return fieldLine(op, change.field, change.value, index, ctx);
  switch (change.kind) {
    case 'createTask':
      return line(say('history.createTask'));
    case 'moveTask': {
      const from = movedFrom(op, index);
      return line(
        say('activity.moved'),
        from === null ? null : listText(from, ctx),
        listText(change.listId, ctx),
      );
    }
    case 'trash':
      return line(say('activity.trashed'));
    case 'restore':
      return line(say('activity.restored'));
    default:
      return line(say('history.other'));
  }
}

/** The value an operation's author saw: null when nothing was set, undefined when it isn't known. */
function oldValue({ replaces }: HistoryEntry, { byId }: HistoryIndex): JsonValue | undefined {
  if (replaces === null || replaces === undefined) return null;
  const replaced = byId.get(replaces);
  return replaced === undefined ? undefined : valueOf(replaced);
}

function fieldLine(
  op: HistoryEntry,
  field: string,
  value: JsonValue,
  index: HistoryIndex,
  ctx: LineContext,
): ActivityLine {
  const old = oldValue(op, index);
  switch (field) {
    case 'title':
      return line(say('activity.renamed'), written(old ?? null), written(value));
    case 'notes':
      return line(say('history.notes'));
    case 'completedAt':
      return line(say(value === null ? 'history.uncompleted' : 'history.completed'));
    case 'schedule':
    case 'duration':
    case 'deadline':
    case 'prioritizeDate': {
      const how = value === null ? 'Cleared' : old === null ? 'Set' : 'Changed';
      return line(
        say(`activity.${field}${how}`),
        dateFieldText(field, old ?? null, ctx),
        dateFieldText(field, value, ctx),
      );
    }
    case 'recurrence':
      return repeatLine(old, value, ctx);
    case 'outcome': {
      const outcome = outcomeIn(op);
      return line(outcome === null ? say('history.other') : outcomeLabel(outcome, ctx));
    }
    default:
      return line(say('history.other'));
  }
}

type DateFieldName = 'schedule' | 'duration' | 'deadline' | 'prioritizeDate';

/** "Fri 11 Dec", "Fri 11 Dec 15:00" or "2 hours"; null when it's cleared or malformed. */
function dateFieldText(field: DateFieldName, value: JsonValue, ctx: LineContext): Text | null {
  if (typeof value !== 'string') return null;
  if (field === 'duration') {
    const duration = parseDuration(value);
    return duration === null ? null : durationText(duration);
  }
  return ctx.dateText(value);
}

/** A valid repeat rule; null for none, undefined for a malformed one (values come from the feed). */
function ruleIn(value: JsonValue): Recurrence | null | undefined {
  const valid = validateField('task', 'recurrence', value);
  return valid.ok ? (valid.value as Recurrence | null) : undefined;
}

/** "Set to repeat every Mon", "Changed the repeat: Every Mon → Every Sat" or "Stopped repeating: Every Sat". */
function repeatLine(old: JsonValue | undefined, value: JsonValue, ctx: LineContext): ActivityLine {
  const rule = ruleIn(value);
  if (rule === undefined) return line(say('history.other'));
  const oldRule = old === undefined ? undefined : ruleIn(old);
  const from = oldRule === null || oldRule === undefined ? null : recurrenceText(oldRule, ctx);
  if (rule === null) return line(say('history.repeatStopped'), from);
  const to = recurrenceText(rule, ctx);
  // Rules can differ only in where they start, which their words don't say.
  if (oldRule === null || JSON.stringify(from) === JSON.stringify(to)) {
    return line(say('history.repeatSet', { rule: recurrenceText(rule, ctx, 'inline') }));
  }
  return line(say('activity.repeatChanged'), from, to);
}

function outcomeLabel({ result, occurrence }: Outcome, ctx: LineContext): Text {
  if (result === 'completedForever') return say('history.completedForever');
  if (result === 'skipped') return say('history.skipped');
  const slot: DateValue | null = occurrence === null ? null : parseDateValue(occurrence);
  if (slot === null) return say('history.completed');
  const day = shortDay(dayOf(slot, ctx.timeZone), ctx);
  if (slot.kind === 'date') return say('history.completedOccurrence', { day });
  return say('history.completedOccurrenceAt', { day, time: timeText(slot.at, ctx) });
}

/** The list a move's author saw the task in; null if the move it replaced isn't on this device. */
function movedFrom({ replaces }: HistoryEntry, { byId, createdIn }: HistoryIndex): Id | null {
  if (replaces === null || replaces === undefined) return createdIn;
  const change = byId.get(replaces)?.change;
  return change !== undefined && 'kind' in change && change.kind === 'moveTask'
    ? change.listId
    : null;
}

function listText(id: Id, ctx: LineContext): Text {
  const title = ctx.listTitle(id);
  return title === null ? say('activity.anotherList') : { text: title };
}

/** "Added the tags “Phone” and “Errands”", or "Changed the tags: added “Phone”, removed “Errands”". */
function taggingLine(
  ops: readonly HistoryEntry[],
  { taggings }: HistoryIndex,
  ctx: LineContext,
): ActivityLine | null {
  // By tag: one that two devices each added has two taggings.
  const added = new Map<Id, Text>();
  const removed = new Map<Id, Text>();
  for (const op of ops) {
    const tagId = taggings.get(op.recordId);
    const title = tagId === undefined ? null : ctx.tagTitle(tagId);
    if (tagId === undefined || title === null) continue;
    (kindOf(op) === 'createTagging' ? added : removed).set(tagId, quoted(title));
  }
  const count = added.size + removed.size;
  if (count === 0) return null;
  const join = (names: ReadonlyMap<Id, Text>): Text[] => joined([...names.values()], ctx.locale);
  if (removed.size === 0) {
    return line({ key: 'activity.tagsAdded', count, lists: { tags: join(added) } });
  }
  if (added.size === 0) {
    return line({ key: 'activity.tagsRemoved', count, lists: { tags: join(removed) } });
  }
  const lists = { added: join(added), removed: join(removed) };
  return line({ key: 'activity.tagsChanged', count, lists });
}

const listFormats = new Map<string, Intl.ListFormat>();

/** Names with the words a locale puts between them: "“Phone”", " and ", "“Errands”". */
function joined(names: readonly Text[], locale: string): Text[] {
  let format = listFormats.get(locale);
  if (format === undefined) {
    format = new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' });
    listFormats.set(locale, format);
  }
  // Formats their indexes, as the names are texts still to be rendered.
  return format
    .formatToParts(names.map((_, index) => String(index)))
    .map(
      ({ type, value }) => (type === 'element' ? names[Number(value)] : null) ?? { text: value },
    );
}

function linkLine(op: HistoryEntry, index: HistoryIndex, ctx: LineContext): ActivityLine {
  const ends = index.links.get(op.recordId);
  const { change } = op;
  if (ends === undefined) return line(say('history.linkChanged'));
  // Named from this task's side: what the other task is to it.
  const side = ends.prerequisiteId === index.taskId ? 'postrequisite' : 'prerequisite';
  const title = ctx.taskTitle(side === 'prerequisite' ? ends.prerequisiteId : ends.postrequisiteId);
  const task = title === null ? say('activity.deletedTask') : quoted(title);
  if ('field' in change && change.field === 'kind') {
    if (change.value === 'soft') return line(say(`activity.${side}Preferred`, { task }));
    if (change.value === 'hard') return line(say(`activity.${side}Required`, { task }));
  }
  if ('field' in change) {
    if (change.field !== 'reason') return line(say('history.linkChanged'));
    const old = written(oldValue(op, index) ?? null);
    const reason = written(change.value);
    const cleared = reason === null ? 'Cleared' : '';
    return line(say(`activity.${side}Reason${cleared}`, { task }), old, reason);
  }
  const how = change.kind === 'createLink' ? 'Added' : 'Removed';
  return line(say(`activity.${side}${how}`, { task }));
}

/**
 * Whether an operation turned a subtask into a task the viewer mustn't learn of. They may only if
 * they see that task, or have the link made with it (`parts`), which only those who could see it do.
 */
export function isHiddenConversion(
  op: HistoryEntry,
  ctx: ActivityContext,
  parts: readonly HistoryEntry[],
): boolean {
  if (op.recordType !== 'subtask' || fieldOf(op) !== 'convertedTo') return false;
  const taskId = valueOf(op);
  const seesTask = typeof taskId === 'string' && ctx.taskTitle(taskId) !== null;
  return !seesTask && !parts.some((part) => part.recordType === 'link');
}

function subtaskLabel(
  op: HistoryEntry,
  { subtaskTitles }: HistoryIndex,
  ctx: LineContext,
  parts: readonly HistoryEntry[],
): Text {
  const { opId, change } = op;
  const params = { title: subtaskTitles.get(opId) ?? '' };
  if ('kind' in change) {
    return say(
      change.kind === 'createSubtask' ? 'history.subtaskAdded' : 'history.subtaskRemoved',
      params,
    );
  }
  switch (change.field) {
    case 'title':
      return say('history.subtaskRenamed', params);
    case 'position':
      return say('history.subtaskMoved', params);
    case 'checked':
      return say(
        change.value === true ? 'history.subtaskChecked' : 'history.subtaskUnchecked',
        params,
      );
    case 'convertedTo':
      return say(
        isHiddenConversion(op, ctx, parts) ? 'history.subtaskRemoved' : 'activity.subtaskConverted',
        params,
      );
    default:
      return say('history.other');
  }
}

const KEPT_DATE_KEYS = {
  schedule: 'activity.keptSchedule',
  duration: 'activity.keptDuration',
  deadline: 'activity.keptDeadline',
  prioritizeDate: 'activity.keptPrioritizeDate',
} as const;

/** What was kept over another change, for `keptText`: "“Stain fence”", "schedule, Fri 11 Dec,", "change". */
export function keptWhat({ change }: HistoryEntry, ctx: LineContext): Text {
  if ('kind' in change) {
    if (change.kind !== 'moveTask') return say('activity.keptChange');
    const title = ctx.listTitle(change.listId);
    return say('activity.keptMove', {
      list: title === null ? say('activity.anotherList') : quoted(title),
    });
  }
  const { field, value } = change;
  if (field === 'title' && typeof value === 'string') return quoted(value);
  if (field === 'notes') return say('activity.keptVersion');
  if (Object.hasOwn(KEPT_DATE_KEYS, field)) {
    const name = field as DateFieldName;
    const date = dateFieldText(name, value, ctx);
    if (date !== null) return say(KEPT_DATE_KEYS[name], { value: date });
  }
  return say('activity.keptChange');
}

/** "bob’s “Stain fence” was kept"; `who` is its author's name, used only when it isn't the user's own. */
export function keptText({ mine, what }: { mine: boolean; what: Text }, who: string): Text {
  return mine ? say('activity.keptYours', { what }) : say('activity.keptTheirs', { who, what });
}
