import { presetField, presetView, resolveSettings, type Sort } from '@tdl/domain';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { Network, ok, settle, startServer, type TestServer } from './acceptance/harness.ts';

describe("a preset's sorts", () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startServer();
  });
  afterAll(async () => {
    await server.close();
  });

  test('sorts changed offline on two devices end as the newer', async () => {
    const alice = await server.signUp('alice');
    let time = Date.now();
    const now = () => time;
    const phoneNetwork = new Network();
    const laptopNetwork = new Network();
    const phone = await server.device(alice, { network: phoneNetwork, now });
    const laptop = await server.device(alice, { network: laptopNetwork, now });
    phoneNetwork.online = false;
    laptopNetwork.online = false;

    const older: Sort[] = [
      { by: 'title', direction: 'asc' },
      { by: 'createdAt', direction: 'desc' },
    ];
    const newer: Sort[] = [
      { by: 'deadline', direction: 'desc' },
      { by: 'title', direction: 'desc' },
    ];
    ok(await phone.setSetting(presetField('all', 'sorts'), older));
    time += 1000;
    ok(await laptop.setSetting(presetField('all', 'sorts'), newer));

    // The older change reaches the server last, and still doesn't win.
    laptopNetwork.online = true;
    await laptop.sync();
    phoneNetwork.online = true;
    await settle(phone, laptop);

    for (const device of [phone, laptop]) {
      expect(presetView(resolveSettings(device.state().settings, new Map()), 'all').sorts).toEqual(newer);
    }
  });
});
