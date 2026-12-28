import { contrastText, listColor, type Id } from '@tdl/domain';
import type { DeviceState } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import { tagIcon } from '../shell/list-icons.ts';
import { allTagChips, hlcTime, limitedChips, listRows, tagChips } from './task-display.ts';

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

describe('tagChips', () => {
  function tagged(taggings: [id: Id, taskId: Id, tagId: Id][]): DeviceState {
    const state = stateOf([
      { id: 'call', title: 'Call plumber' },
      { id: 'milk', title: 'Buy milk' },
    ]);
    for (const [id, title, color, icon] of [
      ['phone', 'Phone', '#ffee58', 'bell'],
      ['errands', 'Errands', '', ''],
      ['weekend', 'Weekend', '', ''],
    ] as const) {
      state.tags.set(id, { id, ownerId: 'u', title, color, icon, createdAt: at(0) });
    }
    for (const [id, taskId, tagId] of taggings) state.taggings.set(id, { id, taskId, tagId });
    return state;
  }

  const titles = (state: DeviceState, order: Id[]) =>
    tagChips(state, 'call', order).map((chip) => chip.title);

  test("a task's tags in the user's order, the rest by title", () => {
    const state = tagged([
      ['g1', 'call', 'phone'],
      ['g2', 'call', 'weekend'],
      ['g3', 'call', 'errands'],
      ['g4', 'milk', 'phone'],
    ]);
    expect(titles(state, [])).toEqual(['Errands', 'Phone', 'Weekend']);
    expect(titles(state, ['weekend'])).toEqual(['Weekend', 'Errands', 'Phone']);
    expect(tagChips(state, 'none', [])).toEqual([]);
  });

  test('each tag once, however many times it was added', () => {
    const state = tagged([
      ['g1', 'call', 'phone'],
      ['g2', 'call', 'phone'],
    ]);
    expect(titles(state, [])).toEqual(['Phone']);
  });

  test('with its icon on its colour, in the text colour that contrasts', () => {
    const state = tagged([
      ['g1', 'call', 'phone'],
      ['g2', 'call', 'errands'],
    ]);
    const color = listColor({ id: 'errands', color: '' });
    expect(tagChips(state, 'call', ['phone'])).toEqual([
      {
        id: 'phone',
        title: 'Phone',
        icon: tagIcon('bell'),
        color: '#ffee58',
        textColor: '#000000',
      },
      {
        id: 'errands',
        title: 'Errands',
        icon: tagIcon(''),
        color,
        textColor: contrastText(color),
      },
    ]);
  });
});

describe('allTagChips', () => {
  test("every tag on the device, in the user's order, with its look", () => {
    const state = stateOf([]);
    for (const [id, title] of [
      ['phone', 'Phone'],
      ['errands', 'Errands'],
    ] as const) {
      state.tags.set(id, { id, ownerId: 'u', title, color: '', icon: '', createdAt: at(0) });
    }
    expect(allTagChips(state, []).map((chip) => chip.title)).toEqual(['Errands', 'Phone']);
    expect(allTagChips(state, ['phone']).map((chip) => chip.title)).toEqual(['Phone', 'Errands']);
    expect(allTagChips(state, [])[0]?.color).toBe(listColor({ id: 'errands', color: '' }));
  });
});

describe('limitedChips', () => {
  const chips = ['Errands', 'Weekend', 'House', 'Phone'].map((title) => ({
    id: title,
    title,
    icon: '',
    color: '#000000',
    textColor: '#ffffff',
  }));

  test('no limit shows them all', () => {
    expect(limitedChips(chips, null)).toEqual({ shown: chips, hidden: [] });
  });

  test('past the limit, the rest are named', () => {
    expect(limitedChips(chips, 2)).toEqual({
      shown: chips.slice(0, 2),
      hidden: ['House', 'Phone'],
    });
    expect(limitedChips(chips.slice(0, 2), 2)).toEqual({ shown: chips.slice(0, 2), hidden: [] });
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
