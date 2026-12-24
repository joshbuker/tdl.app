import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { datesByTitle, ok, presetShown, settle, startServer, taskTitled, type TestServer } from './harness.ts';

// "Today" is Wednesday 2026-11-18 in the user's zone (Europe/London); Monday is 2026-11-16.
const NOW = '2026-11-18T12:00:00Z';

describe('Schedule', () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startServer();
  });
  afterAll(async () => {
    await server.close();
  });

  test('Scheduled before a prerequisite', async () => {
    // Given "Buy paint" is a prerequisite of "Paint fence"
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const buyPaint = ok(await phone.createTask(alice.defaultListId, 'Buy paint'));
    const paintFence = ok(await phone.createTask(alice.defaultListId, 'Paint fence'));
    expect((await phone.addLink(buyPaint, paintFence)).ok).toBe(true);
    // And "Buy paint" is scheduled for Wednesday
    ok(await phone.setTaskField(buyPaint, 'schedule', '2026-11-18'));

    // When the user schedules "Paint fence" for Monday
    ok(await phone.setTaskField(paintFence, 'schedule', '2026-11-16'));
    await settle(phone);

    // Then "Paint fence" is scheduled for Monday
    const laptop = await server.device(alice);
    expect(taskTitled(laptop, 'Paint fence').schedule).toBe('2026-11-16');
    // And it shows a warning that "Buy paint" is scheduled after it
    const warned = datesByTitle(laptop, alice, NOW).get('Paint fence')?.scheduledAfter;
    expect(warned).toEqual([buyPaint]);
  });

  test('Missed plan stays in Today', async () => {
    // Given "Call plumber" was scheduled for yesterday and is incomplete
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const plumber = ok(await phone.createTask(alice.defaultListId, 'Call plumber'));
    ok(await phone.setTaskField(plumber, 'schedule', '2026-11-17'));
    await settle(phone);

    // Then it is shown in Today with yesterday's date
    const today = presetShown(phone, alice, 'today', NOW);
    expect(today.tasks.map((t) => [t.title, t.schedule])).toEqual([['Call plumber', '2026-11-17']]);
    // And it is not marked overdue
    expect(today.dates.get(plumber)?.overdue).toBe(false);
  });

  test('A date is the same date for everyone', async () => {
    // Given "alice" in Tokyo and "bob" in New York can both see "Call plumber"
    const alice = await server.signUp('alice');
    const bob = await server.signUp('bob');
    const alicePhone = await server.device(alice);
    const list = ok(await alicePhone.createList('House'));
    const plumber = ok(await alicePhone.createTask(list, 'Call plumber'));
    await settle(alicePhone);
    await server.share(alice, { kind: 'list', id: list }, bob, 'editor');
    const bobPhone = await server.device(bob);

    // When "alice" schedules it for Thursday 2026-11-19
    ok(await alicePhone.setTaskField(plumber, 'schedule', '2026-11-19'));
    await settle(alicePhone, bobPhone);

    // Then both see it scheduled for Thursday 2026-11-19
    expect(taskTitled(alicePhone, 'Call plumber').schedule).toBe('2026-11-19');
    expect(taskTitled(bobPhone, 'Call plumber').schedule).toBe('2026-11-19');
    // And it is in each one's Today on that date in their own time zone (it is the 19th in both at 10:00 UTC)
    const thursday = '2026-11-19T10:00:00Z';
    expect(presetShown(alicePhone, alice, 'today', thursday, {}, 'Asia/Tokyo').tasks.map((t) => t.title)).toEqual(['Call plumber']);
    expect(presetShown(bobPhone, bob, 'today', thursday, {}, 'America/New_York').tasks.map((t) => t.title)).toEqual(['Call plumber']);
  });
});
