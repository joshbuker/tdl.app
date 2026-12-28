import { audienceOf, newId, trashMarkAudienceOf, type AccessData, type Id } from '@tdl/domain';
import { compareHlc, createClock, operationSchema, type Operation } from '@tdl/sync';
import { eq, sql } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { grants, links, lists, operations, subtasks, taggings, tags, tasks } from '../db/schema.ts';
import { collect, loadAccess, type LoadedAccess } from './access-loader.ts';
import { purgeRecord } from './purge.ts';
import { affectedUsers, applyVisibilityChange, insertFeed, loadVisibilityScope } from './visibility.ts';

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/** Who an operation is applied for: its author, and the session it came from (none for server-made operations). */
export interface Actor {
  userId: Id;
  sessionId: Id | null;
}

/**
 * Feed (and operation) IDs come from sequences: taken at insert, visible only at commit. If a later
 * transaction committed a higher ID first, a pull in between would return it, and the device's
 * cursor would pass the lower ID for good. So every transaction that writes operations or the feed
 * takes this transaction-scoped lock before its first insert: writers run one at a time, and IDs
 * commit in the order they were taken.
 */
export const FEED_WRITE_LOCK = 0x7464_6c66; // "tdlf"

export async function lockFeedWrites(tx: Tx): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(${FEED_WRITE_LOCK})`);
}

// One clock per server process; server-made operations take their HLC from it (node ID `server`).
const serverClock = createClock('server', () => Date.now());

/**
 * Stores an authorized, validated operation, updates current state and fans it out to its
 * audience's feeds. Returns the operation's sequence number. The single entry point for every
 * accepted operation, server-made or pushed. `loaded` is the access data already loaded for
 * authorization, if any. Call it only inside a `FeedTransaction`, which notifies the feeds'
 * owners once it commits.
 */
export async function applyOperation(tx: Tx, op: Operation, actor: Actor, now: () => number, loaded?: LoadedAccess): Promise<number> {
  // Before anything is inserted. A transaction already holding it (see feed-transaction.ts) does not block.
  await lockFeedWrites(tx);
  const before = loaded ?? (await loadAccess(tx, op));
  const scope = await loadVisibilityScope(tx, op);
  const scopeBefore = scope === null ? null : await collect(tx, scope);
  const moved = await updateCurrentState(tx, op, actor);

  const [stored] = await tx
    .insert(operations)
    .values({
      id: op.id,
      action: op.action,
      hlc: op.hlc,
      recordType: op.record.type,
      recordId: op.record.id,
      meta: op.meta,
      content: op.content,
      authorId: actor.userId,
      sessionId: actor.sessionId,
      receivedAt: new Date(now()),
    })
    .returning({ seq: operations.seq });
  if (stored === undefined) throw new Error('operation not stored');

  // Permanent deletion deletes this operation too, with the record's others; its `purge` rows tell the audience.
  if (op.meta?.kind === 'deletePermanently' && (op.record.type === 'task' || op.record.type === 'list')) {
    await purgeRecord(tx, { type: op.record.type, id: op.record.id });
    return stored.seq;
  }

  if (scope !== null && scopeBefore !== null) {
    const scopeAfter = await collect(tx, scope);
    const affected = affectedUsers(op, scopeBefore, scopeAfter, scope.links);
    await applyVisibilityChange(tx, op, scopeBefore, scopeAfter, { seq: stored.seq, links: scope.links, conversions: scope.conversions, affected });
  }

  const after = afterState(before, op, actor.userId, moved);
  // Settings are private to their user; the other kinds are shared, so their audience comes from access.
  // A list's trash and restore also reach whoever sees one of its tasks, so it's in their Trash too.
  const audience =
    op.record.type === 'settings'
      ? new Set([op.record.id])
      : op.record.type === 'list' && (op.meta?.kind === 'trash' || op.meta?.kind === 'restore')
        ? trashMarkAudienceOf(after.access, op.record.id)
        : await withoutHiddenConversion(tx, op, actor.userId, audienceOf(after.access, after.links, { type: op.record.type, id: op.record.id }));
  await insertFeed(
    tx,
    [...audience].map((userId) => ({ userId, kind: 'op', opSeq: stored.seq, recordType: op.record.type, recordId: op.record.id })),
  );
  return stored.seq;
}

/**
 * The audience of a subtask's operation, less those who can't see the task it says the subtask
 * became: nothing may tell them that task exists. Its author stays. Whoever gains the task later is
 * sent the operation then (see `applyVisibilityChange`).
 */
async function withoutHiddenConversion(tx: Tx, op: Operation, authorId: Id, audience: Set<Id>): Promise<Set<Id>> {
  if (op.record.type !== 'subtask' || op.content?.field !== 'convertedTo' || typeof op.content.value !== 'string') return audience;
  const taskId = op.content.value;
  const seesTask = audienceOf(await collect(tx, { taskIds: [taskId] }), [], { type: 'task', id: taskId });
  return new Set([...audience].filter((userId) => userId === authorId || seesTask.has(userId)));
}

/** A server-made operation, before `writeServerOps` stamps it. */
export type ServerOperation = Omit<Operation, 'hlc' | 'action'>;

/** Stamps server-made operations with the server clock, and one action for them all, then applies each one, authored by `actorId`. Returns their sequence numbers. */
export async function writeServerOps(tx: Tx, actorId: Id, ops: ServerOperation[], now: () => number): Promise<number[]> {
  const seqs: number[] = [];
  const action = newId();
  for (const op of ops) {
    const stamped = operationSchema.parse({ ...op, action, hlc: serverClock.tick() });
    seqs.push(await applyOperation(tx, stamped, { userId: actorId, sessionId: null }, now));
  }
  return seqs;
}

// Updates the metadata tables, and returns whether `op` is a move that took effect. Content is never
// stored here, except `editorsCanShare`, which authorization needs.
async function updateCurrentState(tx: Tx, op: Operation, actor: Actor): Promise<boolean> {
  const id = op.record.id;
  const meta = op.meta;
  switch (meta?.kind) {
    case 'createList':
      await tx.insert(lists).values({ id, ownerId: actor.userId });
      return false;
    case 'createTask':
      await tx.insert(tasks).values({ id, listId: meta.listId, listHlc: op.hlc });
      return false;
    case 'moveTask':
      return moveTask(tx, op, meta.listId);
    case 'createLink':
      // A link between the same two tasks in the same direction violates the pair's unique index;
      // the caller turns that into `duplicate-link`.
      await tx.insert(links).values({ id, prerequisiteId: meta.prerequisiteId, postrequisiteId: meta.postrequisiteId });
      return false;
    case 'removeLink':
      await tx.delete(links).where(eq(links.id, id));
      return false;
    case 'createSubtask':
      await tx.insert(subtasks).values({ id, taskId: meta.taskId });
      return false;
    case 'removeSubtask':
      await tx.delete(subtasks).where(eq(subtasks.id, id));
      return false;
    case 'grant':
      await tx.insert(grants).values({ id, userId: meta.userId, targetKind: meta.target.kind, targetId: meta.target.id, role: meta.role });
      return false;
    case 'revokeGrant':
      await tx.delete(grants).where(eq(grants.id, id));
      return false;
    case 'createTag':
      await tx.insert(tags).values({ id, ownerId: actor.userId });
      return false;
    case 'deleteTag':
      // Its taggings go with it, by the foreign key.
      await tx.delete(tags).where(eq(tags.id, id));
      return false;
    case 'createTagging':
      await tx.insert(taggings).values({ id, taskId: meta.taskId, tagId: meta.tagId });
      return false;
    case 'removeTagging':
      await tx.delete(taggings).where(eq(taggings.id, id));
      return false;
    case 'trash':
    case 'restore':
      await markTrash(tx, op, meta.kind, actor.userId);
      return false;
    // `applyOperation` purges the record once the operation is stored.
    case 'deletePermanently':
      return false;
    case undefined:
      if (op.record.type === 'list' && op.content?.field === 'editorsCanShare' && typeof op.content.value === 'boolean') {
        await setEditorsCanShare(tx, op, op.content.value);
      }
      return false;
  }
}

/**
 * Moves a task to a list, unless a later operation (by HLC) already set its list: devices apply
 * moves in HLC order, so an older one arriving late changes nothing. Returns whether it moved.
 */
async function moveTask(tx: Tx, op: Operation, listId: Id): Promise<boolean> {
  const [row] = await tx.select({ listHlc: tasks.listHlc }).from(tasks).where(eq(tasks.id, op.record.id));
  if (row === undefined || compareHlc(op.hlc, row.listHlc) <= 0) return false;
  await tx.update(tasks).set({ listId, listHlc: op.hlc }).where(eq(tasks.id, op.record.id));
  return true;
}

/**
 * Sets whether a list's editors may share it, unless a later operation (by HLC) already did: devices
 * apply edits in HLC order, so an older one arriving late must not change who may share here either.
 */
async function setEditorsCanShare(tx: Tx, op: Operation, editorsCanShare: boolean): Promise<void> {
  const [row] = await tx.select({ setHlc: lists.editorsCanShareHlc }).from(lists).where(eq(lists.id, op.record.id));
  if (row === undefined || (row.setHlc !== null && compareHlc(op.hlc, row.setHlc) <= 0)) return;
  await tx.update(lists).set({ editorsCanShare, editorsCanShareHlc: op.hlc }).where(eq(lists.id, op.record.id));
}

/**
 * Records a `trash` or `restore` on a task or list, unless a later one (by HLC) is already applied.
 * When and by whom are the operation's HLC clock time and author, as every device shows them.
 */
async function markTrash(tx: Tx, op: Operation, kind: 'trash' | 'restore', authorId: Id): Promise<void> {
  const table = op.record.type === 'list' ? lists : tasks;
  const [row] = await tx.select({ trashHlc: table.trashHlc }).from(table).where(eq(table.id, op.record.id));
  if (row === undefined || (row.trashHlc !== null && compareHlc(op.hlc, row.trashHlc) <= 0)) return;
  const trashed = kind === 'trash' ? { trashedAt: new Date(Number(op.hlc.slice(0, 15))), trashedBy: authorId } : { trashedAt: null, trashedBy: null };
  await tx.update(table).set({ ...trashed, trashHlc: op.hlc }).where(eq(table.id, op.record.id));
}

/**
 * The access data and links after `op`, for finding its audience. Removals keep the removed
 * record, so the people who could see it hear that it went. A move that didn't take effect
 * (`moved` is false) leaves the task where it was, so it reaches whoever sees the task now.
 */
function afterState(before: LoadedAccess, op: Operation, actorId: Id, moved: boolean): { access: AccessData; links: LoadedAccess['links'] } {
  const id = op.record.id;
  const meta = op.meta;
  const { access } = before;
  switch (meta?.kind) {
    case 'createList':
      return {
        access: { ...access, lists: new Map(access.lists).set(id, { id, ownerId: actorId, title: '', color: '', icon: '', editorsCanShare: false }) },
        links: before.links,
      };
    case 'createTask':
    case 'moveTask':
      if (meta.kind === 'moveTask' && !moved) return { access, links: before.links };
      return { access: { ...access, tasks: new Map(access.tasks).set(id, { id, listId: meta.listId }) }, links: before.links };
    case 'createLink':
      return { access, links: [...before.links, { id, prerequisiteId: meta.prerequisiteId, postrequisiteId: meta.postrequisiteId }] };
    case 'createSubtask':
      return { access: { ...access, subtasks: new Map(access.subtasks).set(id, { taskId: meta.taskId }) }, links: before.links };
    case 'createTag':
      return { access: { ...access, tags: new Map(access.tags).set(id, { ownerId: actorId }) }, links: before.links };
    case 'createTagging':
      return { access: { ...access, taggings: new Map(access.taggings).set(id, { taskId: meta.taskId, tagId: meta.tagId }) }, links: before.links };
    case 'grant':
      return { access: { ...access, grants: [...access.grants, { id, userId: meta.userId, target: meta.target, role: meta.role }] }, links: before.links };
    default:
      return { access, links: before.links };
  }
}
