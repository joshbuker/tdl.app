import { DEFAULT_PRESET_VIEW, defaultViewOf, newId, resolveSettings, savedField, savedPresetId, type Id, type PresetView, type SavedPreset, type SavedPresetField } from '@tdl/domain';
import type { Replica } from '@tdl/sync';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { Network, ok, settle, startServer, type TestServer } from './acceptance/harness.ts';

const settingsOn = (device: Replica) => resolveSettings(device.state().settings, new Map());
const savedOn = (device: Replica): SavedPreset[] => [...settingsOn(device).saved.values()];

async function store(device: Replica, id: Id, fields: Partial<Record<SavedPresetField, unknown>>): Promise<void> {
  for (const [property, value] of Object.entries(fields)) ok(await device.setSetting(savedField(id, property as SavedPresetField), value));
}

describe('saved presets', () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startServer();
  });
  afterAll(async () => {
    await server.close();
  });

  const view: PresetView = { ...DEFAULT_PRESET_VIEW, filterFits: 'PT15M', sorts: [{ by: 'title', direction: 'asc' }] };

  test("one reaches the user's other device, and never another user", async () => {
    const alice = await server.signUp('alice');
    const bob = await server.signUp('bob');
    const phone = await server.device(alice);
    const laptop = await server.device(alice);
    const other = await server.device(bob);
    const id = newId();
    await store(phone, id, { base: 'all', view, title: 'Quick calls' });
    ok(await phone.setSetting('savedOrder', [id]));
    await settle(phone, laptop, other);

    expect(savedOn(laptop)).toEqual([{ id, title: 'Quick calls', base: 'all', view }]);
    expect(settingsOn(laptop).savedOrder).toEqual([id]);
    expect(defaultViewOf(settingsOn(laptop), savedPresetId(id))).toEqual(view);
    // Accepted, not refused by the server and kept only here.
    expect(phone.rejected()).toEqual([]);
    expect(savedOn(other)).toEqual([]);
    expect([...other.state().settings.keys()].filter((field) => field.startsWith('saved'))).toEqual([]);
  });

  test.each(['the deletion', 'the rename and save'])('deleted on one device, and renamed and saved on another offline, it stays deleted: %s arrives first', async (first) => {
    const user = await server.signUp(first === 'the deletion' ? 'carol' : 'dave');
    let time = Date.now();
    const now = () => time;
    const phoneNetwork = new Network();
    const laptopNetwork = new Network();
    const phone = await server.device(user, { network: phoneNetwork, now });
    const laptop = await server.device(user, { network: laptopNetwork, now });
    const id = newId();
    await store(phone, id, { base: 'today', view, title: 'Quick calls' });
    await settle(phone, laptop);
    expect(savedOn(laptop)).toHaveLength(1);

    phoneNetwork.online = false;
    laptopNetwork.online = false;
    await store(phone, id, { deleted: true });
    // Later than the deletion, which still counts.
    time += 1000;
    await store(laptop, id, { title: 'Short calls', view: { ...view, page: 'tree' } });
    expect(savedOn(phone)).toEqual([]);
    expect(savedOn(laptop).map((preset) => preset.title)).toEqual(['Short calls']);

    const [early, late] = first === 'the deletion' ? ([phoneNetwork, laptopNetwork] as const) : ([laptopNetwork, phoneNetwork] as const);
    early.online = true;
    await (early === phoneNetwork ? phone : laptop).sync();
    late.online = true;
    await settle(phone, laptop);

    for (const device of [phone, laptop]) {
      expect(device.state().settings.get(savedField(id, 'title'))).toBe('Short calls');
      expect(savedOn(device)).toEqual([]);
    }
  });
});
