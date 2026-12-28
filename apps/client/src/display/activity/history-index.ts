import type { Id } from '@tdl/domain';
import type { HistoryEntry, JsonValue } from '@tdl/sync';

/** A task's history, with what its entries are looked up by. */
export interface HistoryIndex {
  taskId: Id;
  byId: ReadonlyMap<Id, HistoryEntry>;
  /** The list the task was created in; null if its creation isn't here. */
  createdIn: Id | null;
  /** Each link's two tasks. */
  links: ReadonlyMap<Id, { prerequisiteId: Id; postrequisiteId: Id }>;
  /** The tag of each tagging. */
  taggings: ReadonlyMap<Id, Id>;
  /** What a subtask was called once each of its operations was made, by operation. */
  subtaskTitles: ReadonlyMap<Id, string>;
}

/** The content field an operation sets; null for any other change. */
export const fieldOf = ({ change }: HistoryEntry): string | null =>
  'field' in change ? change.field : null;

/** The kind of change, for one that isn't to a content field. */
export const kindOf = ({ change }: HistoryEntry): string | null =>
  'kind' in change ? change.kind : null;

/** The value an operation gives its content field; undefined for any other change. */
export const valueOf = ({ change }: HistoryEntry): JsonValue | undefined =>
  'field' in change ? change.value : undefined;

/** Reads a task's history (as `Replica.history` gives it, oldest first); null if it has nothing of the task itself. */
export function indexHistory(history: readonly HistoryEntry[]): HistoryIndex | null {
  const taskId = history.find((op) => op.recordType === 'task')?.recordId;
  if (taskId === undefined) return null;
  const byId = new Map<Id, HistoryEntry>();
  const links = new Map<Id, { prerequisiteId: Id; postrequisiteId: Id }>();
  const taggings = new Map<Id, Id>();
  const titles = new Map<Id, string>();
  const subtaskTitles = new Map<Id, string>();
  /** The operations that created the subtasks. */
  const created = new Map<Id, HistoryEntry>();
  let createdIn: Id | null = null;
  for (const op of history) {
    const { opId, recordId, change } = op;
    byId.set(opId, op);
    if ('kind' in change) {
      if (change.kind === 'createTask') createdIn = change.listId;
      else if (change.kind === 'createLink') links.set(recordId, change);
      else if (change.kind === 'createTagging') taggings.set(recordId, change.tagId);
    }
    if (op.recordType !== 'subtask') continue;
    const title = fieldOf(op) === 'title' ? valueOf(op) : undefined;
    if (typeof title === 'string') {
      titles.set(recordId, title);
      // Its first title is written just after it's created, in the same action.
      const creation = created.get(recordId);
      if (creation?.action === op.action && creation.authorId === op.authorId) {
        subtaskTitles.set(creation.opId, title);
      }
    }
    if (kindOf(op) === 'createSubtask') created.set(recordId, op);
    subtaskTitles.set(opId, titles.get(recordId) ?? '');
  }
  return { taskId, byId, createdIn, links, taggings, subtaskTitles };
}
