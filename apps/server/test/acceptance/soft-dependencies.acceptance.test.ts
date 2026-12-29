import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { ok, presetShown, settle, startServer, type TestServer } from './harness.ts';

const NOW = '2026-11-18T12:00:00Z';

describe('Soft dependencies', () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startServer();
  });
  afterAll(async () => {
    await server.close();
  });

  test('Soft prerequisite orders dependency order', async () => {
    // Given "Buy paint" is a soft prerequisite of "Paint fence", both incomplete
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const paintFence = ok(await phone.createTask(alice.defaultListId, 'Paint fence'));
    const buyPaint = ok(await phone.createTask(alice.defaultListId, 'Buy paint'));
    expect((await phone.addLink(buyPaint, paintFence, 'soft')).ok).toBe(true);
    await settle(phone);

    // When the user sorts by dependency order
    // Then "Buy paint" appears before "Paint fence"
    const { tasks } = presetShown(phone, alice, 'all', NOW, { sorts: [{ by: 'dependency', direction: 'asc' }] });
    expect(tasks.map((t) => t.title)).toEqual(['Buy paint', 'Paint fence']);
  });
});
