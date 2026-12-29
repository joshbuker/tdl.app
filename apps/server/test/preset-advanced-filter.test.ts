import { presetField, presetView, resolveSettings, type FilterGroup } from '@tdl/domain';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { Network, ok, settle, startServer, type TestServer } from './acceptance/harness.ts';

const FIELD = presetField('all', 'filterAdvanced');

describe("a preset's advanced filter", () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startServer();
  });
  afterAll(async () => {
    await server.close();
  });

  test('filters changed offline on two devices end as the newer, whole', async () => {
    const alice = await server.signUp('alice');
    const phoneNetwork = new Network();
    const laptopNetwork = new Network();
    const phone = await server.device(alice, { network: phoneNetwork });
    const laptop = await server.device(alice, { network: laptopNetwork });
    const stored = () => [phone, laptop].map((device) => presetView(resolveSettings(device.state().settings, new Map()), 'all').filterAdvanced);
    const first: FilterGroup = { match: 'all', items: [{ field: 'nextUp', op: 'yes' }] };
    ok(await phone.setSetting(FIELD, first));
    await settle(phone, laptop);
    expect(stored()).toEqual([first, first]);

    // Each adds to the same filter while offline, the laptop last.
    phoneNetwork.online = false;
    laptopNetwork.online = false;
    const older: FilterGroup = { match: 'any', items: [...first.items, { field: 'title', op: 'contains', text: 'paint' }] };
    const newer: FilterGroup = { match: 'all', items: [...first.items, { match: 'any', items: [{ field: 'repeats', op: 'no' }] }] };
    ok(await phone.setSetting(FIELD, older));
    // The clock has to move on for one to be newer.
    await new Promise((resolve) => setTimeout(resolve, 5));
    ok(await laptop.setSetting(FIELD, newer));
    await phone.sync();
    await laptop.sync();
    expect(stored()).toEqual([older, newer]);

    // The newer one arrives first, so it isn't the order of arrival that decides.
    laptopNetwork.online = true;
    await settle(laptop);
    phoneNetwork.online = true;
    await settle(phone, laptop);
    expect(stored()).toEqual([newer, newer]);
  });
});
