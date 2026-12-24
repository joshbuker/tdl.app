import { dateValueText, type DateValue } from '@tdl/domain';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { datesByTitle, ok, settle, startServer, type TestServer } from './harness.ts';

// "Today" is Wednesday 2026-11-18 in the user's zone (Europe/London); "Friday" is 2026-11-20.
const NOW = '2026-11-18T12:00:00Z';
const text = (v: DateValue | null | undefined) => (v === null || v === undefined ? null : dateValueText(v));

describe('Deadlines', () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startServer();
  });
  afterAll(async () => {
    await server.close();
  });

  test('Implied deadline subtracts durations', async () => {
    // Given "A" is a prerequisite of "B", "B" takes 2 days, and "B" is due Friday
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const a = ok(await phone.createTask(alice.defaultListId, 'A'));
    const b = ok(await phone.createTask(alice.defaultListId, 'B'));
    expect((await phone.addLink(a, b)).ok).toBe(true);
    ok(await phone.setTaskField(b, 'duration', 'P2D'));
    ok(await phone.setTaskField(b, 'deadline', '2026-11-20'));
    await settle(phone);

    // Then "A" has an implied deadline of Wednesday
    const dates = datesByTitle(await server.device(alice), alice, NOW);
    expect(text(dates.get('A')?.impliedDeadline?.value)).toBe('2026-11-18');
  });

  test('Short durations keep the date', async () => {
    // Given "A" is a prerequisite of "B", "B" takes 3 hours, and "B" is due Friday with no time
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const a = ok(await phone.createTask(alice.defaultListId, 'A'));
    const b = ok(await phone.createTask(alice.defaultListId, 'B'));
    expect((await phone.addLink(a, b)).ok).toBe(true);
    ok(await phone.setTaskField(b, 'duration', 'PT3H'));
    ok(await phone.setTaskField(b, 'deadline', '2026-11-20'));
    await settle(phone);

    // Then "A" has an implied deadline of Friday, with no time
    const implied = datesByTitle(await server.device(alice), alice, NOW).get('A')?.impliedDeadline?.value;
    expect(implied?.kind).toBe('date');
    expect(text(implied)).toBe('2026-11-20');
  });

  test('Overdue task is highlighted', async () => {
    // Given an incomplete task with a deadline of yesterday
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const task = ok(await phone.createTask(alice.defaultListId, 'Pay rent'));
    ok(await phone.setTaskField(task, 'deadline', '2026-11-17'));
    await settle(phone);

    // Then it is shown as overdue
    expect(datesByTitle(await server.device(alice), alice, NOW).get('Pay rent')?.overdue).toBe(true);
  });

  test('Prerequisites inherit an implied deadline', async () => {
    // Given "Buy paint" before "Paint fence", and "Paint fence" is due Friday
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const buyPaint = ok(await phone.createTask(alice.defaultListId, 'Buy paint'));
    const paintFence = ok(await phone.createTask(alice.defaultListId, 'Paint fence'));
    expect((await phone.addLink(buyPaint, paintFence)).ok).toBe(true);
    ok(await phone.setTaskField(paintFence, 'deadline', '2026-11-20'));
    await settle(phone);

    // Then "Buy paint" shows an implied deadline of Friday
    expect(text(datesByTitle(await server.device(alice), alice, NOW).get('Buy paint')?.impliedDeadline?.value)).toBe('2026-11-20');
  });

  test('Earlier own deadline wins', async () => {
    // Given "Buy paint" is due Wednesday and blocks "Paint fence", due Friday
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const buyPaint = ok(await phone.createTask(alice.defaultListId, 'Buy paint'));
    const paintFence = ok(await phone.createTask(alice.defaultListId, 'Paint fence'));
    expect((await phone.addLink(buyPaint, paintFence)).ok).toBe(true);
    ok(await phone.setTaskField(buyPaint, 'deadline', '2026-11-18'));
    ok(await phone.setTaskField(paintFence, 'deadline', '2026-11-20'));
    await settle(phone);

    // Then "Buy paint" shows Wednesday as its deadline
    const dates = datesByTitle(await server.device(alice), alice, NOW).get('Buy paint');
    expect(text(dates?.effectiveDeadline)).toBe('2026-11-18');
    expect(dates?.impliedDeadline).toBeNull();
  });
});
