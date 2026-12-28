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
import { valueOf, type HistoryIndex } from './history-index.ts';

// How the changes in a task's Activity read. All words are i18n keys, or text the user or `Intl` made.

export interface ActivityContext extends DateTextOptions {
  userId: Id;
  /** Null: the viewer can't see it. */
  listTitle(id: Id): string | null;
  /** Null: it was permanently deleted. */
  taskTitle(id: Id): string | null;
}

/** The context, and the words of each date once worked out: most are read twice, as a new value and then as an old one. */
export interface LineContext extends ActivityContext {
  dateText(value: string): Text | null;
}

export function lineContext(ctx: ActivityContext): LineContext {
  const texts = new Map<string, Text | null>();
  return {
    ...ctx,
    dateText: (value) => {
      let text = texts.get(value);
      if (text === undefined) {
        const date = parseDateValue(value);
        text = date === null ? null : absoluteDate(date, ctx);
        texts.set(value, text);
      }
      return text;
    },
  };
}

export interface ActivityLine {
  label: Text;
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
  'activity.moved',
  'activity.anotherList',
  'activity.trashed',
  'activity.restored',
  'activity.prerequisiteAdded',
  'activity.prerequisiteRemoved',
  'activity.prerequisiteReason',
  'activity.postrequisiteAdded',
  'activity.postrequisiteRemoved',
  'activity.postrequisiteReason',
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

function line(label: Text, from: Text | null = null, to: Text | null = null): ActivityLine {
  return { label, ...(from === null ? {} : { from }), ...(to === null ? {} : { to }) };
}

/** What an operation changed, in words. */
export function lineOf(op: HistoryEntry, index: HistoryIndex, ctx: LineContext): ActivityLine {
  if (op.recordType === 'link') return linkLine(op, index, ctx);
  if (op.recordType === 'subtask') return line(subtaskLabel(op, index));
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
      return line(repeatLabel(value, ctx));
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

function repeatLabel(value: JsonValue, ctx: LineContext): Text {
  // Values come from the feed: a malformed rule has no words.
  const valid = validateField('task', 'recurrence', value);
  if (!valid.ok) return say('history.other');
  const rule = valid.value as Recurrence | null;
  if (rule === null) return say('history.repeatStopped');
  return say('history.repeatSet', { rule: recurrenceText(rule, ctx, 'inline') });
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

function linkLine(op: HistoryEntry, index: HistoryIndex, ctx: LineContext): ActivityLine {
  const ends = index.links.get(op.recordId);
  const { change } = op;
  if (ends === undefined || ('field' in change && change.field !== 'reason')) {
    return line(say('history.linkChanged'));
  }
  // Named from this task's side: what the other task is to it.
  const side = ends.prerequisiteId === index.taskId ? 'postrequisite' : 'prerequisite';
  const title = ctx.taskTitle(side === 'prerequisite' ? ends.prerequisiteId : ends.postrequisiteId);
  const task = title === null ? say('activity.deletedTask') : quoted(title);
  if ('field' in change) {
    const old = written(oldValue(op, index) ?? null);
    return line(say(`activity.${side}Reason`, { task }), old, written(change.value));
  }
  const how = change.kind === 'createLink' ? 'Added' : 'Removed';
  return line(say(`activity.${side}${how}`, { task }));
}

function subtaskLabel({ opId, change }: HistoryEntry, { subtaskTitles }: HistoryIndex): Text {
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
      return say('activity.subtaskConverted', params);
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
