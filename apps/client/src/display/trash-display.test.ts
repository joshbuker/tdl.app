import type { Me } from '@tdl/app-core';
import type { Grant, Id, Person, TrashMark } from '@tdl/domain';
import { materialize, type DeviceState } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import { selectedItems, trashPageView, type TrashRow } from './trash-display.ts';

const me: Me = { userId: 'alice', username: 'alice', defaultListId: 'inbox' };
const bob: Person = { id: 'bob', username: 'bob', givenName: 'Bob', familyName: 'Example' };
const people = (id: Id): Person | null => (id === 'bob' ? bob : null);

// Thursday 24 December 2026, noon in UTC; weeks start on Monday (the 21st).
const now = Temporal.Instant.from('2026-12-24T12:00:00Z');
const clock = { now, timeZone: 'UTC', weekStart: 1 };
const TODAY = '2026-12-24T09:00:00Z';
const THIS_WEEK = '2026-12-22T09:00:00Z';
const EARLIER = '2026-12-01T09:00:00Z';

const mark = (at: string, by: Id = 'alice'): TrashMark => ({ at, by });

function list(id: Id, title: string, ownerId: Id = 'alice') {
  return { id, ownerId, title, color: '', icon: '', editorsCanShare: false, createdAt: '' };
}

function task(id: Id, listId: Id, title = id) {
  return {
    id,
    listId,
    title,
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
  };
}

function grant(id: Id, userId: Id, listId: Id, role: Grant['role']): Grant {
  return { id, userId, target: { kind: 'list', id: listId }, role };
}

/** Alice's Inbox and Groceries, and bob's House shared with her as `role`. */
function state(role: Grant['role'] = 'editor'): DeviceState {
  const s = materialize([]);
  s.lists.set('inbox', list('inbox', 'Inbox'));
  s.lists.set('house', list('house', 'House', 'bob'));
  s.grants.set('g1', grant('g1', 'alice', 'house', role));
  return s;
}

const titles = (rows: TrashRow[]): string[] => rows.map((r) => r.title);

describe('trashPageView', () => {
  test('groups items into Today, This week and Earlier, newest first, leaving out empty groups', () => {
    const s = state();
    s.trash.tasks.set('milk', { ...task('milk', 'inbox', 'Buy milk'), trashed: mark(TODAY) });
    s.trash.tasks.set('bread', {
      ...task('bread', 'inbox', 'Buy bread'),
      trashed: mark('2026-12-24T11:00:00Z'),
    });
    s.trash.tasks.set('fence', {
      ...task('fence', 'house', 'Paint fence'),
      trashed: mark(EARLIER, 'bob'),
    });

    const view = trashPageView(s, me, people, clock);

    expect(view.empty).toBe(false);
    expect(view.groups.map((g) => [g.key, titles(g.rows)])).toEqual([
      ['today', ['Buy bread', 'Buy milk']],
      ['earlier', ['Paint fence']],
    ]);
  });

  test('a task row has its list, who deleted it and the days left', () => {
    const s = state();
    s.trash.tasks.set('milk', { ...task('milk', 'inbox', 'Buy milk'), trashed: mark(TODAY) });
    s.trash.tasks.set('fence', {
      ...task('fence', 'house', 'Paint fence'),
      trashed: mark(EARLIER, 'bob'),
    });
    s.trash.tasks.set('roof', {
      ...task('roof', 'house', 'Fix roof'),
      trashed: mark(EARLIER, 'carol'),
    });

    const [today, earlier] = trashPageView(s, me, people, clock).groups;

    expect(today?.rows[0]).toEqual({
      kind: 'task',
      id: 'milk',
      title: 'Buy milk',
      listTitle: 'Inbox',
      trashedBy: { key: 'trash.you' },
      daysLeft: 30,
      restorable: true,
      selectable: true,
      whyNotKey: null,
    });
    // 23 days and 3 hours ago: 6 days and 21 hours left, rounded up.
    expect(earlier?.rows.map((r) => [r.title, r.trashedBy, r.daysLeft])).toEqual([
      ['Paint fence', { text: 'Bob Example' }, 7],
      ['Fix roof', { key: 'trash.someone' }, 7],
    ]);
  });

  test('a trashed list is one row with its task count, expandable to its tasks, which restore with it', () => {
    const s = state();
    s.trash.lists.set('groceries', { ...list('groceries', 'Groceries'), trashed: mark(THIS_WEEK) });
    s.trash.tasks.set('eggs', { ...task('eggs', 'groceries', 'Eggs'), trashed: null });
    s.trash.tasks.set('bread', { ...task('bread', 'groceries', 'Bread'), trashed: null });
    // Trashed on its own earlier, by bob: it goes with its list, so it is under the list, with its days.
    s.trash.tasks.set('jam', { ...task('jam', 'groceries', 'Jam'), trashed: mark(EARLIER, 'bob') });

    const view = trashPageView(s, me, people, clock);

    expect(view.groups.map((g) => g.key)).toEqual(['thisWeek']);
    const [row] = view.groups[0]?.rows ?? [];
    expect(row).toMatchObject({
      kind: 'list',
      id: 'groceries',
      title: 'Groceries',
      taskCount: 3,
      trashedBy: { key: 'trash.you' },
      daysLeft: 28,
      restorable: true,
      selectable: true,
    });
    expect(
      row?.children?.map((c) => [c.kind, c.title, c.daysLeft, c.restorable, c.selectable]),
    ).toEqual([
      ['task', 'Bread', 28, true, false],
      ['task', 'Eggs', 28, true, false],
      ['task', 'Jam', 28, true, false],
    ]);
  });

  test('an editor of a single task sees what they can restore, and the rest dimmed with the reason', () => {
    const s = state('viewer');
    s.lists.set('garden', list('garden', 'Garden', 'bob'));
    s.tasks.set('shed', task('shed', 'garden', 'Paint shed'));
    s.grants.set('g2', {
      id: 'g2',
      userId: 'alice',
      target: { kind: 'task', id: 'weeds' },
      role: 'editor',
    });
    s.trash.tasks.set('weeds', {
      ...task('weeds', 'garden', 'Pull weeds'),
      trashed: mark(TODAY, 'bob'),
    });
    s.trash.tasks.set('fence', {
      ...task('fence', 'house', 'Paint fence'),
      trashed: mark(TODAY, 'bob'),
    });
    s.trash.lists.set('tools', { ...list('tools', 'Tools', 'bob'), trashed: mark(TODAY, 'bob') });
    s.grants.set('g3', grant('g3', 'alice', 'tools', 'editor'));
    s.trash.tasks.set('saw', { ...task('saw', 'tools', 'Saw'), trashed: null });

    const rows = trashPageView(s, me, people, clock).groups[0]?.rows ?? [];
    const byTitle = new Map(rows.map((r) => [r.title, r]));

    // An editor of the task alone can't delete it, so can't restore it either.
    expect(byTitle.get('Pull weeds')).toMatchObject({
      restorable: false,
      selectable: false,
      whyNotKey: 'trash.cantRestoreTask',
    });
    expect(byTitle.get('Paint fence')).toMatchObject({
      restorable: false,
      selectable: false,
      whyNotKey: 'trash.cantRestoreTask',
    });
    expect(byTitle.get('Tools')).toMatchObject({
      restorable: false,
      selectable: false,
      whyNotKey: 'trash.cantRestoreList',
    });
    expect(byTitle.get('Tools')?.children?.[0]).toMatchObject({
      title: 'Saw',
      restorable: false,
      whyNotKey: 'trash.cantRestoreList',
    });
  });

  test('ownCount counts what the user deleted and may delete for good, a list as one item', () => {
    const s = state('viewer');
    s.lists.set('groceries', list('groceries', 'Groceries'));
    s.trash.lists.set('groceries', { ...list('groceries', 'Groceries'), trashed: mark(TODAY) });
    s.trash.tasks.set('eggs', { ...task('eggs', 'groceries', 'Eggs'), trashed: null });
    s.trash.tasks.set('jam', { ...task('jam', 'groceries', 'Jam'), trashed: mark(EARLIER) });
    s.trash.tasks.set('milk', {
      ...task('milk', 'inbox', 'Buy milk'),
      trashed: mark('2026-12-24T08:00:00Z'),
    });
    s.trash.tasks.set('tea', { ...task('tea', 'inbox', 'Tea'), trashed: mark(TODAY, 'bob') });
    // Alice deleted it while an editor, and is now a viewer: it isn't hers to delete for good.
    s.trash.tasks.set('fence', { ...task('fence', 'house', 'Paint fence'), trashed: mark(TODAY) });

    const view = trashPageView(s, me, people, clock);

    expect(view.ownCount).toBe(2);
    expect(view.ownItems).toEqual([
      { type: 'list', id: 'groceries' },
      { type: 'task', id: 'milk' },
    ]);
  });

  test('an empty Trash', () => {
    const view = trashPageView(state(), me, people, clock);
    expect(view).toEqual({ groups: [], empty: true, ownCount: 0, ownItems: [] });
  });

  test("a task whose list isn't on the device has no list title", () => {
    const s = state();
    s.trash.tasks.set('lone', {
      ...task('lone', 'elsewhere', 'Lone task'),
      trashed: mark(TODAY, 'bob'),
    });
    const row = trashPageView(s, me, people, clock).groups[0]?.rows[0];
    expect(row?.listTitle).toBeUndefined();
  });
  test("a task granted on its own in a trashed list shows dimmed, with the list's deleter and days left", () => {
    const s = state();
    s.grants.set('g2', {
      id: 'g2',
      userId: 'alice',
      target: { kind: 'task', id: 'lone' },
      role: 'editor',
    });
    s.trash.tasks.set('lone', { ...task('lone', 'elsewhere', 'Lone task'), trashed: null });
    s.trash.listMarks.set('elsewhere', mark(EARLIER, 'bob'));
    const view = trashPageView(s, me, people, clock);
    expect(view.groups.map((g) => g.key)).toEqual(['earlier']);
    expect(view.groups[0]?.rows).toEqual([
      {
        kind: 'task',
        id: 'lone',
        title: 'Lone task',
        trashedBy: { text: 'Bob Example' },
        daysLeft: 7,
        restorable: false,
        selectable: false,
        whyNotKey: 'trash.cantRestoreTask',
      },
    ]);
    expect(view.ownCount).toBe(0);
  });
});

describe('selectedItems', () => {
  test('keeps only selected rows still on the page and selectable, in page order', () => {
    const s = state('viewer');
    s.trash.tasks.set('milk', { ...task('milk', 'inbox', 'Buy milk'), trashed: mark(TODAY) });
    s.trash.tasks.set('tea', { ...task('tea', 'inbox', 'Tea'), trashed: mark(EARLIER) });
    s.trash.tasks.set('fence', {
      ...task('fence', 'house', 'Paint fence'),
      trashed: mark(TODAY, 'bob'),
    });
    const view = trashPageView(s, me, people, clock);

    const keys = new Set(['task:tea', 'task:milk', 'task:fence', 'task:gone', 'list:milk']);

    expect(selectedItems(view, keys)).toEqual([
      { type: 'task', id: 'milk' },
      { type: 'task', id: 'tea' },
    ]);
  });
});
