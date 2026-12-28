// Permanent deletion (docs/features/tasks/delete-task.md, docs/features/organization/lists.md): by
// hand, through an accepted `deletePermanently`, and by the purge 30 days after an item was trashed.
import { audienceOf, TRASH_DAYS, trashMarkAudienceOf, type Id, type RecordKey } from '@tdl/domain';
import { and, eq, inArray, isNull, lte, or, type SQL } from 'drizzle-orm';
import { feed, grants, invitations, links, lists, operations, subtasks, taggings, tasks } from '../db/schema.ts';
import { collect } from './access-loader.ts';
import { lockFeedWrites, type Tx } from './apply.ts';
import type { FeedTransaction } from './feed-transaction.ts';
import { insertFeed, linksTouching, subtasksOf, taggingsOf } from './visibility.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Permanently deletes a task, or a list with every task in it. Current state goes: the records,
 * the tasks' subtasks and taggings (the tags stay), links touching the tasks, and grants and
 * invitations on any of them. On the server, the records', their subtasks' and taggings' (removed
 * ones too) and those grants' operations go, with every feed row that named one of them; a link's
 * operations stay while its other end survives, so that task keeps them in its history, and go once neither end is left. Everyone who could see
 * a grant gets a `forget` for it, and everyone who could see a task or the list gets a `purge` for
 * it, so their devices drop them too.
 * Call it inside a `FeedTransaction`, so they are told once it commits.
 */
export async function purgeRecord(tx: Tx, record: { type: 'task' | 'list'; id: Id }): Promise<void> {
  await lockFeedWrites(tx);
  const listIds = record.type === 'list' ? [record.id] : [];
  const taskIds =
    record.type === 'task' ? [record.id] : (await tx.select({ id: tasks.id }).from(tasks).where(eq(tasks.listId, record.id))).map((t) => t.id);
  // Who could see what, from before anything is deleted.
  const access = await collect(tx, { listIds, taskIds });
  const subtaskIds = (await subtasksOf(tx, taskIds)).map((s) => s.id);
  const taggingIds = (await taggingsOf(tx, taskIds)).map((t) => t.id);
  // Only grants on the purged records: a task's access data also holds its list's grants.
  const purgedGrants = access.grants.filter((g) => (g.target.kind === 'list' ? listIds : taskIds).includes(g.target.id));
  const grantIds = purgedGrants.map((g) => g.id);
  const audience = (key: RecordKey): Id[] => [...audienceOf(access, [], key)];
  // A link's operations stay while its other end survives, for that task's history; once neither end does, they go.
  const linkIds = await orphanedLinks(tx, taskIds);

  const purgedOperations = or(
    ...recordsWhere('list', listIds),
    ...recordsWhere('task', taskIds),
    ...recordsWhere('subtask', subtaskIds),
    ...recordsWhere('tagging', taggingIds),
    ...recordsWhere('grant', grantIds),
    ...recordsWhere('link', linkIds),
  );
  if (purgedOperations !== undefined) {
    const deleted = await tx.delete(operations).where(purgedOperations).returning({ seq: operations.seq });
    const seqs = deleted.map((op) => op.seq);
    for (let start = 0; start < seqs.length; start += CHUNK) await tx.delete(feed).where(inArray(feed.opSeq, seqs.slice(start, start + CHUNK)));
  }
  if (taskIds.length > 0) {
    await tx.delete(links).where(or(inArray(links.prerequisiteId, taskIds), inArray(links.postrequisiteId, taskIds)));
    await tx.delete(subtasks).where(inArray(subtasks.taskId, taskIds));
    await tx.delete(taggings).where(inArray(taggings.taskId, taskIds));
  }
  if (grantIds.length > 0) await tx.delete(grants).where(inArray(grants.id, grantIds));
  const invited = [...targetsWhere('list', listIds), ...targetsWhere('task', taskIds)];
  if (invited.length > 0) await tx.delete(invitations).where(or(...invited));
  if (taskIds.length > 0) await tx.delete(tasks).where(inArray(tasks.id, taskIds));
  if (listIds.length > 0) await tx.delete(lists).where(inArray(lists.id, listIds));

  // What refers to a record goes before it: grants, then tasks, then the list.
  await insertFeed(tx, [
    ...grantIds.flatMap((id) => audience({ type: 'grant', id }).map((userId) => ({ userId, kind: 'forget', opSeq: null, recordType: 'grant', recordId: id }))),
    ...taskIds.flatMap((id) => audience({ type: 'task', id }).map((userId) => ({ userId, kind: 'purge', opSeq: null, recordType: 'task', recordId: id }))),
    // Whoever holds the list's trash marks (a task's grantee among them) drops them too.
    ...listIds.flatMap((id) => [...trashMarkAudienceOf(access, id)].map((userId) => ({ userId, kind: 'purge', opSeq: null, recordType: 'list', recordId: id }))),
  ]);
}

/**
 * Permanently deletes everything trashed at least 30 days (of 24 hours) before `now`, in one feed
 * transaction: lists first (with their tasks), then tasks trashed on their own in a list that isn't
 * trashed (a task in a trashed list waits for its list). Returns how many
 * items it purged, counting a list as one.
 */
export function purgeExpired(feedTransaction: FeedTransaction, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - TRASH_DAYS * DAY_MS);
  return feedTransaction(async (tx) => {
    const expiredLists = await tx.select({ id: lists.id }).from(lists).where(lte(lists.trashedAt, cutoff));
    for (const { id } of expiredLists) await purgeRecord(tx, { type: 'list', id });
    // After the lists, so a task that went with its list isn't counted again.
    // A task in a trashed list goes with its list, as a by-hand deletion would.
    const expiredTasks = await tx
      .select({ id: tasks.id })
      .from(tasks)
      .innerJoin(lists, eq(lists.id, tasks.listId))
      .where(and(lte(tasks.trashedAt, cutoff), isNull(lists.trashedAt)));
    for (const { id } of expiredTasks) await purgeRecord(tx, { type: 'task', id });
    return expiredLists.length + expiredTasks.length;
  });
}

/**
 * Every link ever made with an end in `taskIds` (removed ones too) whose other end is also being
 * purged, or no longer exists (purged earlier). Read before the tasks are deleted.
 */
async function orphanedLinks(tx: Tx, taskIds: Id[]): Promise<Id[]> {
  const purging = new Set(taskIds);
  const touching = await linksTouching(tx, taskIds);
  const otherEnds = [...new Set(touching.flatMap((l) => [l.prerequisiteId, l.postrequisiteId]).filter((id) => !purging.has(id)))];
  const surviving = new Set<Id>();
  for (const chunk of chunks(otherEnds)) {
    for (const row of await tx.select({ id: tasks.id }).from(tasks).where(inArray(tasks.id, chunk))) surviving.add(row.id);
  }
  return [...new Set(touching.filter((l) => !surviving.has(l.prerequisiteId) && !surviving.has(l.postrequisiteId)).map((l) => l.id))];
}

// Keeps each statement well under Postgres's limit on bound parameters.
const CHUNK = 1000;

/** Operations on records of `type` with these IDs, in chunks. Matches type and ID together: IDs can collide across types. */
function recordsWhere(type: RecordKey['type'], ids: Id[]): SQL[] {
  return chunks(ids).flatMap((chunk) => and(eq(operations.recordType, type), inArray(operations.recordId, chunk)) ?? []);
}

/** Invitations to targets of `kind` with these IDs, in chunks. */
function targetsWhere(kind: 'list' | 'task', ids: Id[]): SQL[] {
  return chunks(ids).flatMap((chunk) => and(eq(invitations.targetKind, kind), inArray(invitations.targetId, chunk)) ?? []);
}

function chunks<T>(items: T[]): T[][] {
  const out: T[][] = [];
  for (let start = 0; start < items.length; start += CHUNK) out.push(items.slice(start, start + CHUNK));
  return out;
}
