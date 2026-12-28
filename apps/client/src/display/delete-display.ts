import type { Me } from '@tdl/app-core';
import { canEditTag, canTrashList, type Id } from '@tdl/domain';
import { accessData, taskCountOfTag, type DeviceState } from '@tdl/sync';

// What Delete in a list's or tag's ⋮ does. Lists spec: only the owner may delete a list, never
// their default list, and deleting it moves it to the Trash with all its tasks. Tags spec: there is
// no Trash for tags, so deleting one that tasks have asks first.

export type ListDeletion =
  /** Moves the list to the Trash with its `count` tasks, done or not. */
  | { kind: 'trash'; title: string; count: number }
  /** The user's default list: it isn't deleted, and the user is told why. */
  | { kind: 'default'; title: string }
  /** Not the user's to delete, or not on the device. */
  | { kind: 'none' };

export function listDeletion(state: DeviceState, me: Me, listId: Id): ListDeletion {
  const list = state.lists.get(listId);
  if (list === undefined || !canTrashList(accessData(state), me.userId, listId)) {
    return { kind: 'none' };
  }
  if (listId === me.defaultListId) return { kind: 'default', title: list.title };
  let count = 0;
  for (const task of state.tasks.values()) if (task.listId === listId) count += 1;
  return { kind: 'trash', title: list.title, count };
}

export type TagDeletion =
  /** No task has the tag: it's deleted, held with an Undo notice. */
  | { kind: 'unused'; title: string }
  /** `count` tasks have it, the Trash included: asks first, and can't be undone. */
  | { kind: 'used'; title: string; count: number }
  /** Not the user's to delete, or not on the device. */
  | { kind: 'none' };

export function tagDeletion(state: DeviceState, me: Me, tagId: Id): TagDeletion {
  const tag = state.tags.get(tagId);
  if (tag === undefined || !canEditTag(accessData(state), me.userId, tagId)) {
    return { kind: 'none' };
  }
  const count = taskCountOfTag(state, tagId);
  return count === 0
    ? { kind: 'unused', title: tag.title }
    : { kind: 'used', title: tag.title, count };
}
