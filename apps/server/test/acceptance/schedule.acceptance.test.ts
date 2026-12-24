import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { datesByTitle, ok, settle, startServer, taskTitled, type TestServer } from './harness.ts';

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
});
