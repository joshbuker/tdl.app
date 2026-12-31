import { isPositionKey, validateField, visibleTaskIds, type AccessData, type Grant, type Id, type Link, type List, type Outcome, type Recurrence, type Subtask, type Tag, type Tagging, type Task, type TrashMark } from '@tdl/domain';
import { flagsOf, type ConflictFlag } from './conflicts.ts';
import { byHlc, replacesOf, type ContentChange, type JsonValue, type MetaChange, type Operation, type RecordRef } from './operations.ts';

export type { TrashMark } from '@tdl/domain';

export type AuthoredOperation = Operation & { authorId: Id };

/** What's in the Trash: trashed lists and tasks, the tasks of trashed lists, and their links, subtasks and taggings. */
export interface Trash {
  /** `trashed` is null when only the task's list is trashed. */
  tasks: Map<Id, Task & { createdAt: string; trashed: TrashMark | null }>;
  lists: Map<Id, List & { createdAt: string; trashed: TrashMark }>;
  /** Links with a trashed end. */
  links: Map<Id, Link & { createdAt: string }>;
  subtasks: Map<Id, Subtask & { createdAt: string }>;
  taggings: Map<Id, Tagging>;
  /**
   * Trashed lists that aren't on the device, by ID: someone who sees a task only through a task
   * grant gets its list's `trash` and `restore`, and nothing else of the list.
   */
  listMarks: Map<Id, TrashMark>;
}

/** `lists`, `tasks`, `links`, `subtasks` and `taggings` are live records only; what's trashed is in `trash`. */
export interface DeviceState {
  lists: Map<Id, List & { createdAt: string }>;
  tasks: Map<Id, Task & { createdAt: string }>;
  links: Map<Id, Link & { createdAt: string }>;
  subtasks: Map<Id, Subtask & { createdAt: string }>;
  /** Tags have no Trash: a deleted one is gone. */
  tags: Map<Id, Tag & { createdAt: string }>;
  /** Each has its tag in `tags` and its task here. One task can have several of one tag, shown as one (see `tagIdsOf`). */
  taggings: Map<Id, Tagging>;
  /** The last title of each deleted tag, which history names it by. */
  deletedTagTitles: Map<Id, string>;
  grants: Map<Id, Grant>;
  /** The user's account settings, by field. */
  settings: Map<string, JsonValue>;
  trash: Trash;
}

export const emptyTrash = (): Trash => ({ tasks: new Map(), lists: new Map(), links: new Map(), subtasks: new Map(), taggings: new Map(), listMarks: new Map() });

/** The latest `trash` or `restore` of each task and list, by `type:id`. */
type TrashMarks = Map<string, { kind: 'trash' | 'restore'; mark: TrashMark }>;

/** The first `deleteTag` of each deleted tag: only edits before it, by the clock, count. */
type TagDeletions = Map<Id, Operation>;

export interface HistoryEntry {
  opId: Id;
  hlc: string;
  authorId: Id;
  /** Shared by all the operations of one user action. */
  action: Id;
  /** The operation this one replaced; null if nothing had set it before; undefined for a change in no chain (see `chainOf`). */
  replaces: Id | null | undefined;
  /** Whether it lost to a concurrent change, or was made twice (see `flagsOf`); null if neither, or if that can't be told. */
  flag: ConflictFlag | null;
  change: MetaChange | ContentChange;
  recordType: 'task' | 'link' | 'subtask' | 'tag' | 'tagging';
  recordId: Id;
}

const createdAtOf = (hlc: string): string => new Date(Number(hlc.slice(0, 15))).toISOString();

function applyMeta(state: DeviceState, removed: Set<Id>, marks: TrashMarks, deleted: Set<string>, tagDeletions: TagDeletions, op: AuthoredOperation, meta: MetaChange): void {
  const { id } = op.record;
  const createdAt = createdAtOf(op.hlc);
  switch (meta.kind) {
    case 'createList':
      if (!state.lists.has(id)) {
        state.lists.set(id, { id, ownerId: op.authorId, title: '', color: '', icon: '', editorsCanShare: false, createdAt });
      }
      break;
    case 'createTask':
      if (!state.tasks.has(id)) {
        state.tasks.set(id, { id, listId: meta.listId, title: '', notes: '', completedAt: null, schedule: null, duration: null, deadline: null, prioritizeDate: null, recurrence: null, occurrence: null, outcome: null, createdAt });
      }
      break;
    case 'moveTask': {
      const task = state.tasks.get(id);
      if (task !== undefined) task.listId = meta.listId;
      break;
    }
    case 'createLink':
      if (!state.links.has(id) && !removed.has(id)) {
        state.links.set(id, {
          id,
          prerequisiteId: meta.prerequisiteId,
          postrequisiteId: meta.postrequisiteId,
          kind: 'hard',
          reason: '',
          createdAt,
        });
      }
      break;
    case 'removeLink':
      state.links.delete(id);
      removed.add(id);
      break;
    case 'createSubtask':
      if (!state.subtasks.has(id) && !removed.has(id)) {
        // 'a0' is the library's first key; a subtask is always created with its own position.
        state.subtasks.set(id, { id, taskId: meta.taskId, title: '', position: 'a0', checked: false, createdAt });
      }
      break;
    case 'removeSubtask':
      state.subtasks.delete(id);
      removed.add(id);
      break;
    case 'createTag':
      if (!state.tags.has(id) && !removed.has(id)) {
        state.tags.set(id, { id, ownerId: op.authorId, title: '', color: '', icon: '', createdAt });
      }
      break;
    case 'deleteTag':
      if (state.tags.delete(id)) {
        state.deletedTagTitles.set(id, '');
        tagDeletions.set(id, op);
      }
      removed.add(id);
      break;
    // Its tag and task may come later, or never: `dropDeleted` drops it if they aren't here.
    case 'createTagging':
      if (!state.taggings.has(id) && !removed.has(id)) state.taggings.set(id, { id, taskId: meta.taskId, tagId: meta.tagId });
      break;
    case 'removeTagging':
      state.taggings.delete(id);
      removed.add(id);
      break;
    case 'grant':
      if (!state.grants.has(id) && !removed.has(id)) {
        state.grants.set(id, { id, userId: meta.userId, target: meta.target, role: meta.role });
      }
      break;
    case 'revokeGrant':
      state.grants.delete(id);
      removed.add(id);
      break;
    // In HLC order, so the latest one decides. Its clock time and author say when and by whom.
    case 'trash':
    case 'restore':
      marks.set(`${op.record.type}:${id}`, { kind: meta.kind, mark: { at: createdAt, by: op.authorId } });
      break;
    // Until the server's `purge` entries arrive, a permanently deleted item is hidden at once.
    case 'deletePermanently':
      deleted.add(`${op.record.type}:${id}`);
      break;
  }
}

function applyContent(state: DeviceState, tagDeletions: TagDeletions, op: Operation, { field, value }: ContentChange): void {
  const { type, id } = op.record;
  if (type === 'task') {
    const task = state.tasks.get(id);
    if (task === undefined) return;
    if (field === 'title' && typeof value === 'string') task.title = value;
    else if (field === 'notes' && typeof value === 'string') task.notes = value;
    else if (field === 'completedAt' && (typeof value === 'string' || value === null)) task.completedAt = value;
    else if ((field === 'schedule' || field === 'duration' || field === 'deadline' || field === 'prioritizeDate' || field === 'occurrence') && (typeof value === 'string' || value === null)) task[field] = value;
    else if (field === 'recurrence' || field === 'outcome') {
      // Structured values are rebuilt by the domain's check; a malformed one is ignored, as other fields' are.
      const valid = validateField('task', field, value);
      if (!valid.ok) return;
      if (field === 'recurrence') task.recurrence = valid.value as Recurrence | null;
      else task.outcome = valid.value as Outcome | null;
    }
  } else if (type === 'list') {
    const list = state.lists.get(id);
    if (list === undefined) return;
    if (field === 'title' && typeof value === 'string') list.title = value;
    else if (field === 'color' && typeof value === 'string') list.color = value;
    else if (field === 'icon' && typeof value === 'string') list.icon = value;
    else if (field === 'editorsCanShare' && typeof value === 'boolean') list.editorsCanShare = value;
  } else if (type === 'settings') {
    state.settings.set(field, value);
  } else if (type === 'link') {
    const link = state.links.get(id);
    if (link === undefined) return;
    if (field === 'kind' && (value === 'hard' || value === 'soft')) link.kind = value;
    else if (field === 'reason' && typeof value === 'string') link.reason = value;
  } else if (type === 'subtask') {
    const subtask = state.subtasks.get(id);
    if (subtask === undefined) return;
    if (field === 'title' && typeof value === 'string') subtask.title = value;
    else if (field === 'position' && isPositionKey(value)) subtask.position = value;
    else if (field === 'checked' && typeof value === 'boolean') subtask.checked = value;
  } else if (type === 'tag') {
    const deletion = tagDeletions.get(id);
    if (deletion !== undefined) {
      if (field === 'title' && typeof value === 'string' && byHlc(op, deletion) < 0) state.deletedTagTitles.set(id, value);
      return;
    }
    const tag = state.tags.get(id);
    if (tag === undefined) return;
    if ((field === 'title' || field === 'color' || field === 'icon') && typeof value === 'string') tag[field] = value;
  }
}

/**
 * Pure. Metadata applies in HLC order; each content field takes its highest-HLC operation, so the
 * result does not depend on arrival order. Content for records with no create operation is ignored,
 * except settings, which have none.
 */
export function materialize(ops: Iterable<AuthoredOperation>): DeviceState {
  const sorted = [...ops].sort(byHlc);
  const state: DeviceState = { lists: new Map(), tasks: new Map(), links: new Map(), subtasks: new Map(), tags: new Map(), taggings: new Map(), deletedTagTitles: new Map(), grants: new Map(), settings: new Map(), trash: emptyTrash() };
  const removed = new Set<Id>();
  const marks: TrashMarks = new Map();
  const deleted = new Set<string>();
  const tagDeletions: TagDeletions = new Map();
  for (const op of sorted) {
    if (op.meta !== null) applyMeta(state, removed, marks, deleted, tagDeletions, op, op.meta);
  }
  // Content in ascending order, so the last write to a field is the highest HLC. A trashed record
  // takes its edits like any other, so they're kept if it's restored.
  for (const op of sorted) {
    if (op.content !== null) applyContent(state, tagDeletions, op, op.content);
  }
  partitionTrash(state, marks);
  dropDeleted(state, deleted);
  return state;
}

/**
 * Drops permanently deleted lists and tasks (`type:id`; a list's tasks go with it) and their
 * subtasks, then every link with an end the device doesn't have: a permanently deleted task's
 * links keep their operations, for the other end's history, but leave current state. Likewise
 * every tagging whose task or tag the device doesn't have.
 */
function dropDeleted(state: DeviceState, deleted: Set<string>): void {
  const { trash } = state;
  if (deleted.size > 0) {
    for (const lists of [state.lists, trash.lists, trash.listMarks]) {
      for (const id of lists.keys()) if (deleted.has(`list:${id}`)) lists.delete(id);
    }
    const goneTasks = new Set<Id>();
    for (const tasks of [state.tasks, trash.tasks]) {
      for (const [id, task] of tasks) {
        if (!deleted.has(`task:${id}`) && !deleted.has(`list:${task.listId}`)) continue;
        tasks.delete(id);
        goneTasks.add(id);
      }
    }
    for (const subtasks of [state.subtasks, trash.subtasks]) {
      for (const [id, subtask] of subtasks) if (goneTasks.has(subtask.taskId)) subtasks.delete(id);
    }
  }
  const known = (taskId: Id): boolean => state.tasks.has(taskId) || trash.tasks.has(taskId);
  for (const links of [state.links, trash.links]) {
    for (const [id, link] of links) if (!known(link.prerequisiteId) || !known(link.postrequisiteId)) links.delete(id);
  }
  for (const taggings of [state.taggings, trash.taggings]) {
    for (const [id, tagging] of taggings) if (!known(tagging.taskId) || !state.tags.has(tagging.tagId)) taggings.delete(id);
  }
}

/**
 * Moves what's trashed out of the live maps into `state.trash`: lists whose latest mark is `trash`;
 * tasks whose own latest mark is, or whose list is trashed (on the device, or known only by its
 * mark, kept in `listMarks`); links with a trashed end; and the subtasks and taggings of trashed tasks.
 */
function partitionTrash(state: DeviceState, marks: TrashMarks): void {
  const trashedMark = (type: 'task' | 'list', id: Id): TrashMark | null => {
    const latest = marks.get(`${type}:${id}`);
    return latest?.kind === 'trash' ? latest.mark : null;
  };
  const { trash } = state;
  for (const [id, list] of state.lists) {
    const trashed = trashedMark('list', id);
    if (trashed === null) continue;
    trash.lists.set(id, { ...list, trashed });
    state.lists.delete(id);
  }
  for (const [key, latest] of marks) {
    const [type, id] = key.split(':') as [string, Id];
    if (type === 'list' && latest.kind === 'trash' && !trash.lists.has(id)) trash.listMarks.set(id, latest.mark);
  }
  for (const [id, task] of state.tasks) {
    const trashed = trashedMark('task', id);
    if (trashed === null && !trash.lists.has(task.listId) && !trash.listMarks.has(task.listId)) continue;
    trash.tasks.set(id, { ...task, trashed });
    state.tasks.delete(id);
  }
  if (trash.tasks.size === 0) return;
  for (const [id, link] of state.links) {
    if (!trash.tasks.has(link.prerequisiteId) && !trash.tasks.has(link.postrequisiteId)) continue;
    trash.links.set(id, link);
    state.links.delete(id);
  }
  for (const [id, subtask] of state.subtasks) {
    if (!trash.tasks.has(subtask.taskId)) continue;
    trash.subtasks.set(id, subtask);
    state.subtasks.delete(id);
  }
  for (const [id, tagging] of state.taggings) {
    if (!trash.tasks.has(tagging.taskId)) continue;
    trash.taggings.set(id, tagging);
    state.taggings.delete(id);
  }
}

/** Live records and trashed ones together. */
function withTrash<V>(live: Map<Id, V>, trashed: ReadonlyMap<Id, V>): ReadonlyMap<Id, V> {
  return trashed.size === 0 ? live : new Map([...live, ...trashed]);
}

/** Includes trashed lists, tasks, subtasks and taggings: who may restore or edit them is decided as for live ones. */
export function accessData(state: DeviceState): AccessData {
  const { trash } = state;
  return {
    lists: withTrash<List>(state.lists, trash.lists),
    tasks: withTrash<Pick<Task, 'id' | 'listId'>>(state.tasks, trash.tasks),
    grants: [...state.grants.values()],
    subtasks: withTrash<{ taskId: Id }>(state.subtasks, trash.subtasks),
    tags: state.tags,
    taggings: withTrash(state.taggings, trash.taggings),
    trashedLists: new Set([...trash.lists.keys(), ...trash.listMarks.keys()]),
  };
}

/**
 * Whether a live link touches the task, so that it can't repeat. Only links the user sees count:
 * they can remove those (visibility-scoped-graph.md).
 */
export function isLinked(state: DeviceState, userId: Id, taskId: Id): boolean {
  const visible = visibleTaskIds(accessData(state), userId);
  return [...state.links.values()].some(
    ({ prerequisiteId, postrequisiteId }) =>
      (prerequisiteId === taskId || postrequisiteId === taskId) && visible.has(prerequisiteId) && visible.has(postrequisiteId),
  );
}

/** The trash mark of a trashed list, on the device or known only by its mark; undefined if it isn't trashed. */
export function listTrashMark(state: DeviceState, listId: Id): TrashMark | undefined {
  return state.trash.lists.get(listId)?.trashed ?? state.trash.listMarks.get(listId);
}

/** The tags of each task, by state. A state never changes once made, and every row of a page asks for its task's. */
const tagIdsByTask = new WeakMap<DeviceState, ReadonlyMap<Id, ReadonlySet<Id>>>();

function indexTagIds({ taggings, trash }: DeviceState): ReadonlyMap<Id, ReadonlySet<Id>> {
  const index = new Map<Id, Set<Id>>();
  for (const { taskId, tagId } of [...taggings.values(), ...trash.taggings.values()]) {
    const tagIds = index.get(taskId);
    if (tagIds === undefined) index.set(taskId, new Set([tagId]));
    else tagIds.add(tagId);
  }
  return index;
}

/** The tags of a task, live or trashed, each once however many taggings it has. */
export function tagIdsOf(state: DeviceState, taskId: Id): Set<Id> {
  let index = tagIdsByTask.get(state);
  if (index === undefined) {
    index = indexTagIds(state);
    tagIdsByTask.set(state, index);
  }
  return new Set(index.get(taskId));
}

/** How many tasks have the tag, those in the Trash included. */
export function taskCountOfTag({ taggings, trash }: DeviceState, tagId: Id): number {
  const taskIds = new Set<Id>();
  for (const tagging of [...taggings.values(), ...trash.taggings.values()]) if (tagging.tagId === tagId) taskIds.add(tagging.taskId);
  return taskIds.size;
}

/**
 * The title of a list, task, subtask or tag on the device, live or trashed. A subtask without one
 * is named by its task, as a tagging always is, and a deleted tag by its last title. Undefined for
 * other records, or one the device doesn't have.
 */
export function recordTitle(state: DeviceState, { type, id }: RecordRef): string | undefined {
  if (type === 'task') return (state.tasks.get(id) ?? state.trash.tasks.get(id))?.title;
  if (type === 'list') return (state.lists.get(id) ?? state.trash.lists.get(id))?.title;
  if (type === 'tag') return state.tags.get(id)?.title ?? state.deletedTagTitles.get(id);
  if (type === 'tagging') {
    const tagging = state.taggings.get(id) ?? state.trash.taggings.get(id);
    return tagging === undefined ? undefined : recordTitle(state, { type: 'task', id: tagging.taskId });
  }
  if (type !== 'subtask') return undefined;
  const subtask = state.subtasks.get(id) ?? state.trash.subtasks.get(id);
  if (subtask === undefined) return undefined;
  return subtask.title !== '' ? subtask.title : recordTitle(state, { type: 'task', id: subtask.taskId });
}

/**
 * The operations that deleted a tag while a task had it, by the clock: at most one per tag.
 * `sorted` is in HLC order, and `tagOf` has the tag of each of the task's taggings, by tagging.
 */
function deletionsOfItsTags(sorted: readonly AuthoredOperation[], tagOf: ReadonlyMap<Id, Id>): Set<Id> {
  const deletions = new Set<Id>();
  if (tagOf.size === 0) return deletions;
  /** The taggings the task has of each tag, as of the operation at hand. */
  const current = new Map<Id, Set<Id>>();
  /** Removed taggings and deleted tags: neither comes back. */
  const gone = new Set<Id>();
  for (const { id, record, meta } of sorted) {
    if (meta?.kind === 'deleteTag') {
      if ((current.get(record.id)?.size ?? 0) > 0) deletions.add(id);
      current.delete(record.id);
      gone.add(record.id);
      continue;
    }
    const tagId = tagOf.get(record.id);
    if (tagId === undefined) continue;
    if (meta?.kind === 'createTagging' && !gone.has(record.id) && !gone.has(tagId)) {
      current.set(tagId, (current.get(tagId) ?? new Set()).add(record.id));
    } else if (meta?.kind === 'removeTagging') {
      current.get(tagId)?.delete(record.id);
      gone.add(record.id);
    }
  }
  return deletions;
}

/**
 * The task's operations, and those of every link whose createLink names it, every subtask whose
 * createSubtask names it and every tagging whose createTagging names it (removed ones too), with
 * the deletion of each tag it had then, in HLC order, each with its flag.
 */
export function historyOf(ops: Iterable<AuthoredOperation>, taskId: Id): HistoryEntry[] {
  const all = [...ops].sort(byHlc);
  const linkIds = new Set<Id>();
  const subtaskIds = new Set<Id>();
  const tagOf = new Map<Id, Id>();
  for (const op of all) {
    const meta = op.meta;
    if (meta?.kind === 'createLink' && (meta.prerequisiteId === taskId || meta.postrequisiteId === taskId)) {
      linkIds.add(op.record.id);
    } else if (meta?.kind === 'createSubtask' && meta.taskId === taskId) {
      subtaskIds.add(op.record.id);
    } else if (meta?.kind === 'createTagging' && meta.taskId === taskId) {
      tagOf.set(op.record.id, meta.tagId);
    }
  }
  const tagDeletions = deletionsOfItsTags(all, tagOf);
  const gathered = all.filter(({ id: opId, record: { type, id } }) =>
    (type === 'task' && id === taskId) || (type === 'link' && linkIds.has(id)) || (type === 'subtask' && subtaskIds.has(id)) ||
    (type === 'tagging' && tagOf.has(id)) || tagDeletions.has(opId));
  const flags = flagsOf(gathered);
  const entries: HistoryEntry[] = [];
  for (const op of gathered) {
    const change = op.meta ?? op.content;
    if (change === null) continue;
    const { type, id } = op.record;
    entries.push({ opId: op.id, hlc: op.hlc, authorId: op.authorId, action: op.action, replaces: replacesOf(op), flag: flags.get(op.id) ?? null, change, recordType: type as HistoryEntry['recordType'], recordId: id });
  }
  return entries;
}
