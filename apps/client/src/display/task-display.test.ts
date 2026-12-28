import type { Id } from '@tdl/domain';
import type { DeviceState } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import { hlcTime, listRows } from './task-display.ts';

const at = (n: number): string => new Date(Date.UTC(2026, 10, 13, 0, 0, n)).toISOString();

function stateOf(
  tasks: { id: Id; title: string; listId?: Id; done?: boolean; createdAt?: string }[],
  links: [id: Id, prerequisiteId: Id, postrequisiteId: Id][] = [],
): DeviceState {
  const state: DeviceState = {
    lists: new Map(),
    tasks: new Map(),
    links: new Map(),
    subtasks: new Map(),
    tags: new Map(),
    taggings: new Map(),
    deletedTagTitles: new Map(),
    grants: new Map(),
    settings: new Map(),
    trash: {
      tasks: new Map(),
      lists: new Map(),
      links: new Map(),
      subtasks: new Map(),
      taggings: new Map(),
      listMarks: new Map(),
    },
  };
  for (const [i, t] of tasks.entries()) {
    state.tasks.set(t.id, {
      id: t.id,
      listId: t.listId ?? 'inbox',
      title: t.title,
      notes: '',
      completedAt: t.done === true ? at(100) : null,
      schedule: null,
      duration: null,
      deadline: null,
      prioritizeDate: null,
      recurrence: null,
      occurrence: null,
      outcome: null,
      createdAt: t.createdAt ?? at(i),
    });
  }
  for (const [id, prerequisiteId, postrequisiteId] of links) {
    state.links.set(id, {
      id,
      prerequisiteId,
      postrequisiteId,
      kind: 'hard',
      reason: '',
      createdAt: at(0),
    });
  }
  return state;
}

describe('listRows', () => {
  test('lists the lists by title', () => {
    const state = stateOf([]);
    for (const [id, title] of [
      ['l1', 'Shed'],
      ['l2', 'Inbox'],
    ] as const) {
      state.lists.set(id, {
        id,
        title,
        ownerId: 'u',
        color: '',
        icon: '',
        editorsCanShare: false,
        createdAt: at(0),
      });
    }
    expect(listRows(state)).toEqual([
      { id: 'l2', title: 'Inbox' },
      { id: 'l1', title: 'Shed' },
    ]);
  });
});

describe('hlcTime', () => {
  test('reads the time from an HLC', () => {
    expect(hlcTime('001763000000000:000003:device').toISOString()).toBe(
      new Date(1763000000000).toISOString(),
    );
  });

  test('refuses something that is not an HLC', () => {
    expect(() => hlcTime('nope')).toThrow('invalid-hlc');
  });
});
