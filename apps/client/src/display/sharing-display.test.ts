import type { HeldRequest } from '@tdl/app-core';
import type { Grant, Id, Person } from '@tdl/domain';
import { materialize, type DeviceState } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import {
  canEditTask,
  hasShareActions,
  leavingListIds,
  listControls,
  peopleLabel,
  shareView,
  tagControls,
} from './sharing-display.ts';

const house = { kind: 'list', id: 'house' } as const;
const paintFence = { kind: 'task', id: 'fence' } as const;

/** Alice's list House with Paint fence, and the given grants. */
function stateWith(grants: Grant[], editorsCanShare = false): DeviceState {
  const state = materialize([]);
  state.lists.set('house', {
    id: 'house',
    ownerId: 'alice',
    title: 'House',
    color: '',
    icon: '',
    editorsCanShare,
    createdAt: '',
  });
  state.tasks.set('fence', {
    id: 'fence',
    listId: 'house',
    title: 'Paint fence',
    notes: '',
    completedAt: null,
    schedule: null,
    duration: null,
    deadline: null,
    prioritizeDate: null,
    recurrence: null,
    occurrence: null,
    outcome: null,
    createdAt: '',
  });
  for (const grant of grants) state.grants.set(grant.id, grant);
  return state;
}

const grant = (
  id: Id,
  userId: Id,
  role: Grant['role'],
  target: Grant['target'] = house,
): Grant => ({
  id,
  userId,
  target,
  role,
});

describe('shareView', () => {
  test('the owner invites, and can remove each collaborator', () => {
    const state = stateWith([grant('g1', 'bob', 'viewer'), grant('g2', 'carol', 'editor')]);
    expect(shareView(state, 'alice', house)).toEqual({
      canInvite: true,
      collaborators: [
        { grantId: 'g1', userId: 'bob', role: 'viewer', you: false, removable: true },
        { grantId: 'g2', userId: 'carol', role: 'editor', you: false, removable: true },
      ],
      leaveGrantIds: [],
      invited: [],
    });
  });

  test("a grantee can't invite or remove others, and can leave", () => {
    const state = stateWith([grant('g1', 'bob', 'viewer'), grant('g2', 'carol', 'editor')]);
    expect(shareView(state, 'bob', house)).toEqual({
      canInvite: false,
      collaborators: [
        { grantId: 'g1', userId: 'bob', role: 'viewer', you: true, removable: false },
        { grantId: 'g2', userId: 'carol', role: 'editor', you: false, removable: false },
      ],
      leaveGrantIds: ['g1'],
      invited: [],
    });
  });

  test('a task shows its own grants, and editors of the list share it only if allowed', () => {
    const grants = [grant('g1', 'bob', 'editor'), grant('t1', 'carol', 'viewer', paintFence)];
    expect(shareView(stateWith(grants), 'bob', paintFence)).toMatchObject({
      canInvite: false,
      collaborators: [{ grantId: 't1', role: 'viewer', you: false, removable: false }],
      leaveGrantIds: [],
    });
    expect(shareView(stateWith(grants, true), 'bob', paintFence).canInvite).toBe(true);
    expect(shareView(stateWith(grants), 'carol', paintFence).leaveGrantIds).toEqual(['t1']);
  });

  test('a held removal leaves out the people whose grants it removes', () => {
    const state = stateWith([grant('g1', 'bob', 'viewer'), grant('g2', 'carol', 'editor')]);
    const held: HeldRequest = { kind: 'removeGrants', grantIds: ['g1'] };
    expect(shareView(state, 'alice', house, held).collaborators.map((row) => row.userId)).toEqual([
      'carol',
    ]);
  });

  test('a held leave leaves out the user, with nothing left to leave', () => {
    const state = stateWith([grant('g1', 'bob', 'viewer'), grant('g2', 'carol', 'editor')]);
    const held: HeldRequest = { kind: 'removeGrants', grantIds: ['g1'] };
    expect(shareView(state, 'bob', house, held)).toMatchObject({
      collaborators: [{ userId: 'carol' }],
      leaveGrantIds: [],
    });
  });

  test('a held invite lists the username as invited, on its own target only', () => {
    const state = stateWith([]);
    const held: HeldRequest = { kind: 'invite', target: house, username: 'bob', role: 'editor' };
    expect(shareView(state, 'alice', house, held).invited).toEqual([
      { username: 'bob', role: 'editor' },
    ]);
    expect(shareView(state, 'alice', paintFence, held).invited).toEqual([]);
    expect(shareView(state, 'alice', house, null).invited).toEqual([]);
  });
});

describe('leavingListIds', () => {
  test("the lists a held request removes the user's own grants from", () => {
    const state = stateWith([grant('g1', 'bob', 'viewer'), grant('g2', 'carol', 'editor')]);
    const leaving: HeldRequest = { kind: 'removeGrants', grantIds: ['g1'] };
    expect(leavingListIds(state, 'bob', leaving)).toEqual(new Set(['house']));
  });

  test('not when removing someone else, or with no held removal', () => {
    const state = stateWith([grant('g1', 'bob', 'viewer'), grant('g2', 'carol', 'editor')]);
    const removing: HeldRequest = { kind: 'removeGrants', grantIds: ['g2'] };
    expect(leavingListIds(state, 'bob', removing)).toEqual(new Set());
    expect(leavingListIds(state, 'bob', null)).toEqual(new Set());
  });
});

describe('hasShareActions', () => {
  test('there is something to do when the user can invite, remove someone, or leave', () => {
    const grants = [grant('g1', 'bob', 'viewer'), grant('t1', 'carol', 'viewer', paintFence)];
    expect(hasShareActions(shareView(stateWith(grants), 'alice', paintFence))).toBe(true);
    expect(hasShareActions(shareView(stateWith(grants), 'carol', paintFence))).toBe(true);
    expect(hasShareActions(shareView(stateWith(grants), 'bob', paintFence))).toBe(false);
  });
});

describe('listControls', () => {
  test('the owner and editors add tasks and edit the list; viewers and commenters only read; only the owner deletes', () => {
    const state = stateWith([
      grant('g1', 'bob', 'viewer'),
      grant('g2', 'carol', 'editor'),
      grant('g3', 'dave', 'commenter'),
    ]);
    const editor = { addTasks: true, edit: true, delete: false, share: true };
    const reader = { addTasks: false, edit: false, delete: false, share: true };
    expect(listControls(state, 'alice', 'house')).toEqual({ ...editor, delete: true });
    expect(listControls(state, 'carol', 'house')).toEqual(editor);
    expect(listControls(state, 'bob', 'house')).toEqual(reader);
    expect(listControls(state, 'dave', 'house')).toEqual(reader);
  });

  test('a list the user has no access to offers nothing', () => {
    expect(listControls(stateWith([]), 'bob', 'house')).toEqual({
      addTasks: false,
      edit: false,
      delete: false,
      share: false,
    });
  });
});

describe('tagControls', () => {
  test('the owner edits and deletes their tag, and nobody else does; there is no Share', () => {
    const state = stateWith([]);
    state.tags.set('phone', {
      id: 'phone',
      ownerId: 'alice',
      title: 'Phone',
      color: '',
      icon: '',
      createdAt: '',
    });
    const none = { edit: false, delete: false, share: false };
    expect(tagControls(state, 'alice', 'phone')).toEqual({
      edit: true,
      delete: true,
      share: false,
    });
    expect(tagControls(state, 'bob', 'phone')).toEqual(none);
    expect(tagControls(state, 'alice', 'gone')).toEqual(none);
  });
});

describe('canEditTask', () => {
  test('editors and the owner edit; a viewer does not', () => {
    const state = stateWith([grant('g1', 'bob', 'viewer'), grant('g2', 'carol', 'editor')]);
    expect(canEditTask(state, 'alice', 'fence')).toBe(true);
    expect(canEditTask(state, 'carol', 'fence')).toBe(true);
    expect(canEditTask(state, 'bob', 'fence')).toBe(false);
  });
});

describe('peopleLabel', () => {
  const keys = { you: 'share.you', someone: 'share.someone' };
  const bob: Person = { id: 'bob', username: 'bob', givenName: 'Bob', familyName: 'Jones' };

  test('the user is "you", whether or not their name is known', () => {
    expect(peopleLabel(bob, true, 'full', keys)).toEqual({ key: 'share.you' });
    expect(peopleLabel(null, true, 'short', keys)).toEqual({ key: 'share.you' });
  });

  test('someone whose name is not known yet is "someone else"', () => {
    expect(peopleLabel(null, false, 'full', keys)).toEqual({ key: 'share.someone' });
  });

  test('someone known is shown by name, with the username where there is room', () => {
    expect(peopleLabel(bob, false, 'full', keys)).toEqual({ text: 'Bob Jones (@bob)' });
    expect(peopleLabel(bob, false, 'short', keys)).toEqual({ text: 'Bob Jones' });
  });
});
