import { tagIdsOf, type Replica } from '@tdl/sync';
import type { Id, TagFilter } from '@tdl/domain';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { Network, ok, presetShown, settle, startServer, type TestServer, type User } from './harness.ts';

/** The titles of a task's tags on a device. */
const tagsOn = (replica: Replica, taskId: Id): string[] =>
  [...tagIdsOf(replica.state(), taskId)].map((id) => replica.state().tags.get(id)?.title ?? '?').sort();

/** The titles All Tasks shows on a device, filtered by tags. */
const filteredBy = (replica: Replica, user: User, filterTags: TagFilter): string[] =>
  presetShown(replica, user, 'all', '2026-11-18T12:00:00Z', { filterTags }).tasks.map((t) => t.title);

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

  test('Filter by any of several tags', async () => {
    // Given "A" is tagged @Home and "B" is tagged @Phone
    const alice = await server.signUp('alice');
    const device = await server.device(alice);
    const home = ok(await device.createTag({ title: 'Home' }));
    const phone = ok(await device.createTag({ title: 'Phone' }));
    ok(await device.addTag(ok(await device.createTask(alice.defaultListId, 'A')), home));
    ok(await device.addTag(ok(await device.createTask(alice.defaultListId, 'B')), phone));
    ok(await device.createTask(alice.defaultListId, 'C'));
    await settle(device);

    // When the user filters by @Home or @Phone with "any"
    // Then both "A" and "B" are shown
    expect(filteredBy(device, alice, { mode: 'any', tagIds: [home, phone] })).toEqual(['A', 'B']);
  });

  test('Filter by all tags', async () => {
    // Given "A" is tagged @Home and @Phone, and "B" is tagged @Home
    const alice = await server.signUp('alice');
    const device = await server.device(alice);
    const home = ok(await device.createTag({ title: 'Home' }));
    const phone = ok(await device.createTag({ title: 'Phone' }));
    const a = ok(await device.createTask(alice.defaultListId, 'A'));
    ok(await device.addTag(a, home));
    ok(await device.addTag(a, phone));
    ok(await device.addTag(ok(await device.createTask(alice.defaultListId, 'B')), home));
    await settle(device);

    // When the user filters by @Home and @Phone with "all"
    // Then only "A" is shown
    expect(filteredBy(device, alice, { mode: 'all', tagIds: [home, phone] })).toEqual(['A']);
  });

  test('Filter by no tags', async () => {
    // Given "A" is tagged @Home and "B" has no tags
    const alice = await server.signUp('alice');
    const device = await server.device(alice);
    const home = ok(await device.createTag({ title: 'Home' }));
    ok(await device.addTag(ok(await device.createTask(alice.defaultListId, 'A')), home));
    ok(await device.createTask(alice.defaultListId, 'B'));
    await settle(device);

    // When the user filters by "No tags"
    // Then only "B" is shown
    expect(filteredBy(device, alice, { mode: 'untagged' })).toEqual(['B']);
  });
});
