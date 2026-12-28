import { audienceOf, trashMarkChange, visibilityChange, visibleRecords, type AccessData, type Id, type RecordKey } from '@tdl/domain';
import type { Operation } from '@tdl/sync';
import { and, asc, eq, inArray, lt, or, sql } from 'drizzle-orm';
import { feed, grants, operations, tasks } from '../db/schema.ts';
import type { LinkEnds, SubtaskRef, TaggingRef, TagRef } from './access-loader.ts';
import type { Tx } from './apply.ts';

/**
 * The records a visibility-changing operation can affect: the moved task, or the granted list's
 * tasks (for a task grant, every task of its list), every link touching them (removed ones too, found through `createLink` metadata), the tasks at
 * the links' other ends, every subtask of those tasks (removed ones too, found through
 * `createSubtask` metadata), every tagging of those tasks (removed ones too, found through
 * `createTagging` metadata) with its tag, and through `collect`, their lists and every grant on them.
 */
export interface VisibilityScope {
  listIds: Id[];
  taskIds: Id[];
  links: LinkEnds[];
  subtasks: SubtaskRef[];
  taggings: TaggingRef[];
  /** The tags of those taggings, deleted ones too. */
  tags: TagRef[];
  /** The conversions of those subtasks, and into the tasks `op` is about. Both of their tasks are in `taskIds`. */
  conversions: Conversion[];
}

/** An operation that says a subtask became a task (its content field `convertedTo`). */
export interface Conversion {
  seq: number;
  authorId: Id;
  subtaskId: Id;
  /** The task it became. */
  taskId: Id;
}

/** The scope of `op` if it can change who sees which records (`moveTask`, `grant`, `revokeGrant`); null otherwise. Load it before applying `op`. */
export async function loadVisibilityScope(tx: Tx, op: Operation): Promise<VisibilityScope | null> {
  const meta = op.meta;
  let target: { listIds: Id[]; taskIds: Id[] };
  if (meta?.kind === 'moveTask') {
    const [task] = await tx.select({ listId: tasks.listId }).from(tasks).where(eq(tasks.id, op.record.id));
    target = { listIds: task === undefined ? [meta.listId] : [task.listId, meta.listId], taskIds: [op.record.id] };
  } else if (meta?.kind === 'grant' || meta?.kind === 'revokeGrant') {
    const [stored] = await tx.select({ kind: grants.targetKind, id: grants.targetId }).from(grants).where(eq(grants.id, op.record.id));
    const grantTarget = meta.kind === 'grant' ? meta.target : stored;
    if (grantTarget === undefined) return null;
    if (grantTarget.kind === 'list') {
      const listTasks = await tx.select({ id: tasks.id }).from(tasks).where(eq(tasks.listId, grantTarget.id));
      target = { listIds: [grantTarget.id], taskIds: listTasks.map((t) => t.id) };
    } else {
      // The list's other tasks too: the grantee may see another of them, which keeps the list's
      // trash marks on their device (see `trashMarkChange`).
      const [task] = await tx.select({ listId: tasks.listId }).from(tasks).where(eq(tasks.id, grantTarget.id));
      const listTasks = task === undefined ? [] : await tx.select({ id: tasks.id }).from(tasks).where(eq(tasks.listId, task.listId));
      target = { listIds: [], taskIds: [...new Set([grantTarget.id, ...listTasks.map((t) => t.id)])] };
    }
  } else {
    return null;
  }

  const links = await linksTouching(tx, target.taskIds);
  const ends = links.flatMap((l) => [l.prerequisiteId, l.postrequisiteId]);
  // A subtask that became one of these tasks can belong to a task elsewhere: whoever gains the new one is told then.
  const into = await conversionsWhere(tx, 'taskId', target.taskIds);
  const parents = await parentTasks(tx, into.map((c) => c.subtaskId));
  const taskIds = [...new Set([...target.taskIds, ...ends, ...parents])];
  const scopeSubtasks = await subtasksOf(tx, taskIds);
  const conversions = await conversionsWhere(tx, 'subtaskId', scopeSubtasks.map((s) => s.id));
  const scopeTaggings = await taggingsOf(tx, taskIds);
  const scopeTags = await tagsOf(tx, scopeTaggings);
  return {
    listIds: target.listIds,
    // The tasks they became, so the access data says who sees those.
    taskIds: [...new Set([...taskIds, ...conversions.map((c) => c.taskId)])],
    links,
    subtasks: scopeSubtasks,
    taggings: scopeTaggings,
    tags: scopeTags,
    conversions,
  };
}

/** The users whose view `op` can change: a moved task's audiences before and after, or a grant's grantee. */
export function affectedUsers(op: Operation, before: AccessData, after: AccessData, links: readonly LinkEnds[]): Id[] {
  switch (op.meta?.kind) {
    case 'moveTask': {
      const moved = { type: 'task', id: op.record.id } as const;
      return [...new Set([...audienceOf(before, links, moved), ...audienceOf(after, links, moved)])];
    }
    case 'grant':
      return [op.meta.userId];
    case 'revokeGrant': {
      const grant = before.grants.find((g) => g.id === op.record.id);
      return grant === undefined ? [] : [grant.userId];
    }
    default:
      return [];
  }
}

export interface VisibilityChange {
  /** The operation's sequence number; only earlier operations are history. */
  seq: number;
  links: readonly LinkEnds[];
  conversions: readonly Conversion[];
  affected: readonly Id[];
}

/**
 * Appends to each affected user's feed the earlier operations of records they gained, in `seq`
 * order, then `forget` rows for records they lost, in forget order. A subtask's conversion is among
 * them only for those who see the task it became, so it also comes when they gain that task. A grant's own record is left
 * out: the `grant` or `revokeGrant` itself, fanned out next, tells the grantee. Then the trash
 * marks of lists they now hold marks for alone (see `trashMarkChange`): `forget` rows for those
 * they lost, and the earlier `trash` and `restore` of those they gained, after any `forget` of the
 * list itself, which would drop them.
 */
export async function applyVisibilityChange(tx: Tx, op: Operation, before: AccessData, after: AccessData, change: VisibilityChange): Promise<void> {
  const isOther = (record: RecordKey) => !(op.record.type === 'grant' && record.id === op.record.id);
  for (const userId of change.affected) {
    const { gained, lost } = visibilityChange(before, after, change.links, userId);
    const history = await historyOf(tx, gained.filter(isOther), change.seq);
    const { told, hidden } = conversionsFor(userId, after, change, new Set(gained.map((r) => `${r.type}:${r.id}`)));
    const earlier = [
      ...history.filter((h) => !hidden.has(h.seq)),
      ...told.map((c) => ({ seq: c.seq, recordType: 'subtask', recordId: c.subtaskId })),
    ].sort((a, b) => a.seq - b.seq);
    const marks = trashMarkChange(before, after, userId);
    const markHistory = await trashMarksOf(tx, marks.gained, change.seq);
    await insertFeed(tx, [
      ...earlier.map((h) => ({ userId, kind: 'op', opSeq: h.seq, recordType: h.recordType, recordId: h.recordId })),
      ...lost.filter(isOther).map((r) => ({ userId, kind: 'forget', opSeq: null, recordType: r.type, recordId: r.id })),
      ...marks.lost.map((id) => ({ userId, kind: 'forget', opSeq: null, recordType: 'list', recordId: id })),
      ...markHistory.map((h) => ({ userId, kind: 'op', opSeq: h.seq, recordType: 'list', recordId: h.recordId })),
    ]);
  }
}

/**
 * Which conversions a visibility change sends a user. `hidden`: the task the subtask became is one
 * they can't see, so nothing may tell them of it, not even its ID (its author knows it already).
 * `told`: they gained that task, and could already see the subtask, whose history isn't sent again.
 */
function conversionsFor(userId: Id, after: AccessData, change: VisibilityChange, gained: ReadonlySet<string>): { told: Conversion[]; hidden: Set<number> } {
  if (change.conversions.length === 0) return { told: [], hidden: new Set() };
  const visible = visibleRecords(after, change.links, userId);
  return {
    told: change.conversions.filter((c) => gained.has(`task:${c.taskId}`) && visible.subtasks.has(c.subtaskId) && !gained.has(`subtask:${c.subtaskId}`)),
    hidden: new Set(change.conversions.filter((c) => c.authorId !== userId && !visible.tasks.has(c.taskId)).map((c) => c.seq)),
  };
}

/** The lists' `trash` and `restore` operations before `seq`, in `seq` order. */
async function trashMarksOf(tx: Tx, listIds: Id[], seq: number) {
  if (listIds.length === 0) return [];
  return tx
    .select({ seq: operations.seq, recordId: operations.recordId })
    .from(operations)
    .where(
      and(
        eq(operations.recordType, 'list'),
        inArray(operations.recordId, listIds),
        sql`${operations.meta}->>'kind' in ('trash', 'restore')`,
        lt(operations.seq, seq),
      ),
    )
    .orderBy(asc(operations.seq));
}

/** The records' operations before `seq`, in `seq` order. Matches type and ID together: IDs can collide across types (a settings record's ID is its user's ID). */
async function historyOf(tx: Tx, records: RecordKey[], seq: number) {
  const idsByType = new Map<RecordKey['type'], Id[]>();
  for (const { type, id } of records) {
    const ids = idsByType.get(type);
    if (ids === undefined) idsByType.set(type, [id]);
    else ids.push(id);
  }
  const history: { seq: number; recordType: string; recordId: Id }[] = [];
  for (const [type, ids] of idsByType) {
    for (let start = 0; start < ids.length; start += CHUNK) {
      const rows = await tx
        .select({ seq: operations.seq, recordType: operations.recordType, recordId: operations.recordId })
        .from(operations)
        .where(and(eq(operations.recordType, type), inArray(operations.recordId, ids.slice(start, start + CHUNK)), lt(operations.seq, seq)));
      for (const row of rows) history.push(row);
    }
  }
  return history.sort((a, b) => a.seq - b.seq);
}

/** Every link ever made with one end in `taskIds`, removed ones included. Reads only `createLink` metadata. */
export async function linksTouching(tx: Tx, taskIds: Id[]): Promise<LinkEnds[]> {
  if (taskIds.length === 0) return [];
  const prerequisite = sql<string>`${operations.meta}->>'prerequisiteId'`;
  const postrequisite = sql<string>`${operations.meta}->>'postrequisiteId'`;
  return tx
    .select({ id: operations.recordId, prerequisiteId: prerequisite, postrequisiteId: postrequisite })
    .from(operations)
    .where(and(sql`${operations.meta}->>'kind' = 'createLink'`, or(inArray(prerequisite, taskIds), inArray(postrequisite, taskIds))));
}

/** Every subtask ever made on one of `taskIds`, removed ones included. Reads only `createSubtask` metadata. */
export async function subtasksOf(tx: Tx, taskIds: Id[]): Promise<SubtaskRef[]> {
  if (taskIds.length === 0) return [];
  const taskId = sql<string>`${operations.meta}->>'taskId'`;
  return tx
    .select({ id: operations.recordId, taskId })
    .from(operations)
    .where(and(sql`${operations.meta}->>'kind' = 'createSubtask'`, inArray(taskId, taskIds)));
}

/** Every tagging ever made on one of `taskIds`, removed ones and those of deleted tags included. Reads only `createTagging` metadata. */
export async function taggingsOf(tx: Tx, taskIds: Id[]): Promise<TaggingRef[]> {
  if (taskIds.length === 0) return [];
  const taskId = sql<string>`${operations.meta}->>'taskId'`;
  return tx
    .select({ id: operations.recordId, taskId, tagId: sql<string>`${operations.meta}->>'tagId'` })
    .from(operations)
    .where(and(eq(operations.recordType, 'tagging'), sql`${operations.meta}->>'kind' = 'createTagging'`, inArray(taskId, taskIds)));
}

/** The tags of these taggings. A deleted tag has no row, so every tag's owner is read from the author of its `createTag`. */
async function tagsOf(tx: Tx, of: readonly TaggingRef[]): Promise<TagRef[]> {
  const tagIds = [...new Set(of.map((t) => t.tagId))];
  const found: TagRef[] = [];
  for (let start = 0; start < tagIds.length; start += CHUNK) {
    const rows = await tx
      .select({ id: operations.recordId, ownerId: operations.authorId })
      .from(operations)
      .where(and(eq(operations.recordType, 'tag'), inArray(operations.recordId, tagIds.slice(start, start + CHUNK)), sql`${operations.meta}->>'kind' = 'createTag'`));
    for (const row of rows) found.push(row);
  }
  return found;
}

/** The task each of these subtasks was made on, removed subtasks included. */
async function parentTasks(tx: Tx, subtaskIds: Id[]): Promise<Id[]> {
  if (subtaskIds.length === 0) return [];
  const rows = await tx
    .select({ taskId: sql<string>`${operations.meta}->>'taskId'` })
    .from(operations)
    .where(and(eq(operations.recordType, 'subtask'), inArray(operations.recordId, subtaskIds), sql`${operations.meta}->>'kind' = 'createSubtask'`));
  return rows.map((r) => r.taskId);
}

/** The conversions of these subtasks, or into these tasks. */
async function conversionsWhere(tx: Tx, by: 'subtaskId' | 'taskId', ids: Id[]): Promise<Conversion[]> {
  if (ids.length === 0) return [];
  const taskId = sql<string>`${operations.content}->>'value'`;
  return tx
    .select({ seq: operations.seq, authorId: operations.authorId, subtaskId: operations.recordId, taskId })
    .from(operations)
    .where(
      and(
        eq(operations.recordType, 'subtask'),
        sql`${operations.content}->>'field' = 'convertedTo'`,
        by === 'taskId' ? inArray(taskId, ids) : inArray(operations.recordId, ids),
      ),
    );
}

type FeedRow = typeof feed.$inferInsert;

// Keeps each statement well under Postgres's limit on bound parameters.
const CHUNK = 1000;

/** Appends rows to the feed in the given order. */
export async function insertFeed(tx: Tx, rows: FeedRow[]): Promise<void> {
  for (let start = 0; start < rows.length; start += CHUNK) await tx.insert(feed).values(rows.slice(start, start + CHUNK));
}
