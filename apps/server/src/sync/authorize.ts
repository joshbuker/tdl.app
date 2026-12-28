import { can, canEditTag, canMoveTask, canSeeTag, canTag, canTrashList, listRole, roleAllows, taskAccess, type FieldError, type Id } from '@tdl/domain';
import type { MetaChange, Operation, RecordRef } from '@tdl/sync';
import type { LoadedAccess } from './access-loader.ts';

export type Decision = 'ok' | 'not-found' | 'forbidden' | 'invalid';

const NO_CONTENT: readonly RecordRef['type'][] = ['grant', 'tagging'];

const recordTypesOf: Record<MetaChange['kind'], readonly RecordRef['type'][]> = {
  createList: ['list'],
  createTask: ['task'],
  moveTask: ['task'],
  createLink: ['link'],
  removeLink: ['link'],
  createSubtask: ['subtask'],
  removeSubtask: ['subtask'],
  createTag: ['tag'],
  deleteTag: ['tag'],
  createTagging: ['tagging'],
  removeTagging: ['tagging'],
  grant: ['grant'],
  revokeGrant: ['grant'],
  trash: ['task', 'list'],
  restore: ['task', 'list'],
  deletePermanently: ['task', 'list'],
};

/**
 * Whether the operation's record type fits its change: each metadata change targets its record
 * types, and content targets a list, task, link, subtask, tag or settings record. The operation schema doesn't check this.
 */
export function shapeErrors(op: Operation): FieldError[] {
  const expected = op.meta === null ? !NO_CONTENT.includes(op.record.type) : recordTypesOf[op.meta.kind].includes(op.record.type);
  return expected ? [] : [{ field: 'record.type', code: 'invalid' }];
}

/**
 * Whether `userId` may push `op`, decided by the domain resolver over the server's own current
 * state. A record the user can't see is `not-found`; one they can see but can't change is `forbidden`.
 * Assumes `shapeErrors(op)` is empty.
 */
export function authorize(loaded: LoadedAccess, userId: Id, op: Operation): Decision {
  const { access, exists } = loaded;
  const id = op.record.id;
  const meta = op.meta;

  switch (meta?.kind) {
    case 'createList':
      return exists ? 'forbidden' : 'ok';

    // A task created in a trashed list is accepted and lands in the Trash with its list; moveTask into one is refused.
    case 'createTask': {
      const role = listRole(access, userId, meta.listId);
      const list = access.lists.get(meta.listId);
      if (role === null || list === undefined) return 'not-found';
      if (!roleAllows(role, 'addTask', 'list', list)) return 'forbidden';
      return exists ? 'forbidden' : 'ok';
    }

    // A task in the Trash, on its own or with its list, can't be moved out of it: only restoring
    // does that (for a task in a trashed list, by the list's owner).
    case 'moveTask':
      if (taskAccess(access, userId, id) === null) return 'not-found';
      if (listRole(access, userId, meta.listId) === null || !access.lists.has(meta.listId)) return 'not-found';
      if ((loaded.trash.task?.trashedAt ?? null) !== null || (loaded.trash.list?.trashedAt ?? null) !== null) return 'invalid';
      return canMoveTask(access, userId, id, meta.listId) ? 'ok' : 'forbidden';

    case 'createLink': {
      const ends = [meta.prerequisiteId, meta.postrequisiteId];
      if (ends.some((taskId) => taskAccess(access, userId, taskId) === null)) return 'not-found';
      if (!ends.every((taskId) => can(access, userId, 'edit', taskId))) return 'forbidden';
      return exists ? 'forbidden' : 'ok';
    }

    case 'removeLink':
      return linkDecision(loaded, userId);

    // A subtask is changed as an edit to its task. Changes to a trashed task's subtasks are accepted
    // by design (edits made offline before the trash apply), though devices don't offer them.
    case 'createSubtask':
      if (taskAccess(access, userId, meta.taskId) === null) return 'not-found';
      if (!can(access, userId, 'edit', meta.taskId)) return 'forbidden';
      return exists ? 'forbidden' : 'ok';

    case 'removeSubtask':
      return subtaskDecision(loaded, userId, id);

    // Only the server makes grants and revokes them.
    case 'grant':
    case 'revokeGrant':
      return 'forbidden';

    case 'createTag':
      return exists ? 'forbidden' : 'ok';

    case 'deleteTag':
      return tagDecision(loaded, userId, id);

    // As for createSubtask: accepted on a trashed task by design; devices don't offer it.
    case 'createTagging': {
      const decision = pairDecision(loaded, userId, meta);
      return decision === 'ok' && exists ? 'forbidden' : decision;
    }

    case 'removeTagging': {
      const tagging = access.taggings?.get(id);
      return tagging === undefined ? 'not-found' : pairDecision(loaded, userId, tagging);
    }

    case 'trash':
    case 'restore':
    case 'deletePermanently':
      return trashDecision(loaded, userId, op.record.type, id, meta.kind);

    case undefined:
      break;
  }

  // Content.
  const field = op.content?.field;
  switch (op.record.type) {
    case 'task':
      if (taskAccess(access, userId, id) === null) return 'not-found';
      return can(access, userId, 'edit', id) ? 'ok' : 'forbidden';
    case 'list': {
      const role = listRole(access, userId, id);
      const list = access.lists.get(id);
      if (role === null || list === undefined) return 'not-found';
      return roleAllows(role, field === 'editorsCanShare' ? 'manageAccess' : 'edit', 'list', list) ? 'ok' : 'forbidden';
    }
    case 'link':
      return linkDecision(loaded, userId);
    // As for createSubtask: accepted on a trashed task by design; devices don't offer it.
    case 'subtask':
      return subtaskDecision(loaded, userId, id);
    case 'grant':
      return 'forbidden';
    case 'tag':
      return tagDecision(loaded, userId, id);
    // Already refused by `shapeErrors`: a tagging has no content.
    case 'tagging':
      return 'invalid';
    // Another user's settings record is `not-found`, so it reveals nothing.
    case 'settings':
      return id === userId ? 'ok' : 'not-found';
  }
}

// An existing link the user can see (both its tasks), and may change (edit on both).
function linkDecision({ access, links }: LoadedAccess, userId: Id): Decision {
  const [link] = links;
  if (link === undefined) return 'not-found';
  const ends = [link.prerequisiteId, link.postrequisiteId];
  if (ends.some((taskId) => taskAccess(access, userId, taskId) === null)) return 'not-found';
  return ends.every((taskId) => can(access, userId, 'edit', taskId)) ? 'ok' : 'forbidden';
}

// An existing subtask the user can see (its task), and may change (edit on its task).
function subtaskDecision({ access }: LoadedAccess, userId: Id, subtaskId: Id): Decision {
  const subtask = access.subtasks?.get(subtaskId);
  if (subtask === undefined || taskAccess(access, userId, subtask.taskId) === null) return 'not-found';
  return can(access, userId, 'edit', subtask.taskId) ? 'ok' : 'forbidden';
}

// A tag the user can see, and may change (its owner). One they can't see is answered as one that never existed.
function tagDecision({ access }: LoadedAccess, userId: Id, tagId: Id): Decision {
  if (!canSeeTag(access, userId, tagId)) return 'not-found';
  return canEditTag(access, userId, tagId) ? 'ok' : 'forbidden';
}

// Putting a tag on a task, or taking it off: the user can see both, and may edit the task. Whether a
// tag is hidden from them or doesn't exist makes no difference, whatever they may do with the task.
function pairDecision({ access }: LoadedAccess, userId: Id, { taskId, tagId }: { taskId: Id; tagId: Id }): Decision {
  if (taskAccess(access, userId, taskId) === null || !canSeeTag(access, userId, tagId)) return 'not-found';
  return canTag(access, userId, taskId, tagId) ? 'ok' : 'forbidden';
}

/**
 * Trash, restore and permanent deletion: on a task, the right to delete it (owner, or editor through
 * the list); on a list, its owner. The default list can't be trashed. Only a trashed item, and not a
 * task in a trashed list (it goes with its list), can be permanently deleted.
 */
function trashDecision(loaded: LoadedAccess, userId: Id, type: RecordRef['type'], id: Id, kind: 'trash' | 'restore' | 'deletePermanently'): Decision {
  const { access, trash } = loaded;
  const listTrashed = (trash.list?.trashedAt ?? null) !== null;
  // A `restore` sent straight to a task in a trashed list by a list editor is accepted, and clears
  // only the task's own mark: harmless by design, as the task stays in the Trash with its list.
  // Devices restore such a task by restoring the list, which only its owner may.
  if (type === 'task') {
    if (taskAccess(access, userId, id) === null) return 'not-found';
    if (!can(access, userId, 'deleteTask', id)) return 'forbidden';
    if (kind === 'deletePermanently' && ((trash.task?.trashedAt ?? null) === null || listTrashed)) return 'invalid';
  } else {
    if (listRole(access, userId, id) === null) return 'not-found';
    if (!canTrashList(access, userId, id)) return 'forbidden';
    if (kind === 'trash' && loaded.isDefaultList) return 'invalid';
    if (kind === 'deletePermanently' && !listTrashed) return 'invalid';
  }
  return 'ok';
}
