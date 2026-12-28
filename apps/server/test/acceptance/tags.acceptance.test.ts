import { tagIdsOf, type Replica } from '@tdl/sync';
import type { Id } from '@tdl/domain';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { Network, ok, settle, startServer, type TestServer } from './harness.ts';

/** The titles of a task's tags on a device. */
const tagsOn = (replica: Replica, taskId: Id): string[] =>
  [...tagIdsOf(replica.state(), taskId)].map((id) => replica.state().tags.get(id)?.title ?? '?').sort();

describe('Tags', () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startServer();
  });
  afterAll(async () => {
    await server.close();
  });

  test('Tags added at the same time are all kept', async () => {
    // Given "alice" has two devices, both offline, and "Paint fence" has no tags
    const alice = await server.signUp('alice');
    const phoneNetwork = new Network();
    const laptopNetwork = new Network();
    const phone = await server.device(alice, { network: phoneNetwork });
    const laptop = await server.device(alice, { network: laptopNetwork });
    const paintFence = ok(await phone.createTask(alice.defaultListId, 'Paint fence'));
    const house = ok(await phone.createTag({ title: 'House' }));
    const weekend = ok(await phone.createTag({ title: 'Weekend' }));
    await settle(phone, laptop);
    expect(laptop.state().tags.size).toBe(2);
    phoneNetwork.online = false;
    laptopNetwork.online = false;

    // When she tags it @House on one and @Weekend on the other, and both sync
    ok(await phone.addTag(paintFence, house));
    ok(await laptop.addTag(paintFence, weekend));
    await phone.sync();
    await laptop.sync();
    expect(tagsOn(phone, paintFence)).toEqual(['House']);
    expect(tagsOn(laptop, paintFence)).toEqual(['Weekend']);
    phoneNetwork.online = true;
    laptopNetwork.online = true;
    await settle(phone, laptop);

    // Then "Paint fence" is tagged @House and @Weekend
    for (const device of [phone, laptop, await server.device(alice)]) {
      expect(tagsOn(device, paintFence)).toEqual(['House', 'Weekend']);
    }
  });
});
