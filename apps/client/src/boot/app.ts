import { defineBoot } from '#q-app';
import { AppController } from '@tdl/app-core';
import { listPresetId } from '@tdl/domain';
import { appKey, startApp } from '@/composables/useApp.ts';
import { deferredPlatform } from '@/platform/deferred-platform.ts';
import { appMode, loadPlatform, serverUrl } from '@/platform/select.ts';
import { createAuthGuard, followState } from '@/router/guards.ts';
import { homePath, rememberedPath } from '@/shell/navigation.ts';

const FIRST_SYNC_WAIT_MS = 5000;

// Starts the app core without waiting, so the page can show that another tab has the app open.
export default defineBoot(({ app, router }) => {
  const mode = appMode(import.meta.env);
  const loaded = loadPlatform(mode);
  const controller = new AppController({
    baseUrl: serverUrl(mode, import.meta.env, location.origin),
    platform: deferredPlatform(mode === 'web' ? 'cookie' : 'token', loaded),
  });
  const state = startApp(controller, async (onWaiting) => (await loaded).acquireLock(onWaiting));
  app.provide(appKey, { state, controller });
  // Going home waits for the first sync at most this long, so a new device opens where the
  // account says (e.g. on a list), without waiting long for a slow server.
  const firstSync = (): Promise<void> => controller.firstSync(FIRST_SYNC_WAIT_MS);
  const home = (): string => homePath(controller);
  router.beforeEach(
    createAuthGuard(state, home, firstSync, (listId) =>
      rememberedPath(listPresetId(listId), controller.settings()),
    ),
  );
  followState(
    state,
    () => router.currentRoute.value,
    (path) => {
      void router.replace(path);
    },
    home,
    firstSync,
  );
});
