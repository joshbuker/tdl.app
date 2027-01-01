import { newId, type Id } from '@tdl/domain';
import type { ContentChange, JsonValue, MetaChange, Operation, RecordRef } from '@tdl/sync';

// Turns tasks, lists and links into the operations another device would have made of them. It imports
// neither Playwright nor the server, so that a server in memory can use it too.

/** One change of a record: to what it is (`meta`), or to a field of it (`content`). */
export interface Change {
  record: RecordRef;
  meta?: MetaChange;
  content?: ContentChange;
}

/** The changes that give a record these fields. */
export const contentOf = (record: RecordRef, fields: Record<string, unknown>): Change[] =>
  Object.entries(fields).map(([field, value]) => ({
    record,
    content: { field, value: value as JsonValue, replaces: null },
  }));

/** The changes that make a new record with these fields, and its ID. */
export function creationOf(
  type: RecordRef['type'],
  meta: MetaChange,
  fields: Record<string, unknown> = {},
): { id: Id; changes: Change[] } {
  const record = { type, id: newId() };
  return { id: record.id, changes: [{ record, meta }, ...contentOf(record, fields)] };
}

/** A task for `taskChanges`. */
export interface ServerTask {
  title: string;
  /** The title of its list, which is made with it; by default the user's default list. */
  list?: string;
  /** The titles of its required prerequisites, which come before it in the array. */
  after?: string[];
  /** Its other fields, such as `{ deadline: '2099-01-09' }`. */
  fields?: Record<string, unknown>;
}

/** The changes that make the tasks, in this order, with their lists and the links between them. */
export function taskChanges(
  tasks: readonly ServerTask[],
  defaultListId: Id,
): { changes: Change[]; idOf: (title: string) => Id } {
  const changes: Change[] = [];
  const create = (...record: Parameters<typeof creationOf>): Id => {
    const { id, changes: made } = creationOf(...record);
    changes.push(...made);
    return id;
  };
  const lists = new Map<string, Id>();
  const ids = new Map<string, Id>();
  const idOf = (title: string): Id => {
    const id = ids.get(title);
    if (id === undefined) throw new Error(`No task ${title}`);
    return id;
  };
  for (const { title, list, after = [], fields } of tasks) {
    let listId = defaultListId;
    if (list !== undefined) {
      listId = lists.get(list) ?? create('list', { kind: 'createList' }, { title: list });
      lists.set(list, listId);
    }
    const id = create('task', { kind: 'createTask', listId }, { title, ...fields });
    ids.set(title, id);
    for (const prerequisite of after) {
      create('link', {
        kind: 'createLink',
        prerequisiteId: idOf(prerequisite),
        postrequisiteId: id,
      });
    }
  }
  return { changes, idOf };
}

/** How many operations have been made: the counter in their dates, so that no two have the same. */
let count = 0;

/**
 * The changes as the operations of one action of another device, dated `now` (ms). They keep their
 * order, and come after those of earlier calls with the same `now`, such as a test's fixed clock.
 */
export function operationsOf(changes: readonly Change[], now: number): Operation[] {
  const action = crypto.randomUUID();
  return changes.map(({ record, meta = null, content = null }) => ({
    id: crypto.randomUUID(),
    action,
    hlc: `${String(now).padStart(15, '0')}:${String(count++).padStart(6, '0')}:e2e-device`,
    record,
    meta,
    content,
  }));
}
