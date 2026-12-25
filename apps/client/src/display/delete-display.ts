import type { Me } from '@tdl/app-core';
import { canTrashList, type Id } from '@tdl/domain';
import { accessData, type DeviceState } from '@tdl/sync';

// What Delete in a list's ⋮ does (Lists spec): only the owner may delete a list, never their
// default list, and deleting it moves it to the Trash with all its tasks.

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
