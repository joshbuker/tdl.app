import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { datesByTitle, ok, presetShown, settle, startServer, type TestServer } from './harness.ts';

// "Today" is Wednesday 2026-11-18 in the user's zone (Europe/London).
const NOW = '2026-11-18T12:00:00Z';

describe('Prioritize date', () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startServer();
  });
  afterAll(async () => {
    await server.close();
  });

  test('Flag after the prioritize date', async () => {
    // Given an incomplete task with a prioritize date of yesterday
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const task = ok(await phone.createTask(alice.defaultListId, 'Renew passport'));
    ok(await phone.setTaskField(task, 'prioritizeDate', '2026-11-17'));
    await settle(phone);

    // Then it is flagged as high priority
    expect(datesByTitle(await server.device(alice), alice, NOW).get('Renew passport')?.highPriority).toBe(true);
  });

  test('Flagged on the day itself', async () => {
    // Given an incomplete task with a prioritize date of today and no time
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const task = ok(await phone.createTask(alice.defaultListId, 'Renew passport'));
    ok(await phone.setTaskField(task, 'prioritizeDate', '2026-11-18'));
    await settle(phone);

    // Then it is flagged as high priority
    expect(datesByTitle(await server.device(alice), alice, NOW).get('Renew passport')?.highPriority).toBe(true);
  });

  test('Prioritize date passes to prerequisites', async () => {
    // Given "A" is a prerequisite of "B", and "B" has a prioritize date of yesterday
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const a = ok(await phone.createTask(alice.defaultListId, 'A'));
    const b = ok(await phone.createTask(alice.defaultListId, 'B'));
    expect((await phone.addLink(a, b)).ok).toBe(true);
    ok(await phone.setTaskField(b, 'prioritizeDate', '2026-11-17'));
    await settle(phone);

    // Then "A" is flagged as high priority
    expect(datesByTitle(await server.device(alice), alice, NOW).get('A')?.highPriority).toBe(true);
  });

  test('Flagged task shows in Today', async () => {
    // Given "Renew passport" has no schedule and a prioritize date of yesterday
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const task = ok(await phone.createTask(alice.defaultListId, 'Renew passport'));
    ok(await phone.setTaskField(task, 'prioritizeDate', '2026-11-17'));
    await settle(phone);

    // When the user selects Today
    // Then "Renew passport" is shown, flagged as high priority
    const today = presetShown(phone, alice, 'today', NOW);
    expect(today.tasks.map((t) => t.title)).toEqual(['Renew passport']);
    expect(today.dates.get(task)?.highPriority).toBe(true);
  });
});
