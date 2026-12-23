import { listPresetId, openTarget, resolveSettings } from '@tdl/domain';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { ok, settle, startServer, type TestServer } from './harness.ts';

describe('Personalization', () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startServer();
  });
  afterAll(async () => {
    await server.close();
  });

  test('Settings follow the user', async () => {
    // Given alice's phone has the list "Home", and the start page set to it
    const alice = await server.signUp('alice');
    const phone = await server.device(alice);
    const home = ok(await phone.createList('Home'));
    ok(await phone.setSetting('start', { preset: listPresetId(home), page: null }));
    await settle(phone);

    // When she opens the app on her laptop
    const laptop = await server.device(alice);
    await settle(laptop);

    // Then it opens on "Home", on its last page used
    const settings = resolveSettings(laptop.state().settings, new Map());
    expect(openTarget(settings.start, settings, () => true)).toEqual({ preset: listPresetId(home), page: 'list' });
  });
});
