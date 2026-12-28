import {
  can,
  canEditTag,
  listRole,
  mayRemoveGrant,
  mayShare,
  personLabel,
  roleAllows,
  type Grant,
  type Id,
  type Person,
  type ShareTarget,
} from '@tdl/domain';
import type { HeldRequest, ShareRole } from '@tdl/app-core';
import { accessData, type DeviceState } from '@tdl/sync';

// What the sharing dialog and the list and task pages offer, from the user's role. The rules
// come from @tdl/domain (sharing.md, "What each role can do"); this module only applies them.

export interface CollaboratorRow {
  grantId: Id;
  /** Who holds the grant. */
  userId: Id;
  role: Grant['role'];
  /** The grant is the user's own. */
  you: boolean;
  /** The user may remove it: they own the target. Leaving is offered separately. */
  removable: boolean;
}

export interface ShareView {
  /** The user may invite people to the target. */
  canInvite: boolean;
  /** The grants on the target, in the order they were made. */
  collaborators: CollaboratorRow[];
  /** The user's own grants on the target, which leaving removes. Empty if they have none. */
  leaveGrantIds: Id[];
  /** People invited by the held request, shown as waiting to accept. */
  invited: { username: string; role: ShareRole }[];
}

/**
 * What the sharing dialog shows for a target. A held sharing request (Undo spec) shows as if it
 * were done: a held invite lists the username as invited, and a held removal (or leaving) leaves
 * out the grants it removes.
 */
export function shareView(
  state: DeviceState,
  userId: Id,
  target: ShareTarget,
  held: HeldRequest | null = null,
): ShareView {
  const access = accessData(state);
  const removed = new Set(held?.kind === 'removeGrants' ? held.grantIds : []);
  const grants = [...state.grants.values()].filter(
    (grant) =>
      grant.target.kind === target.kind && grant.target.id === target.id && !removed.has(grant.id),
  );
  const invited =
    held?.kind === 'invite' && held.target.kind === target.kind && held.target.id === target.id
      ? [{ username: held.username, role: held.role }]
      : [];
  return {
    canInvite: mayShare(access, userId, target),
    collaborators: grants.map((grant) => ({
      grantId: grant.id,
      userId: grant.userId,
      role: grant.role,
      you: grant.userId === userId,
      removable: grant.userId !== userId && mayRemoveGrant(access, userId, grant),
    })),
    leaveGrantIds: grants.filter((grant) => grant.userId === userId).map((grant) => grant.id),
    invited,
  };
}

/**
 * The lists the user is leaving with a held request (Undo spec): its notice shows, and the lists
 * show the change as if it were done.
 */
export function leavingListIds(state: DeviceState, userId: Id, held: HeldRequest | null): Set<Id> {
  if (held?.kind !== 'removeGrants') return new Set();
  const ids = new Set<Id>();
  for (const grantId of held.grantIds) {
    const grant = state.grants.get(grantId);
    if (grant?.userId === userId && grant.target.kind === 'list') ids.add(grant.target.id);
  }
  return ids;
}

/** Whether the sharing dialog has anything for the user to do: invite, remove someone, or leave. */
export function hasShareActions(view: ShareView): boolean {
  return (
    view.canInvite ||
    view.leaveGrantIds.length > 0 ||
    view.collaborators.some((row) => row.removable)
  );
}

export interface ListControls {
  /** The user may add tasks to the list. */
  addTasks: boolean;
  /** The user may rename the list and change its colour and icon. */
  edit: boolean;
  /** The user may delete the list: only its owner. */
  delete: boolean;
  /** The sharing dialog is offered (to anyone with access): to invite and remove people, or to leave. */
  share: boolean;
}

export function listControls(state: DeviceState, userId: Id, listId: Id): ListControls {
  const access = accessData(state);
  const list = state.lists.get(listId);
  const role = listRole(access, userId, listId);
  if (list === undefined || role === null)
    return { addTasks: false, edit: false, delete: false, share: false };
  return {
    addTasks: roleAllows(role, 'addTask', 'list', list),
    edit: roleAllows(role, 'edit', 'list', list),
    delete: role === 'owner',
    share: true,
  };
}

/** What a tag's ⋮ offers: only its owner changes or deletes it. Sharing tags is built by plan 17. */
export function tagControls(
  state: DeviceState,
  userId: Id,
  tagId: Id,
): Omit<ListControls, 'addTasks'> {
  const owned = canEditTag(accessData(state), userId, tagId);
  return { edit: owned, delete: owned, share: false };
}

/** Whether the user may edit, complete and link the task. */
export function canEditTask(state: DeviceState, userId: Id, taskId: Id): boolean {
  return can(accessData(state), userId, 'edit', taskId);
}

/** The words for the user and for someone not known yet (i18n keys, checked by keys.test.ts). */
export const SHARE_PEOPLE_KEYS = { you: 'share.you', someone: 'share.someone' } as const;
export const HISTORY_PEOPLE_KEYS = { you: 'history.byYou', someone: 'history.byOther' } as const;

/**
 * How a person is named (sharing.md, "Rules"): `keys.you` for the user, `keys.someone` until
 * their name is known, else their name, with the username when there is `'full'` room.
 */
export function peopleLabel(
  person: Person | null,
  you: boolean,
  room: 'full' | 'short',
  keys: { you: string; someone: string },
): { key: string } | { text: string } {
  if (you) return { key: keys.you };
  return person === null ? { key: keys.someone } : { text: personLabel(person, room) };
}
