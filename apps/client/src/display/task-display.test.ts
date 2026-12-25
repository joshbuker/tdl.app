import type { Id } from '@tdl/domain';
import type { DeviceState, HistoryEntry } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import { historyRows, hlcTime, listRows } from './task-display.ts';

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
    grants: new Map(),
    settings: new Map(),
    trash: {
      tasks: new Map(),
      lists: new Map(),
      links: new Map(),
      subtasks: new Map(),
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

describe('historyRows', () => {
  const entry = (opId: string, ms: number, authorId: string): HistoryEntry => ({
    opId,
    hlc: `${String(ms).padStart(15, '0')}:000000:device`,
    authorId,
    change: { field: 'title', value: opId },
    recordType: 'task',
    recordId: 't',
  });

  test('lists entries newest first, marking the ones the user made', () => {
    const rows = historyRows([entry('first', 1000, 'me'), entry('second', 2000, 'bob')], 'me');
    expect(rows.map((row) => [row.entry.opId, row.at.getTime(), row.mine])).toEqual([
      ['second', 2000, false],
      ['first', 1000, true],
    ]);
  });

  test("a recurring task's occurrence moves with its schedule, so it has no row of its own", () => {
    const field = (opId: string, ms: number, name: string): HistoryEntry => ({
      ...entry(opId, ms, 'me'),
      change: { field: name, value: '2026-12-28' },
    });
    const rows = historyRows(
      [field('schedule', 1000, 'schedule'), field('occurrence', 1000, 'occurrence')],
      'me',
    );
    expect(rows.map((row) => row.entry.opId)).toEqual(['schedule']);
  });

  test('an outcome has one line: the fields that come with it are folded in', () => {
    const field = (opId: string, ms: number, name: string, value: unknown): HistoryEntry => ({
      ...entry(opId, ms, 'me'),
      change: { field: name, value } as HistoryEntry['change'],
    });
    const rows = historyRows(
      [
        field('title', 500, 'title', 'x'),
        // Completing an occurrence: schedule, occurrence, outcome.
        field('schedule', 1000, 'schedule', '2026-12-28'),
        field('occurrence', 1001, 'occurrence', '2026-12-28'),
        field('skipped', 1002, 'outcome', { result: 'skipped', occurrence: null, at: 'x' }),
        // Complete forever: completedAt, outcome.
        field('doneAt', 5000, 'completedAt', 'now'),
        field('forever', 5001, 'outcome', {
          result: 'completedForever',
          occurrence: null,
          at: 'x',
        }),
        // A completion by hand a while before is its own line.
        field('manual', 9000, 'completedAt', 'then'),
        // Setting a rule: recurrence, schedule, occurrence.
        field('rule', 20000, 'recurrence', { kind: 'fixed' }),
        field('first', 20001, 'schedule', '2026-12-29'),
        field('firstSlot', 20002, 'occurrence', '2026-12-29'),
        field('later', 30000, 'schedule', '2026-12-30'),
      ],
      'me',
    );
    expect(rows.map((row) => row.entry.opId)).toEqual([
      'later',
      'rule',
      'manual',
      'forever',
      'skipped',
      'title',
    ]);
  });

  test('subtask changes are labelled as such, one row per change', () => {
    const sub = (opId: string, ms: number, change: HistoryEntry['change']): HistoryEntry => ({
      opId,
      hlc: `${String(ms).padStart(15, '0')}:000000:device`,
      authorId: 'me',
      change,
      recordType: 'subtask',
      recordId: 's1',
    });
    const rows = historyRows(
      [
        entry('rename', 500, 'me'),
        sub('create', 1000, { kind: 'createSubtask', taskId: 't' }),
        sub('title', 1000, { field: 'title', value: 'Charger' }),
        sub('position', 1000, { field: 'position', value: 'a0' }),
        sub('check', 2000, { field: 'checked', value: true }),
      ],
      'me',
    );
    expect(rows.map((row) => [row.entry.opId, row.label])).toEqual([
      ['check', { key: 'history.subtaskChecked', params: { title: 'Charger' } }],
      ['create', { key: 'history.subtaskAdded', params: { title: 'Charger' } }],
      ['rename', null],
    ]);
  });
});
