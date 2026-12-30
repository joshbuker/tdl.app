import { presetField, presetView, resolveSettings, type Id, type BasePreset, type PresetView } from '@tdl/domain';
import type { Replica } from '@tdl/sync';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { ok, presetShown, settle, startServer, upcomingShown, type TestServer, type User } from './harness.ts';

const now = () => new Date().toISOString();

// "Today" is Wednesday 2026-11-18 in the user's zone (Europe/London); next Monday is 2026-11-23 and next Friday 2026-11-27.
const NOW = '2026-11-18T12:00:00Z';

describe('Filtering and sorting', () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startServer();
  });
  afterAll(async () => {
    await server.close();
  });

  /** The titles the preset shows on the user's device, from the preset's default view with `view` applied. */
  function shown(replica: Replica, user: User, preset: Exclude<BasePreset, 'upcoming'>, view: Partial<PresetView> = {}, at = NOW): string[] {
    return presetShown(replica, user, preset, at, view).tasks.map((t) => t.title);
  }

  /** The titles All Tasks shows on another of the user's devices, once this one has stored the advanced filter. */
  async function shownWith(replica: Replica, user: User, filterAdvanced: PresetView['filterAdvanced']): Promise<string[]> {
    ok(await replica.setSetting(presetField('all', 'filterAdvanced'), filterAdvanced));
    const other = await server.device(user);
    await settle(replica, other);
    return shown(other, user, 'all', presetView(resolveSettings(other.state().settings, new Map()), 'all'));
  }

  /** Each day Upcoming shows, with its entries' titles (deadlines marked). */
  function upcomingDays(replica: Replica, user: User, view: Partial<PresetView> = {}): [string, string[]][] {
    return upcomingShown(replica, user, NOW, view).days.map((d) => [d.date.toString(), d.entries.map((e) => (e.asDeadline ? `${e.task.title} (deadline)` : e.task.title))]);
  }

  async function setup(name = 'alice') {
    const alice = await server.signUp(name);
    return { alice, phone: await server.device(alice) };
  }

  test('Inbox shows the default list', async () => {
    // Given "Buy milk" is in the user's default list, and "Paint fence" is in "House"
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const house = ok(await phone.createList('House'));
    ok(await phone.createTask(alice.defaultListId, 'Buy milk'));
    ok(await phone.createTask(house, 'Paint fence'));
    await settle(phone);

    // When the user selects Inbox
    // Then only "Buy milk" is shown
    expect(shown(phone, alice, 'inbox')).toEqual(['Buy milk']);
  });

  test('Shared with me', async () => {
    // Given "bob" shared "Paint fence" directly with "alice", and she can't see its list "House"
    const alice = await server.signUp('alice');
    const bob = await server.signUp('bob');
    const bobPhone = await server.device(bob);
    const house = ok(await bobPhone.createList('House'));
    const paintFence: Id = ok(await bobPhone.createTask(house, 'Paint fence'));
    ok(await bobPhone.createTask(house, 'Fix roof'));
    await settle(bobPhone);
    await server.share(bob, { kind: 'task', id: paintFence }, alice, 'editor');
    const alicePhone = await server.device(alice);

    // When she selects Shared with me
    // Then "Paint fence" is shown, without its list
    expect(shown(alicePhone, alice, 'shared')).toEqual(['Paint fence']);
    expect([...alicePhone.state().lists.values()].map((l) => l.title)).toEqual(['Inbox']);
  });

  test('Hide completed tasks', async () => {
    // Given "Buy milk" is completed
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const milk = ok(await phone.createTask(alice.defaultListId, 'Buy milk'));
    ok(await phone.createTask(alice.defaultListId, 'Buy eggs'));
    ok(await phone.setTaskField(milk, 'completedAt', now()));
    await settle(phone);

    // When the user hides completed tasks
    // Then "Buy milk" is not shown
    expect(shown(phone, alice, 'inbox', { showCompleted: false })).toEqual(['Buy eggs']);
    expect(shown(phone, alice, 'inbox', { showCompleted: true })).toEqual(['Buy eggs', 'Buy milk']);
  });

  test('Show only next-up tasks', async () => {
    // Given "Paint fence" waits on its incomplete prerequisite "Buy paint"
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const buyPaint = ok(await phone.createTask(alice.defaultListId, 'Buy paint'));
    const paintFence = ok(await phone.createTask(alice.defaultListId, 'Paint fence'));
    expect((await phone.addLink(buyPaint, paintFence)).ok).toBe(true);
    await settle(phone);

    // When the user selects All Tasks and turns on Next up
    // Then "Paint fence" is not shown, and "Buy paint" is
    expect(shown(phone, alice, 'all', { showBlocked: false })).toEqual(['Buy paint']);
  });

  test('Today shows missed plans', async () => {
    // Given "Call plumber" was scheduled for yesterday and is incomplete, and "Buy milk" has no schedule
    const { alice, phone } = await setup();
    const plumber = ok(await phone.createTask(alice.defaultListId, 'Call plumber'));
    ok(await phone.createTask(alice.defaultListId, 'Buy milk'));
    ok(await phone.setTaskField(plumber, 'schedule', '2026-11-17'));
    await settle(phone);

    // When the user selects Today
    // Then "Call plumber" is shown, noting yesterday's date, and "Buy milk" is not
    const result = presetShown(phone, alice, 'today', NOW);
    expect(result.tasks.map((t) => t.title)).toEqual(['Call plumber']);
    expect(result.tasks[0]?.schedule).toBe('2026-11-17');
  });

  test('Today hides blocked tasks', async () => {
    // Given "Paint fence" is scheduled for today and its prerequisite "Buy paint" is incomplete
    const { alice, phone } = await setup();
    const buyPaint = ok(await phone.createTask(alice.defaultListId, 'Buy paint'));
    const paintFence = ok(await phone.createTask(alice.defaultListId, 'Paint fence'));
    expect((await phone.addLink(buyPaint, paintFence)).ok).toBe(true);
    ok(await phone.setTaskField(paintFence, 'schedule', '2026-11-18'));
    await settle(phone);

    // When the user selects Today
    // Then "Paint fence" is not shown
    expect(shown(phone, alice, 'today')).toEqual([]);

    // And once "Buy paint" is completed, "Paint fence" is shown in Today
    ok(await phone.setTaskField(buyPaint, 'completedAt', now()));
    await settle(phone);
    expect(shown(phone, alice, 'today')).toEqual(['Paint fence']);
  });

  test('Today shows tasks due today or overdue', async () => {
    // Given three tasks with no schedule, due today, yesterday and next week
    const { alice, phone } = await setup();
    const due = async (title: string, deadline: string) => {
      const id = ok(await phone.createTask(alice.defaultListId, title));
      ok(await phone.setTaskField(id, 'deadline', deadline));
    };
    await due('Renew insurance', '2026-11-18');
    await due('File taxes', '2026-11-17');
    await due('Book flights', '2026-11-25');
    await settle(phone);

    // When the user selects Today
    // Then "Renew insurance" and "File taxes" are shown, and "File taxes" is marked overdue
    const result = presetShown(phone, alice, 'today', NOW);
    // The overdue one comes first, being the more urgent.
    expect(result.tasks.map((t) => t.title)).toEqual(['File taxes', 'Renew insurance']);
    const overdue = result.tasks.filter((t) => result.dates.get(t.id)?.overdue).map((t) => t.title);
    expect(overdue).toEqual(['File taxes']);
    // And "Book flights" is not shown
  });

  test('Today shows prerequisites of a task due today', async () => {
    // Given "Buy paint" is a prerequisite of "Paint fence", due today
    const { alice, phone } = await setup();
    const buyPaint = ok(await phone.createTask(alice.defaultListId, 'Buy paint'));
    const paintFence = ok(await phone.createTask(alice.defaultListId, 'Paint fence'));
    expect((await phone.addLink(buyPaint, paintFence)).ok).toBe(true);
    ok(await phone.setTaskField(paintFence, 'deadline', '2026-11-18'));
    await settle(phone);

    // When the user selects Today
    // Then "Buy paint" is shown, with an implied deadline of today
    const result = presetShown(phone, alice, 'today', NOW);
    expect(result.tasks.map((t) => t.title)).toEqual(['Buy paint']);
    expect(result.dates.get(buyPaint)?.impliedDeadline?.value).toEqual({ kind: 'date', date: Temporal.PlainDate.from('2026-11-18') });
    // And "Paint fence" is not shown, since it is blocked
  });

  test('Upcoming shows later tasks in date order', async () => {
    // Given "Pay rent" is scheduled for today, "Call plumber" for next Friday, and "Buy milk" for tomorrow
    const { alice, phone } = await setup();
    const schedule = async (title: string, date: string) => {
      const id = ok(await phone.createTask(alice.defaultListId, title));
      ok(await phone.setTaskField(id, 'schedule', date));
    };
    await schedule('Pay rent', '2026-11-18');
    await schedule('Call plumber', '2026-11-27');
    await schedule('Buy milk', '2026-11-19');
    await settle(phone);

    // When the user selects Upcoming
    // Then "Buy milk" is shown, then "Call plumber", and "Pay rent" is not
    expect(upcomingDays(phone, alice)).toEqual([
      ['2026-11-19', ['Buy milk']],
      ['2026-11-27', ['Call plumber']],
    ]);
  });

  test('Upcoming shows deadlines', async () => {
    // Given "Book flights" has no schedule and a deadline of next Friday, and "Call plumber" is scheduled for next Friday
    const { alice, phone } = await setup();
    const flights = ok(await phone.createTask(alice.defaultListId, 'Book flights'));
    const plumber = ok(await phone.createTask(alice.defaultListId, 'Call plumber'));
    ok(await phone.setTaskField(flights, 'deadline', '2026-11-27'));
    ok(await phone.setTaskField(plumber, 'schedule', '2026-11-27'));
    await settle(phone);

    // When the user selects Upcoming
    // Then both are shown under next Friday, and "Book flights" is marked as a deadline
    expect(upcomingDays(phone, alice)).toEqual([['2026-11-27', ['Book flights (deadline)', 'Call plumber']]]);
  });

  test('Hide tasks scheduled later', async () => {
    // Given "Renew passport" in "Admin" is scheduled for next Monday, and "File receipts" in "Admin" has no schedule
    const { alice, phone } = await setup();
    const admin = ok(await phone.createList('Admin'));
    const passport = ok(await phone.createTask(admin, 'Renew passport'));
    ok(await phone.createTask(admin, 'File receipts'));
    ok(await phone.setTaskField(passport, 'schedule', '2026-11-23'));
    await settle(phone);
    const adminPreset = `list-${admin}` as const;

    // When the user selects "Admin" and hides tasks scheduled later
    // Then only "File receipts" is shown
    expect(shown(phone, alice, adminPreset, { showLater: false })).toEqual(['File receipts']);

    // And on next Monday, "Renew passport" is shown in "Admin" and in Today
    const monday = '2026-11-23T08:00:00Z';
    expect(shown(phone, alice, adminPreset, { showLater: false }, monday)).toEqual(['Renew passport', 'File receipts']);
    expect(shown(phone, alice, 'today', {}, monday)).toEqual(['Renew passport']);
  });

  test('Combine a list and a tag', async () => {
    // Given tasks in several lists and tags
    const { alice, phone } = await setup();
    const home = ok(await phone.createList('Home'));
    const weekend = ok(await phone.createTag({ title: 'Weekend' }));
    const mowLawn = ok(await phone.createTask(home, 'Mow lawn'));
    ok(await phone.createTask(home, 'Pay rent'));
    const readBook = ok(await phone.createTask(alice.defaultListId, 'Read book'));
    ok(await phone.addTag(mowLawn, weekend));
    ok(await phone.addTag(readBook, weekend));
    await settle(phone);

    // When the user selects the list "Home" and the tag @Weekend
    // Then only tasks in "Home" tagged @Weekend are shown
    expect(shown(phone, alice, 'all', { filterLists: [home], filterTags: { mode: 'any', tagIds: [weekend] } })).toEqual(['Mow lawn']);
  });

  test('Match any of the filters', async () => {
    // Given "Mow lawn" is in "Home" with no deadline, "Send invoice" is in "Work" and due today, and "Write report" is in "Work" with no deadline
    const { alice, phone } = await setup();
    const home = ok(await phone.createList('Home'));
    const work = ok(await phone.createList('Work'));
    ok(await phone.createTask(home, 'Mow lawn'));
    const invoice = ok(await phone.createTask(work, 'Send invoice'));
    ok(await phone.createTask(work, 'Write report'));
    ok(await phone.setTaskField(invoice, 'deadline', '2026-11-18'));
    await settle(phone);

    // When the user filters All Tasks by the list "Home" and the deadline Today, and switches the filters to "Any"
    // Then "Mow lawn" and "Send invoice" are shown, and "Write report" is not
    const both: Partial<PresetView> = { filterLists: [home], filterDeadline: 'today' };
    expect(shown(phone, alice, 'all', both)).toEqual([]);
    expect(shown(phone, alice, 'all', { ...both, filterMatch: 'any' })).toEqual(['Mow lawn', 'Send invoice']);
  });

  test('Nest conditions in the advanced filter', async () => {
    // Given "Mow lawn" is in "Home" and due today, "Call plumber" is in "Home" and tagged @Phone,
    // "Paint fence" is in "Home" with no deadline or tags, and "Send invoice" is in "Work" and due today
    const { alice, phone } = await setup();
    const home = ok(await phone.createList('Home'));
    const work = ok(await phone.createList('Work'));
    const phoneTag = ok(await phone.createTag({ title: 'Phone' }));
    const mowLawn = ok(await phone.createTask(home, 'Mow lawn'));
    const plumber = ok(await phone.createTask(home, 'Call plumber'));
    ok(await phone.createTask(home, 'Paint fence'));
    const invoice = ok(await phone.createTask(work, 'Send invoice'));
    for (const id of [mowLawn, invoice]) ok(await phone.setTaskField(id, 'deadline', '2026-11-18'));
    ok(await phone.addTag(plumber, phoneTag));
    await settle(phone);

    // When the user builds an advanced filter: the list is "Home", and any of: due today, or tagged @Phone
    const filterAdvanced: PresetView['filterAdvanced'] = {
      match: 'all',
      items: [
        { field: 'list', op: 'any', listIds: [home] },
        {
          match: 'any',
          items: [
            { field: 'effectiveDeadline', op: 'due', within: 'today' },
            { field: 'tags', op: 'any', tagIds: [phoneTag] },
          ],
        },
      ],
    };

    // Then "Mow lawn" and "Call plumber" are shown, and "Paint fence" and "Send invoice" are not
    expect(await shownWith(phone, alice, filterAdvanced)).toEqual(['Mow lawn', 'Call plumber']);
  });

  test('Is not', async () => {
    // Given "Mow lawn" is in "Home", and "Send invoice" is in "Work"
    const { alice, phone } = await setup();
    const home = ok(await phone.createList('Home'));
    const work = ok(await phone.createList('Work'));
    ok(await phone.createTask(home, 'Mow lawn'));
    ok(await phone.createTask(work, 'Send invoice'));
    await settle(phone);

    // When the user builds an advanced filter: the list is not "Work"
    // Then "Mow lawn" is shown, and "Send invoice" is not
    expect(await shownWith(phone, alice, { match: 'all', items: [{ field: 'list', op: 'none', listIds: [work] }] })).toEqual(['Mow lawn']);
  });

  test('Filter by several lists', async () => {
    // Given tasks in "Home", "Garden" and "Work"
    const { alice, phone } = await setup();
    const home = ok(await phone.createList('Home'));
    const garden = ok(await phone.createList('Garden'));
    const work = ok(await phone.createList('Work'));
    ok(await phone.createTask(home, 'Pay rent'));
    ok(await phone.createTask(garden, 'Mow lawn'));
    ok(await phone.createTask(work, 'Write report'));
    await settle(phone);

    // When the user filters All Tasks by the lists "Home" and "Garden"
    // Then only the tasks in "Home" and "Garden" are shown
    expect(shown(phone, alice, 'all', { filterLists: [home, garden] })).toEqual(['Pay rent', 'Mow lawn']);
  });

  test('Any never brings back blocked tasks', async () => {
    // Given "Paint fence" in "Home" is scheduled for today and waits on its incomplete prerequisite "Buy paint"
    const { alice, phone } = await setup();
    const home = ok(await phone.createList('Home'));
    const buyPaint = ok(await phone.createTask(alice.defaultListId, 'Buy paint'));
    const paintFence = ok(await phone.createTask(home, 'Paint fence'));
    ok(await phone.setTaskField(paintFence, 'schedule', '2026-11-18'));
    expect((await phone.addLink(buyPaint, paintFence)).ok).toBe(true);
    await settle(phone);

    // When the user filters Today by the list "Home" and the deadline Today, and switches the filters to "Any"
    // Then "Paint fence" is not shown
    const any: Partial<PresetView> = { filterLists: [home], filterDeadline: 'today', filterMatch: 'any' };
    expect(shown(phone, alice, 'today', any)).toEqual([]);
    // Only being blocked hides it: with Next up off, it is there.
    expect(shown(phone, alice, 'today', { ...any, showBlocked: true })).toEqual(['Paint fence']);
  });

  test('Fits in the time available', async () => {
    // Given "Call plumber" takes 10 minutes, "Write report" takes 2 hours, and "Buy milk" has no duration
    const { alice, phone } = await setup();
    const plumber = ok(await phone.createTask(alice.defaultListId, 'Call plumber'));
    const report = ok(await phone.createTask(alice.defaultListId, 'Write report'));
    ok(await phone.createTask(alice.defaultListId, 'Buy milk'));
    ok(await phone.setTaskField(plumber, 'duration', 'PT10M'));
    ok(await phone.setTaskField(report, 'duration', 'PT2H'));
    await settle(phone);

    // When the user filters for tasks that fit in 15 minutes
    // Then only "Call plumber" is shown
    expect(shown(phone, alice, 'all', { filterFits: 'PT15M' })).toEqual(['Call plumber']);
  });

  test('Filter by deadline counts implied deadlines', async () => {
    // Given "Buy paint" has no deadline and is a prerequisite of "Paint fence", due in 3 days
    const { alice, phone } = await setup();
    const buyPaint = ok(await phone.createTask(alice.defaultListId, 'Buy paint'));
    const paintFence = ok(await phone.createTask(alice.defaultListId, 'Paint fence'));
    expect((await phone.addLink(buyPaint, paintFence)).ok).toBe(true);
    ok(await phone.setTaskField(paintFence, 'deadline', '2026-11-21'));
    // And "Book flights" is due in 3 weeks, and "Mow lawn" has no deadline
    const flights = ok(await phone.createTask(alice.defaultListId, 'Book flights'));
    ok(await phone.setTaskField(flights, 'deadline', '2026-12-09'));
    ok(await phone.createTask(alice.defaultListId, 'Mow lawn'));
    await settle(phone);

    // When the user filters All Tasks for deadlines in the next 7 days
    // Then "Buy paint" and "Paint fence" are shown, and "Book flights" and "Mow lawn" are not
    expect(shown(phone, alice, 'all', { filterDeadline: 'week' })).toEqual(['Buy paint', 'Paint fence']);
  });

  test('Due today includes overdue tasks', async () => {
    // Given "File taxes" was due yesterday, "Renew insurance" is due today, and "Book flights" tomorrow
    const { alice, phone } = await setup();
    for (const [title, deadline] of [
      ['File taxes', '2026-11-17'],
      ['Renew insurance', '2026-11-18'],
      ['Book flights', '2026-11-19'],
    ] as const) {
      ok(await phone.setTaskField(ok(await phone.createTask(alice.defaultListId, title)), 'deadline', deadline));
    }
    await settle(phone);

    // When the user filters All Tasks for deadlines today
    // Then "File taxes" and "Renew insurance" are shown, and "Book flights" is not
    expect(shown(phone, alice, 'all', { filterDeadline: 'today' })).toEqual(['File taxes', 'Renew insurance']);
  });

  test('Next 7 days includes overdue tasks', async () => {
    // Given "File taxes" was due yesterday, "Renew insurance" is due in 7 days, and "Book flights" in 8 days
    const { alice, phone } = await setup();
    for (const [title, deadline] of [
      ['File taxes', '2026-11-17'],
      ['Renew insurance', '2026-11-25'],
      ['Book flights', '2026-11-26'],
    ] as const) {
      ok(await phone.setTaskField(ok(await phone.createTask(alice.defaultListId, title)), 'deadline', deadline));
    }
    await settle(phone);

    // When the user filters All Tasks for deadlines in the next 7 days
    // Then "File taxes" and "Renew insurance" are shown, and "Book flights" is not
    expect(shown(phone, alice, 'all', { filterDeadline: 'week' })).toEqual(['File taxes', 'Renew insurance']);
  });

  test('Dependency order puts prerequisites first', async () => {
    // Given "A" before "B", and an unrelated task "C"
    const { alice, phone } = await setup();
    const a = ok(await phone.createTask(alice.defaultListId, 'A'));
    const b = ok(await phone.createTask(alice.defaultListId, 'B'));
    ok(await phone.createTask(alice.defaultListId, 'C'));
    expect((await phone.addLink(a, b)).ok).toBe(true);
    await settle(phone);

    // When the user sorts by dependency order, then by title descending
    // Then "A" appears before "B"
    const byTitle: PresetView['sorts'] = [{ by: 'title', direction: 'desc' }];
    expect(shown(phone, alice, 'all', { sorts: byTitle })).toEqual(['C', 'B', 'A']);
    expect(shown(phone, alice, 'all', { sorts: [{ by: 'dependency', direction: 'asc' }, ...byTitle] })).toEqual(['C', 'A', 'B']);
  });

  test('Most-blocking first', async () => {
    // Given next-up tasks "A" blocking 3 tasks and "C" blocking none
    const { alice, phone } = await setup();
    const blocked: Id[] = [];
    for (const title of ['X', 'Y', 'Z']) blocked.push(ok(await phone.createTask(alice.defaultListId, title)));
    ok(await phone.createTask(alice.defaultListId, 'C'));
    const a = ok(await phone.createTask(alice.defaultListId, 'A'));
    for (const id of blocked) expect((await phone.addLink(a, id)).ok).toBe(true);
    await settle(phone);

    // When the user sorts by dependency order, then by blocks
    // Then "A" appears before "C"
    const sorts: PresetView['sorts'] = [
      { by: 'dependency', direction: 'asc' },
      { by: 'blocksTotal', direction: 'desc' },
    ];
    // What "A" blocks ties with "C", and stays in the order added.
    expect(shown(phone, alice, 'all', { sorts })).toEqual(['A', 'X', 'Y', 'Z', 'C']);
  });

  test('Tiebreak sorting', async () => {
    // Given two tasks with the same deadline and different titles
    const { alice, phone } = await setup();
    for (const title of ['Renew insurance', 'File taxes']) {
      ok(await phone.setTaskField(ok(await phone.createTask(alice.defaultListId, title)), 'deadline', '2026-11-20'));
    }
    await settle(phone);

    // When sorted by deadline, then by title
    // Then the two are shown in title order
    const byDeadline: PresetView['sorts'] = [{ by: 'deadline', direction: 'asc' }];
    expect(shown(phone, alice, 'all', { sorts: byDeadline })).toEqual(['Renew insurance', 'File taxes']);
    expect(shown(phone, alice, 'all', { sorts: [...byDeadline, { by: 'title', direction: 'asc' }] })).toEqual(['File taxes', 'Renew insurance']);
  });

  test('Tasks without a date come last', async () => {
    // Given "Book flights" is due next week, "File taxes" is due tomorrow, and "Mow lawn" has no deadline
    const { alice, phone } = await setup();
    ok(await phone.createTask(alice.defaultListId, 'Mow lawn'));
    const flights = ok(await phone.createTask(alice.defaultListId, 'Book flights'));
    const taxes = ok(await phone.createTask(alice.defaultListId, 'File taxes'));
    ok(await phone.setTaskField(flights, 'deadline', '2026-11-25'));
    ok(await phone.setTaskField(taxes, 'deadline', '2026-11-19'));
    await settle(phone);

    // When the user sorts All Tasks by deadline
    // Then the order is "File taxes", "Book flights", "Mow lawn"
    expect(shown(phone, alice, 'all', { sorts: [{ by: 'deadline', direction: 'asc' }] })).toEqual(['File taxes', 'Book flights', 'Mow lawn']);
    // And with the latest first, it is "Book flights", "File taxes", "Mow lawn"
    expect(shown(phone, alice, 'all', { sorts: [{ by: 'deadline', direction: 'desc' }] })).toEqual(['Book flights', 'File taxes', 'Mow lawn']);
  });

  test('Today starts with the most urgent', async () => {
    // Given "Call plumber" is scheduled for today, "Renew insurance" is due today, "Renew passport" has a prioritize date of yesterday,
    // and "Buy paint" is scheduled for today and blocks "Paint fence"
    const { alice, phone } = await setup();
    const add = async (title: string, field: 'schedule' | 'deadline' | 'prioritizeDate', date: string): Promise<Id> => {
      const id = ok(await phone.createTask(alice.defaultListId, title));
      ok(await phone.setTaskField(id, field, date));
      return id;
    };
    await add('Call plumber', 'schedule', '2026-11-18');
    await add('Renew insurance', 'deadline', '2026-11-18');
    await add('Renew passport', 'prioritizeDate', '2026-11-17');
    const buyPaint = await add('Buy paint', 'schedule', '2026-11-18');
    const paintFence = ok(await phone.createTask(alice.defaultListId, 'Paint fence'));
    expect((await phone.addLink(buyPaint, paintFence)).ok).toBe(true);
    await settle(phone);

    // When the user selects Today
    // Then the order is "Renew passport", "Renew insurance", "Buy paint", "Call plumber"
    expect(shown(phone, alice, 'today')).toEqual(['Renew passport', 'Renew insurance', 'Buy paint', 'Call plumber']);
  });

  test('Sorts order each day of Upcoming', async () => {
    // Given "Write report" is scheduled for tomorrow at 9:00, "Buy milk" for tomorrow, and "Answer mail" for the day after
    const { alice, phone } = await setup();
    for (const [title, schedule] of [
      ['Write report', '2026-11-19T09:00+00:00[Europe/London]'],
      ['Buy milk', '2026-11-19'],
      ['Answer mail', '2026-11-20'],
    ] as const) {
      ok(await phone.setTaskField(ok(await phone.createTask(alice.defaultListId, title)), 'schedule', schedule));
    }
    await settle(phone);

    // When the user sorts Upcoming by title
    // Then tomorrow shows "Buy milk", then "Write report", and "Answer mail" is still shown under the day after
    expect(upcomingDays(phone, alice, { sorts: [{ by: 'title', direction: 'asc' }] })).toEqual([
      ['2026-11-19', ['Buy milk', 'Write report']],
      ['2026-11-20', ['Answer mail']],
    ]);
  });
});
