import { presetField, presetView, resolveSettings } from '@tdl/domain';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { Network, ok, presetShown, settle, startServer, type TestServer } from './acceptance/harness.ts';

const NOW = '2026-11-18T12:00:00Z';

describe("a preset's filters", () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startServer();
  });
  afterAll(async () => {
    await server.close();
  });

  test('filters changed offline on two devices are both kept', async () => {
    const alice = await server.signUp('alice');
    const phoneNetwork = new Network();
    const laptopNetwork = new Network();
    const phone = await server.device(alice, { network: phoneNetwork });
    const laptop = await server.device(alice, { network: laptopNetwork });
    const home = ok(await phone.createList('Home'));
    await settle(phone, laptop);
    phoneNetwork.online = false;
    laptopNetwork.online = false;

    ok(await phone.setSetting(presetField('all', 'filterLists'), [home]));
    ok(await laptop.setSetting(presetField('all', 'filterDeadline'), 'today'));
    await phone.sync();
    await laptop.sync();
    phoneNetwork.online = true;
    laptopNetwork.online = true;
    await settle(phone, laptop);

    for (const device of [phone, laptop]) {
      const view = presetView(resolveSettings(device.state().settings, new Map()), 'all');
      expect(view).toMatchObject({ filterLists: [home], filterDeadline: 'today' });
    }
  });

  test('a filter by a trashed list is off until the list is restored', async () => {
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const home = ok(await phone.createList('Home'));
    ok(await phone.createTask(home, 'Mow lawn'));
    ok(await phone.createTask(alice.defaultListId, 'Buy milk'));
    await settle(phone);
    const shown = () => presetShown(phone, alice, 'all', NOW, { filterLists: [home] }).tasks.map((t) => t.title);
    expect(shown()).toEqual(['Mow lawn']);

    ok(await phone.trashList(home));
    await settle(phone);
    expect(shown()).toEqual(['Buy milk']);

    ok(await phone.restoreList(home));
    await settle(phone);
    expect(shown()).toEqual(['Mow lawn']);
  });
});
