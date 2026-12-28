import type { AccessData, Grant, Id, Link, List } from '@tdl/domain';
import type { Operation, RecordRef } from '@tdl/sync';
import { and, eq, inArray, or } from 'drizzle-orm';
import { grants, links, lists, operations, subtasks, taggings, tags, tasks, user } from '../db/schema.ts';
import type { Tx } from './apply.ts';

export type LinkEnds = Pick<Link, 'id' | 'prerequisiteId' | 'postrequisiteId'>;

/** A subtask and the task it belongs to. */
export interface SubtaskRef {
  id: Id;
  taskId: Id;
}

/** A tagging, with its task and its tag. */
export interface TaggingRef {
  id: Id;
  taskId: Id;
  tagId: Id;
}

/** A tag and its owner, who alone sees it. */
export interface TagRef {
  id: Id;
  ownerId: Id;
}

/** A task's or list's Trash columns: `trashedAt` is null when it isn't trashed. */
export interface TrashColumns {
  trashedAt: Date | null;
  trashedBy: Id | null;
  trashHlc: string | null;
}

/**
 * The server's own current state for the records an operation involves: the access data the
 * domain resolver needs, the links involved, and whether the operation's record already exists.
 * For a task or list operation, also the Trash columns of the task (if any) and of the list (the
 * record, or the task's list), and whether the list is its owner's default list. For a list's
 * `trash` or `restore`, also its tasks and their grants. Metadata only; content is never read.
 */
export interface LoadedAccess {
  access: AccessData;
  links: LinkEnds[];
  exists: boolean;
  isDefaultList: boolean;
  trash: { task: TrashColumns | null; list: TrashColumns | null };
}

const noTrash = { task: null, list: null };

const listTrashColumns = { trashedAt: lists.trashedAt, trashedBy: lists.trashedBy, trashHlc: lists.trashHlc };
const taskTrashColumns = { trashedAt: tasks.trashedAt, trashedBy: tasks.trashedBy, trashHlc: tasks.trashHlc };

/** Loads what authorizing and fanning out `op` needs. Never trusts the operation's claims about existing records. */
export async function loadAccess(tx: Tx, op: Operation): Promise<LoadedAccess> {
  const { type, id } = op.record;

  if (type === 'list') {
    // A list's trash and restore also go to whoever sees one of its tasks, so they need its tasks and their grants.
    const marks = op.meta?.kind === 'trash' || op.meta?.kind === 'restore';
    const taskIds = marks ? (await tx.select({ id: tasks.id }).from(tasks).where(eq(tasks.listId, id))).map((t) => t.id) : [];
    const access = await collect(tx, { listIds: [id], taskIds });
    const [list] = await tx.select(listTrashColumns).from(lists).where(eq(lists.id, id));
    const [owner] = await tx.select({ id: user.id }).from(user).where(eq(user.defaultListId, id)).limit(1);
    return { access, links: [], exists: list !== undefined, isDefaultList: owner !== undefined, trash: { task: null, list: list ?? null } };
  }

  // Settings have no access data: only their own user may change them, which `authorize` decides.
  if (type === 'settings') return none();

  if (type === 'task') {
    const listIds = op.meta?.kind === 'createTask' || op.meta?.kind === 'moveTask' ? [op.meta.listId] : [];
    const access = await collect(tx, { listIds, taskIds: [id] });
    const [task] = await tx.select(taskTrashColumns).from(tasks).where(eq(tasks.id, id));
    const listId = access.tasks.get(id)?.listId;
    const [list] = listId === undefined ? [] : await tx.select(listTrashColumns).from(lists).where(eq(lists.id, listId));
    return { access, links: [], exists: task !== undefined, isDefaultList: false, trash: { task: task ?? null, list: list ?? null } };
  }

  if (type === 'link') {
    const [link] = await tx
      .select({ id: links.id, prerequisiteId: links.prerequisiteId, postrequisiteId: links.postrequisiteId })
      .from(links)
      .where(eq(links.id, id));
    if (op.meta?.kind === 'createLink') {
      const access = await collect(tx, { taskIds: [op.meta.prerequisiteId, op.meta.postrequisiteId] });
      return { access, links: [], exists: link !== undefined, isDefaultList: false, trash: noTrash };
    }
    if (link === undefined) return none();
    const access = await collect(tx, { taskIds: [link.prerequisiteId, link.postrequisiteId] });
    return { access, links: [link], exists: true, isDefaultList: false, trash: noTrash };
  }

  if (type === 'subtask') {
    const [subtask] = await tx.select({ taskId: subtasks.taskId }).from(subtasks).where(eq(subtasks.id, id));
    if (op.meta?.kind === 'createSubtask') {
      const access = await collect(tx, { taskIds: [op.meta.taskId] });
      return { access, links: [], exists: subtask !== undefined || (await wasUsed(tx, op.record)), isDefaultList: false, trash: noTrash };
    }
    if (subtask === undefined) return none();
    const access = await collect(tx, { taskIds: [subtask.taskId] });
    return { access, links: [], exists: true, isDefaultList: false, trash: noTrash };
  }

  if (type === 'tag') {
    const [tag] = await tx.select().from(tags).where(eq(tags.id, id));
    const access = await collect(tx, { tags: tag === undefined ? [] : [tag] });
    const exists = tag !== undefined || (op.meta?.kind === 'createTag' && (await wasUsed(tx, op.record)));
    return { access, links: [], exists, isDefaultList: false, trash: noTrash };
  }

  if (type === 'tagging') {
    const [stored] = await tx.select().from(taggings).where(eq(taggings.id, id));
    const pair = op.meta?.kind === 'createTagging' ? op.meta : stored;
    if (pair === undefined) return none();
    const tagRows = await tx.select().from(tags).where(eq(tags.id, pair.tagId));
    const access = await collect(tx, { taskIds: [pair.taskId], tags: tagRows, taggings: stored === undefined ? [] : [stored] });
    const exists = stored !== undefined || (await wasUsed(tx, op.record));
    return { access, links: [], exists, isDefaultList: false, trash: noTrash };
  }

  // A grant record: its target, as stored, or as the `grant` operation names it.
  const [stored] = await tx.select({ targetKind: grants.targetKind, targetId: grants.targetId }).from(grants).where(eq(grants.id, id));
  const target = op.meta?.kind === 'grant' ? op.meta.target : stored === undefined ? null : { kind: stored.targetKind, id: stored.targetId };
  if (target === null) return none();
  const access = await collectTarget(tx, target);
  return { access, links: [], exists: stored !== undefined, isDefaultList: false, trash: noTrash };
}

/** Whether the record has operations: a removed one has no row but keeps them, so its ID counts as taken and can't be created again. */
async function wasUsed(tx: Tx, record: RecordRef): Promise<boolean> {
  const [earlier] = await tx
    .select({ seq: operations.seq })
    .from(operations)
    .where(and(eq(operations.recordType, record.type), eq(operations.recordId, record.id)))
    .limit(1);
  return earlier !== undefined;
}

/** Nothing loaded: no such record, or one with no access data. */
const none = (): LoadedAccess => ({ access: empty(), links: [], exists: false, isDefaultList: false, trash: noTrash });

/** The access data for a grant target: the list or task, the task's list, and every grant on them. */
export function collectTarget(tx: Tx, target: { kind: string; id: Id }): Promise<AccessData> {
  return collect(tx, target.kind === 'list' ? { listIds: [target.id] } : { taskIds: [target.id] });
}

const empty = (): AccessData => ({ lists: new Map(), tasks: new Map(), grants: [], subtasks: new Map() });

export interface CollectIds {
  listIds?: Id[];
  taskIds?: Id[];
  subtasks?: readonly SubtaskRef[];
  tags?: readonly TagRef[];
  taggings?: readonly TaggingRef[];
}

/**
 * The given tasks and lists (plus each task's list), every grant on them, and the given tasks'
 * subtasks: their current ones, plus `subtasks` (e.g. removed ones, which a visibility scope carries).
 * Tags and taggings are only those given: they decide nothing about other records, and a task may have many.
 */
export async function collect(tx: Tx, ids: CollectIds): Promise<AccessData> {
  const taskIds = [...new Set(ids.taskIds ?? [])];
  const taskRows = taskIds.length === 0 ? [] : await tx.select({ id: tasks.id, listId: tasks.listId }).from(tasks).where(inArray(tasks.id, taskIds));
  const listIds = [...new Set([...(ids.listIds ?? []), ...taskRows.map((t) => t.listId)])];
  const listRows =
    listIds.length === 0
      ? []
      : await tx
          .select({ id: lists.id, ownerId: lists.ownerId, editorsCanShare: lists.editorsCanShare, trashedAt: lists.trashedAt })
          .from(lists)
          .where(inArray(lists.id, listIds));

  const targets = [
    ...(listIds.length === 0 ? [] : [and(eq(grants.targetKind, 'list'), inArray(grants.targetId, listIds))]),
    ...(taskIds.length === 0 ? [] : [and(eq(grants.targetKind, 'task'), inArray(grants.targetId, taskIds))]),
  ];
  const grantRows = targets.length === 0 ? [] : await tx.select().from(grants).where(or(...targets));
  const subtaskRows =
    taskIds.length === 0 ? [] : await tx.select({ id: subtasks.id, taskId: subtasks.taskId }).from(subtasks).where(inArray(subtasks.taskId, taskIds));

  return {
    // List titles are content and never read; the resolver doesn't need them.
    lists: new Map<Id, List>(listRows.map(({ id, ownerId, editorsCanShare }) => [id, { id, ownerId, editorsCanShare, title: '', color: '', icon: '' }])),
    tasks: new Map(taskRows.map((t) => [t.id, t])),
    grants: grantRows.map(
      (g): Grant => ({ id: g.id, userId: g.userId, target: { kind: g.targetKind as Grant['target']['kind'], id: g.targetId }, role: g.role as Grant['role'] }),
    ),
    subtasks: new Map([...(ids.subtasks ?? []), ...subtaskRows].map((s) => [s.id, { taskId: s.taskId }])),
    tags: new Map((ids.tags ?? []).map((t) => [t.id, { ownerId: t.ownerId }])),
    taggings: new Map((ids.taggings ?? []).map((t) => [t.id, { taskId: t.taskId, tagId: t.tagId }])),
    trashedLists: new Set(listRows.filter((l) => l.trashedAt !== null).map((l) => l.id)),
  };
}
