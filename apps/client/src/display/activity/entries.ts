import type { Id } from '@tdl/domain';
import { deviceOf, type HistoryEntry } from '@tdl/sync';
import type { Text } from '../date-text.ts';
import { hlcTime } from '../task-display.ts';
import { groupActions, outcomeIn, type Grouping } from './grouping.ts';
import { fieldOf, indexHistory, valueOf, type HistoryIndex } from './history-index.ts';
import {
  isHiddenConversion,
  keptWhat,
  lineContext,
  lineOf,
  type ActivityContext,
  type ActivityLine,
} from './lines.ts';

export type { ActivityContext } from './lines.ts';

// What a task's Activity section shows of its changes, worked out from its operations (Task history spec).

export interface ActivityEntry {
  /** Its main operation. For notes, the session's first save, so it stays the same entry while its author types on. */
  id: Id;
  /** When it was made; for notes, the session's last save. */
  at: Date;
  authorId: Id;
  mine: boolean;
  /** The device it was made on: only on the user's own entries, and not for changes the server made. */
  deviceId: string | null;
  line: ActivityLine;
  flag: 'overridden' | 'completedTwice' | 'madeTwice' | null;
  /** On an overridden entry, the change that was kept (see `keptText`). */
  kept: { authorId: Id; mine: boolean; what: Text } | null;
  /**
   * What a notes session changed. `before`: '' when there were no notes, null when that isn't known.
   * `lost`: it was overridden, so `after` is the text to recover.
   */
  notes: { before: string | null; after: string; lost: boolean } | null;
}

/** Saves of the notes this far apart, or further, belong to different writing sessions. */
const SESSION_GAP_MS = 10 * 60_000;
/** The device in the clock values of changes the server makes. */
const SERVER_DEVICE = 'server';

/** The entries of a task's history (as `Replica.history` gives it), newest first. */
export function activityEntries(
  history: readonly HistoryEntry[],
  ctx: ActivityContext,
): ActivityEntry[] {
  const index = indexHistory(history);
  if (index === null) return [];
  const grouping = groupActions(history);
  const lines = lineContext(ctx);
  const hasEntry = (op: HistoryEntry): boolean =>
    !grouping.mainOf.has(op.opId) && !isOccurrence(op);
  const sessions = notesSessions(history.filter((op) => isNotes(op) && hasEntry(op)));

  const entries: ActivityEntry[] = [];
  for (const op of [...history].reverse()) {
    if (!hasEntry(op)) continue;
    const firstSave = isNotes(op) ? sessions.byLast.get(op.opId)?.[0] : op;
    if (firstSave === undefined) continue;
    const line = lineOf(op, index, lines, grouping.partsOf.get(op.opId) ?? []);
    if (line === null) continue;
    const shown = flagOf(op, index, grouping, sessions);
    // A conversion that reads as a removal has no flag, as removals never do, and none names it as kept.
    const hidden = [op, shown.kept].some(
      (change) =>
        change !== null &&
        isHiddenConversion(change, lines, grouping.partsOf.get(change.opId) ?? []),
    );
    const { flag, kept } = hidden ? { flag: null, kept: null } : shown;
    const mine = op.authorId === ctx.userId;
    const device = deviceOf(op.hlc);
    entries.push({
      id: firstSave.opId,
      at: hlcTime(op.hlc),
      authorId: op.authorId,
      mine,
      deviceId: mine && device !== SERVER_DEVICE ? device : null,
      line,
      flag,
      kept:
        kept === null
          ? null
          : {
              authorId: kept.authorId,
              mine: kept.authorId === ctx.userId,
              what: keptWhat(kept, lines),
            },
      notes: isNotes(op)
        ? {
            before: textBefore(firstSave, index),
            after: textOf(op),
            lost: flag === 'overridden',
          }
        : null,
    });
  }
  return entries;
}

const isNotes = (op: HistoryEntry): boolean => op.recordType === 'task' && fieldOf(op) === 'notes';
/** A recurring task's occurrence moves with its schedule, which has its own words. */
const isOccurrence = (op: HistoryEntry): boolean =>
  op.recordType === 'task' && fieldOf(op) === 'occurrence';

/**
 * Writing sessions: saves by one author on one device, each replacing the one before within 10
 * minutes. Each is its saves, oldest first.
 */
interface NotesSessions {
  byLast: ReadonlyMap<Id, readonly HistoryEntry[]>;
  /** By every save in them. */
  bySave: ReadonlyMap<Id, readonly HistoryEntry[]>;
}

/** The sessions of the notes' saves, given oldest first. */
function notesSessions(saves: readonly HistoryEntry[]): NotesSessions {
  const byLast = new Map<Id, HistoryEntry[]>();
  const bySave = new Map<Id, HistoryEntry[]>();
  const byId = new Map(saves.map((op) => [op.opId, op]));
  for (const save of saves) {
    const previous = byId.get(save.replaces ?? '');
    const session = previous === undefined ? undefined : byLast.get(previous.opId);
    const continues =
      previous !== undefined &&
      session !== undefined &&
      previous.authorId === save.authorId &&
      deviceOf(previous.hlc) === deviceOf(save.hlc) &&
      hlcTime(save.hlc).getTime() - hlcTime(previous.hlc).getTime() < SESSION_GAP_MS;
    if (continues) byLast.delete(previous.opId);
    const own = continues ? session : [];
    own.push(save);
    byLast.set(save.opId, own);
    bySave.set(save.opId, own);
  }
  return { byLast, bySave };
}

const textOf = (op: HistoryEntry): string => {
  const value = valueOf(op);
  return typeof value === 'string' ? value : '';
};

function textBefore({ replaces }: HistoryEntry, { byId }: HistoryIndex): string | null {
  if (replaces === null || replaces === undefined) return '';
  const replaced = byId.get(replaces);
  return replaced === undefined ? null : textOf(replaced);
}

/** The one flag an entry shows, and the change kept over it if it was overridden. */
function flagOf(
  main: HistoryEntry,
  { byId }: HistoryIndex,
  grouping: Grouping,
  sessions: NotesSessions,
): { flag: ActivityEntry['flag']; kept: HistoryEntry | null } {
  const { mainOf, partsOf } = grouping;
  const parts = partsOf.get(main.opId) ?? [];
  const own = decisive(main, parts);
  if (own?.flag?.kind === 'overridden') {
    return { flag: 'overridden', kept: byId.get(own.flag.kept) ?? null };
  }
  if (own?.flag?.kind === 'twice') {
    const { with: others } = own.flag;
    const leads = (id: Id): boolean => {
      const op = byId.get(id);
      return op !== undefined && leadsEntry(op, grouping, sessions);
    };
    if (others.some(leads)) {
      return { flag: isCompletion(own) ? 'completedTwice' : 'madeTwice', kept: null };
    }
    // The same text as one in the middle of another session. It was lost, unless that session came
    // back to it in the end.
    const middle = isNotes(own) ? byId.get(others[0] ?? '') : undefined;
    if (middle !== undefined) {
      const last = sessions.bySave.get(middle.opId)?.at(-1);
      const lost = last === undefined || textOf(last) !== textOf(own);
      return lost ? { flag: 'overridden', kept: middle } : { flag: null, kept: null };
    }
  }
  // A part's flag shows only when it lost to a change made on its own. Those of subtasks never do.
  for (const { recordType, flag } of parts) {
    if (recordType !== 'task' || flag?.kind !== 'overridden') continue;
    const kept = byId.get(flag.kept);
    if (kept !== undefined && !mainOf.has(kept.opId) && !isOccurrence(kept)) {
      return { flag: 'overridden', kept };
    }
  }
  return { flag: null, kept: null };
}

/**
 * The operation whose flag is its entry's own: the main one, except when completing a repeating
 * task forever, which its `completedAt` does. A later completion of one occurrence replaces the
 * outcome, but the task stays completed.
 */
function decisive(main: HistoryEntry, parts: readonly HistoryEntry[]): HistoryEntry | undefined {
  if (outcomeIn(main)?.result !== 'completedForever') return main;
  return parts.find((op) => fieldOf(op) === 'completedAt');
}

/**
 * Whether an entry's own flag is this operation's, so that another change made twice with it can be
 * seen beside it. The same date worked out by a completion, say, or a save in the middle of a notes
 * session, can't.
 */
function leadsEntry(
  op: HistoryEntry,
  { mainOf, partsOf }: Grouping,
  sessions: NotesSessions,
): boolean {
  if (isNotes(op)) return sessions.byLast.has(op.opId);
  const main = mainOf.get(op.opId) ?? op;
  return decisive(main, partsOf.get(main.opId) ?? []) === op;
}

const isCompletion = (op: HistoryEntry): boolean =>
  (fieldOf(op) === 'completedAt' && valueOf(op) !== null) || outcomeIn(op)?.result === 'completed';
