import { validateField, type Id, type Outcome } from '@tdl/domain';
import type { HistoryEntry } from '@tdl/sync';
import { fieldOf, kindOf, valueOf } from './history-index.ts';

// Which operations of one user action make one entry: its main operation, and the parts that only
// make sense with it.

export interface Grouping {
  /** The main operation of each part. */
  mainOf: ReadonlyMap<Id, HistoryEntry>;
  /** Each main operation's parts, oldest first; ones without any aren't here. */
  partsOf: ReadonlyMap<Id, readonly HistoryEntry[]>;
}

/** What a recurring task's outcome records; null for any other operation, or a malformed one. */
export function outcomeIn(op: HistoryEntry): Outcome | null {
  if (op.recordType !== 'task' || fieldOf(op) !== 'outcome') return null;
  const valid = validateField('task', 'outcome', valueOf(op));
  return valid.ok ? (valid.value as Outcome | null) : null;
}

export function groupActions(history: readonly HistoryEntry[]): Grouping {
  const actions = new Map<string, HistoryEntry[]>();
  for (const op of history) {
    // By author too: the server doesn't check that an action's ID is its author's own.
    const key = `${op.authorId} ${op.action}`;
    const action = actions.get(key);
    if (action === undefined) actions.set(key, [op]);
    else action.push(op);
  }
  const mainOf = new Map<Id, HistoryEntry>();
  for (const ops of actions.values()) if (ops.length > 1) findParts(ops, mainOf);
  const partsOf = new Map<Id, HistoryEntry[]>();
  for (const op of history) {
    const main = mainOf.get(op.opId);
    if (main === undefined) continue;
    const parts = partsOf.get(main.opId);
    if (parts === undefined) partsOf.set(main.opId, [op]);
    else parts.push(op);
  }
  return { mainOf, partsOf };
}

const OUTCOME_PARTS: readonly (string | null)[] = ['completedAt', 'schedule', 'occurrence'];
const RULE_PARTS: readonly (string | null)[] = ['schedule', 'occurrence'];

/** Adds each part among the operations of one action, with its main operation, to `mainOf`. */
function findParts(ops: readonly HistoryEntry[], mainOf: Map<Id, HistoryEntry>): void {
  const absorb = (main: HistoryEntry, isPart: (op: HistoryEntry) => boolean): void => {
    for (const op of ops) {
      if (op !== main && !mainOf.has(op.opId) && isPart(op)) mainOf.set(op.opId, main);
    }
  };
  const ofTask = (op: HistoryEntry): boolean => op.recordType === 'task';

  const created = ops.find((op) => kindOf(op) === 'createTask');
  if (created !== undefined) {
    absorb(created, (op) => (ofTask(op) && fieldOf(op) !== null) || kindOf(op) === 'createTagging');
  }
  // The tags changed in one picker, which its entry names together.
  const tagged = ops.find((op) => op.recordType === 'tagging' && !mainOf.has(op.opId));
  if (tagged !== undefined) absorb(tagged, (op) => op.recordType === 'tagging');
  const outcome = ops.find((op) => !mainOf.has(op.opId) && outcomeIn(op) !== null);
  if (outcome !== undefined) {
    absorb(
      outcome,
      (op) =>
        (ofTask(op) && OUTCOME_PARTS.includes(fieldOf(op))) ||
        (op.recordType === 'subtask' && fieldOf(op) === 'checked' && valueOf(op) === false),
    );
  }
  const rule = ops.find(
    (op) =>
      ofTask(op) && fieldOf(op) === 'recurrence' && valueOf(op) !== null && !mainOf.has(op.opId),
  );
  if (rule !== undefined) absorb(rule, (op) => ofTask(op) && RULE_PARTS.includes(fieldOf(op)));

  for (const main of ops) {
    const sameRecord = (op: HistoryEntry): boolean => op.recordId === main.recordId;
    if (main.recordType === 'subtask' && fieldOf(main) === 'convertedTo') {
      const link = ops.find(
        ({ change }) =>
          'kind' in change &&
          change.kind === 'createLink' &&
          (change.prerequisiteId === valueOf(main) || change.postrequisiteId === valueOf(main)),
      );
      absorb(
        main,
        (op) =>
          (sameRecord(op) && kindOf(op) === 'removeSubtask') || op.recordId === link?.recordId,
      );
    } else if (kindOf(main) === 'createSubtask') {
      absorb(
        main,
        (op) => sameRecord(op) && (fieldOf(op) === 'title' || fieldOf(op) === 'position'),
      );
    } else if (kindOf(main) === 'createLink') {
      absorb(main, (op) => sameRecord(op) && (fieldOf(op) === 'kind' || fieldOf(op) === 'reason'));
    }
  }

  // A move writes its neighbours' new keys first, when it needs any, then the moved subtask's.
  const isPosition = (op: HistoryEntry): boolean =>
    op.recordType === 'subtask' && fieldOf(op) === 'position';
  const moved = ops.findLast((op) => isPosition(op) && !mainOf.has(op.opId));
  if (moved !== undefined) absorb(moved, isPosition);
}
