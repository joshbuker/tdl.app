import type { Me } from '@tdl/app-core';
import type { Grant, Id } from '@tdl/domain';
import { materialize, type DeviceState } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import { listDeletion, tagDeletion } from './delete-display.ts';

const me: Me = { userId: 'alice', username: 'alice', defaultListId: 'inbox' };

function addList(state: DeviceState, id: Id, title: string, ownerId: Id = 'alice'): void {
  state.lists.set(id, {
    id,
    ownerId,
    title,
    color: '',
    icon: '',
    editorsCanShare: false,
    createdAt: '',
  });
}

function addTask(state: DeviceState, id: Id, listId: Id): void {
  state.tasks.set(id, {
    id,
    listId,
    title: id,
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
}

function stateWithLists(): DeviceState {
  const state = materialize([]);
  addList(state, 'inbox', 'Inbox');
  addList(state, 'groceries', 'Groceries');
  addList(state, 'house', 'House', 'bob');
  const grant: Grant = {
    id: 'g1',
    userId: 'alice',
    target: { kind: 'list', id: 'house' },
    role: 'editor',
  };
  state.grants.set(grant.id, grant);
  return state;
}

describe('listDeletion', () => {
  test('the owner moves the list to the Trash with all its tasks, done or not', () => {
    const state = stateWithLists();
    addTask(state, 'milk', 'groceries');
    addTask(state, 'eggs', 'groceries');
    addTask(state, 'other', 'inbox');
    const eggs = state.tasks.get('eggs');
    if (eggs !== undefined)
      state.tasks.set('eggs', { ...eggs, completedAt: '2026-12-01T00:00:00Z' });

    expect(listDeletion(state, me, 'groceries')).toEqual({
      kind: 'trash',
      title: 'Groceries',
      count: 2,
    });
  });

  test("the default list can't be deleted, and says so by its title", () => {
    expect(listDeletion(stateWithLists(), me, 'inbox')).toEqual({
      kind: 'default',
      title: 'Inbox',
    });
  });

  test("an editor can't delete someone else's list, and a list not on the device can't be deleted", () => {
    const state = stateWithLists();
    expect(listDeletion(state, me, 'house')).toEqual({ kind: 'none' });
    expect(listDeletion(state, me, 'missing')).toEqual({ kind: 'none' });
  });
});

describe('tagDeletion', () => {
  function stateWithTag(ownerId: Id = 'alice'): DeviceState {
    const state = stateWithLists();
    state.tags.set('phone', {
      id: 'phone',
      ownerId,
      title: 'Phone',
      color: '',
      icon: '',
      createdAt: '',
    });
    return state;
  }

  test('a tag no task has is deleted at once, held for Undo', () => {
    expect(tagDeletion(stateWithTag(), me, 'phone')).toEqual({ kind: 'unused', title: 'Phone' });
  });

  test('a tag that tasks have asks first, saying how many, each once and the Trash included', () => {
    const state = stateWithTag();
    addTask(state, 'call', 'inbox');
    state.taggings.set('g1', { id: 'g1', taskId: 'call', tagId: 'phone' });
    state.taggings.set('g2', { id: 'g2', taskId: 'call', tagId: 'phone' });
    state.trash.taggings.set('g3', { id: 'g3', taskId: 'old', tagId: 'phone' });
    expect(tagDeletion(state, me, 'phone')).toEqual({ kind: 'used', title: 'Phone', count: 2 });
  });

  test("someone else's tag, or one not on the device, can't be deleted", () => {
    expect(tagDeletion(stateWithTag('bob'), me, 'phone')).toEqual({ kind: 'none' });
    expect(tagDeletion(stateWithTag(), me, 'missing')).toEqual({ kind: 'none' });
  });
});
