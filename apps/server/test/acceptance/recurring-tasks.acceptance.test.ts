import type { NoticeText } from '@tdl/app-core';
import type { Id, OccurrenceContext, Recurrence } from '@tdl/domain';
import type { Replica } from '@tdl/sync';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { nextUp, ok, settle, startServer, taskTitled, withUndo, type TestServer, type User } from './harness.ts';

const NOTICE: NoticeText = { key: 'undo.completed' };

/** The account's zone is Paris; `now` is fixed, so no test depends on the real clock. */
const at = (instant: string): OccurrenceContext => ({ now: Temporal.Instant.from(instant), timeZone: 'Europe/Paris' });

const weekly = (weekday: 'mon' | 'tue' | 'sat', time?: string): Recurrence => ({
  kind: 'fixed',
  unit: 'week',
  every: 1,
  weekdays: [weekday],
  ...(time === undefined ? {} : { time }),
  anchor: '2026-12-21',
});

describe('Recurring tasks', () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startServer();
  });
  afterAll(async () => {
    await server.close();
  });

  /**
   * "alice" on two devices, with a task scheduled for `schedule` (or unscheduled) that repeats by
   * `rule`, set at `setAt`; synced to both.
   */
  async function setUp(title: string, rule: Recurrence, schedule: string | null, setAt: OccurrenceContext) {
    const alice: User = await server.signUp('alice');
    const phone = await server.device(alice);
    const laptop = await server.device(alice);
    const id = ok(await phone.createTask(alice.defaultListId, title));
    if (schedule !== null) ok(await phone.setTaskField(id, 'schedule', schedule));
    ok(await phone.setRecurrence(id, rule, setAt));
    await settle(phone, laptop);
    return { alice, phone, laptop, id };
  }

  /** The task's schedule on each replica. */
  const schedules = (title: string, ...replicas: Replica[]) => replicas.map((r) => taskTitled(r, title).schedule);

  async function subtask(replica: Replica, taskId: Id, title: string): Promise<Id> {
    const result = await replica.addSubtask(taskId, title);
    if (!result.ok) expect.fail(`addSubtask failed: ${JSON.stringify(result.errors)}`);
    return result.id;
  }

  const checked = (replica: Replica, subtaskId: Id) => replica.state().subtasks.get(subtaskId)?.checked;

  test('Fixed schedule', async () => {
    // Given "Take out trash" recurs every Monday
    const monday = at('2026-12-21T09:00:00Z');
    const { phone, laptop, id } = await setUp('Take out trash', weekly('mon'), '2026-12-21', monday);

    // When the user completes it on Monday
    expect(ok(await phone.completeOccurrence(id, 'completed', monday))).toBe('2026-12-28');
    await settle(phone, laptop);

    // Then it is scheduled for the following Monday
    expect(schedules('Take out trash', phone, laptop)).toEqual(['2026-12-28', '2026-12-28']);
    expect(taskTitled(laptop, 'Take out trash').completedAt).toBeNull();
  });

  test('Interval after completion', async () => {
    // Given "Get a haircut" recurs 4 weeks after completion
    const march10 = at('2027-03-10T09:00:00Z');
    const rule: Recurrence = { kind: 'afterCompletion', unit: 'week', every: 4 };
    const { phone, laptop, id } = await setUp('Get a haircut', rule, '2027-03-03', at('2027-03-01T09:00:00Z'));

    // When the user completes it on March 10
    ok(await phone.completeOccurrence(id, 'completed', march10));
    await settle(phone, laptop);

    // Then it is scheduled for April 7
    expect(schedules('Get a haircut', phone, laptop)).toEqual(['2027-04-07', '2027-04-07']);
  });

  test('Subtasks reset', async () => {
    // Given "Do laundry" recurs every Saturday, with subtasks "Wash" and "Fold"
    const saturday = at('2026-12-26T10:00:00Z');
    const { phone, laptop, id } = await setUp('Do laundry', weekly('sat'), '2026-12-26', saturday);
    const wash = await subtask(phone, id, 'Wash');
    const fold = await subtask(phone, id, 'Fold');

    // When the user checks both subtasks and completes "Do laundry"
    ok(await phone.setSubtaskField(wash, 'checked', true));
    ok(await phone.setSubtaskField(fold, 'checked', true));
    await settle(phone, laptop);
    ok(await phone.completeOccurrence(id, 'completed', saturday));
    await settle(phone, laptop);

    // Then "Do laundry" is scheduled for the following Saturday, and "Wash" and "Fold" are unchecked
    expect(schedules('Do laundry', phone, laptop)).toEqual(['2027-01-02', '2027-01-02']);
    for (const replica of [phone, laptop]) {
      expect([checked(replica, wash), checked(replica, fold)]).toEqual([false, false]);
    }
  });

  test("Recurring tasks can't be linked", async () => {
    // Given "Take out trash" recurs every Monday
    const { alice, phone, laptop, id } = await setUp('Take out trash', weekly('mon'), '2026-12-21', at('2026-12-21T09:00:00Z'));
    const cleanGarage = ok(await phone.createTask(alice.defaultListId, 'Clean garage'));

    // When the user tries to make it a prerequisite of "Clean garage"
    const result = await phone.addLink(id, cleanGarage);
    await settle(phone, laptop);

    // Then the link is rejected with a message explaining that recurring tasks can't be linked
    expect(result).toEqual({ ok: false, rejection: { code: 'recurring', taskId: id } });
    expect(phone.state().links.size).toBe(0);
    expect(laptop.state().links.size).toBe(0);
  });

  test('Skip an occurrence', async () => {
    // Given "Water plants" repeats every Monday and is due today
    const monday = at('2026-12-21T09:00:00Z');
    const { phone, laptop, id } = await setUp('Water plants', weekly('mon'), '2026-12-21', monday);

    // When the user skips it
    ok(await phone.completeOccurrence(id, 'skipped', monday));
    await settle(phone, laptop);

    // Then it is due next Monday
    expect(schedules('Water plants', phone, laptop)).toEqual(['2026-12-28', '2026-12-28']);
    // And its history shows this occurrence as skipped, not completed
    const task = taskTitled(laptop, 'Water plants');
    expect(task.completedAt).toBeNull();
    expect(task.outcome).toEqual({ result: 'skipped', occurrence: '2026-12-21', at: '2026-12-21T09:00:00Z' });
    const outcomes = laptop.history(id).flatMap((e) => ('field' in e.change && e.change.field === 'outcome' ? [e.change.value] : []));
    expect(outcomes).toMatchObject([{ result: 'skipped', occurrence: '2026-12-21' }]);
    expect(laptop.history(id).some((e) => 'field' in e.change && e.change.field === 'completedAt')).toBe(false);
  });

  test('Completed late', async () => {
    // Given "Take out trash" recurs every Monday and was due on Monday
    const { phone, laptop, id } = await setUp('Take out trash', weekly('mon'), '2026-12-21', at('2026-12-21T09:00:00Z'));

    // When the user completes it on Wednesday
    ok(await phone.completeOccurrence(id, 'completed', at('2026-12-23T09:00:00Z')));
    await settle(phone, laptop);

    // Then it is scheduled for the coming Monday, not the Monday just passed
    expect(schedules('Take out trash', phone, laptop)).toEqual(['2026-12-28', '2026-12-28']);
  });

  test('Completed early', async () => {
    // Given "Take out trash" recurs every Monday and is due on Monday
    const saturday = at('2026-12-26T09:00:00Z');
    const { phone, laptop, id } = await setUp('Take out trash', weekly('mon'), '2026-12-28', saturday);

    // When the user completes it on the Saturday before
    ok(await phone.completeOccurrence(id, 'completed', saturday));
    await settle(phone, laptop);

    // Then it is scheduled for the Monday after the one it was due
    expect(schedules('Take out trash', phone, laptop)).toEqual(['2027-01-04', '2027-01-04']);
  });

  test('Complete forever', async () => {
    // Given "Yoga class" recurs every Tuesday
    const tuesday = at('2026-12-22T18:00:00Z');
    const { phone, laptop, id } = await setUp('Yoga class', weekly('tue'), '2026-12-22', tuesday);
    expect(nextUp(laptop)).toEqual(['Yoga class']);

    // When the user chooses Complete forever
    ok(await phone.completeForever(id, tuesday));
    await settle(phone, laptop);

    // Then "Yoga class" is complete and doesn't come back
    for (const replica of [phone, laptop]) {
      expect(taskTitled(replica, 'Yoga class')).toMatchObject({
        completedAt: '2026-12-22T18:00:00Z',
        schedule: '2026-12-22',
        outcome: { result: 'completedForever', occurrence: '2026-12-22' },
      });
      expect(nextUp(replica)).toEqual([]);
    }
  });

  test('Undo a recurring completion', async () => {
    // Given "Do laundry" recurs every Saturday, with "Wash" checked
    const saturday = at('2026-12-26T10:00:00Z');
    const { alice, phone, laptop, id } = await setUp('Do laundry', weekly('sat'), '2026-12-26', saturday);
    const wash = await subtask(phone, id, 'Wash');
    ok(await phone.setSubtaskField(wash, 'checked', true));
    await settle(phone, laptop);
    const { undo } = withUndo(server, alice, phone);

    // When the user completes it and chooses Undo
    ok(await undo.edit(NOTICE, (options) => phone.completeOccurrence(id, 'completed', saturday, options)));
    expect(schedules('Do laundry', phone)).toEqual(['2027-01-02']);
    await undo.undo();
    await settle(phone, laptop);

    // Then "Do laundry" is scheduled for this Saturday again, and "Wash" is checked
    expect(schedules('Do laundry', phone, laptop)).toEqual(['2026-12-26', '2026-12-26']);
    expect([checked(phone, wash), checked(laptop, wash)]).toEqual([true, true]);
    expect(phone.pending()).toEqual([]);
  });

  test('The last day of short months', async () => {
    // Given "Pay rent" recurs on the 31st of every month and is due January 31
    const rule: Recurrence = { kind: 'fixed', unit: 'month', every: 1, on: { day: 31 }, anchor: '2027-01-31' };
    const january31 = at('2027-01-31T09:00:00Z');
    const { phone, laptop, id } = await setUp('Pay rent', rule, '2027-01-31', january31);

    // When the user completes it
    ok(await phone.completeOccurrence(id, 'completed', january31));
    await settle(phone, laptop);

    // Then it is scheduled for February 28, and after that for March 31
    expect(schedules('Pay rent', phone, laptop)).toEqual(['2027-02-28', '2027-02-28']);
    ok(await laptop.completeOccurrence(id, 'completed', at('2027-02-28T09:00:00Z')));
    await settle(phone, laptop);
    expect(schedules('Pay rent', phone, laptop)).toEqual(['2027-03-31', '2027-03-31']);
  });

  test('A rescheduled occurrence keeps the anchor', async () => {
    // Given "Water filter" recurs every 3 months from January 15
    const rule: Recurrence = { kind: 'fixed', unit: 'month', every: 3, on: { day: 15 }, anchor: '2027-01-15' };
    const { phone, laptop, id } = await setUp('Water filter', rule, '2027-01-15', at('2027-01-10T09:00:00Z'));

    // When the user reschedules this occurrence to January 20 and completes it
    ok(await phone.setTaskField(id, 'schedule', '2027-01-20'));
    ok(await phone.completeOccurrence(id, 'completed', at('2027-01-20T09:00:00Z')));
    await settle(phone, laptop);

    // Then it is scheduled for April 15
    expect(schedules('Water filter', phone, laptop)).toEqual(['2027-04-15', '2027-04-15']);
  });

  test('A rescheduled time comes back', async () => {
    // Given "Standup" recurs every Monday at 9:00
    const { phone, laptop, id } = await setUp('Standup', weekly('mon', '09:00'), '2026-12-28T09:00+01:00[Europe/Paris]', at('2026-12-24T14:00:00Z'));

    // When the user moves this Monday's occurrence to 14:00 and completes it
    ok(await phone.setTaskField(id, 'schedule', '2026-12-28T14:00+01:00[Europe/Paris]'));
    ok(await phone.completeOccurrence(id, 'completed', at('2026-12-28T13:30:00Z')));
    await settle(phone, laptop);

    // Then it is scheduled for next Monday at 9:00
    const next = '2027-01-04T09:00+01:00[Europe/Paris]';
    expect(schedules('Standup', phone, laptop)).toEqual([next, next]);
  });

  test('Moved earlier, completed early', async () => {
    // Given "Take out trash" recurs every Monday
    const { phone, laptop, id } = await setUp('Take out trash', weekly('mon'), '2026-12-28', at('2026-12-24T14:00:00Z'));

    // When the user moves this Monday's occurrence to the Friday before and completes it on Friday
    ok(await phone.setTaskField(id, 'schedule', '2026-12-25'));
    ok(await phone.completeOccurrence(id, 'completed', at('2026-12-25T10:00:00Z')));
    await settle(phone, laptop);

    // Then it is scheduled for the Monday a week after the one it was moved from, not that Monday
    expect(schedules('Take out trash', phone, laptop)).toEqual(['2027-01-04', '2027-01-04']);
  });

  test('Adding a recurrence sets the schedule', async () => {
    // Given "Stretch" has no schedule, and it is 15:00
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const laptop = await server.device(alice);
    const stretch = ok(await phone.createTask(alice.defaultListId, 'Stretch'));
    await settle(phone, laptop);

    // When the user makes it recur every day at 9:00
    const daily: Recurrence = { kind: 'fixed', unit: 'day', every: 1, time: '09:00', anchor: '2026-12-24' };
    ok(await phone.setRecurrence(stretch, daily, at('2026-12-24T14:00:00Z')));
    await settle(phone, laptop);

    // Then it is scheduled for tomorrow at 09:00
    const tomorrow = '2026-12-25T09:00+01:00[Europe/Paris]';
    expect(schedules('Stretch', phone, laptop)).toEqual([tomorrow, tomorrow]);
    expect(taskTitled(laptop, 'Stretch')).toMatchObject({ recurrence: daily, occurrence: tomorrow });
  });
});
