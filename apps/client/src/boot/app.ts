import { defineBoot } from '#q-app';
import { AppController } from '@tdl/app-core';
import { listPresetId, type Settings } from '@tdl/domain';
import { Dark } from 'quasar';
import { computed, watch } from 'vue';
import backgroundUrl from '@/assets/background.webp';
import { appKey, startApp } from '@/composables/useApp.ts';
import { deferredPlatform } from '@/platform/deferred-platform.ts';
import { appMode, loadPlatform, serverUrl } from '@/platform/select.ts';
import { createAuthGuard, followState } from '@/router/guards.ts';
import { backgroundStyle, darkMode, rootFontSize } from '@/shell/appearance.ts';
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
  applyAppearance(
    computed((): Settings => {
      void state.value;
      return controller.settings();
    }),
  );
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

/** Applies the theme, text size and background now and whenever they change. */
function applyAppearance(settings: { readonly value: Settings }): void {
  const immediate = { immediate: true };
  watch(
    () => settings.value.theme,
    (theme) => {
      Dark.set(darkMode(theme));
    },
    immediate,
  );
  watch(
    () => settings.value.textScale,
    (scale) => {
      document.documentElement.style.fontSize = rootFontSize(scale);
    },
    immediate,
  );
  watch(
    () => settings.value.background,
    (background) => {
      for (const [property, value] of Object.entries(backgroundStyle(background, backgroundUrl))) {
        document.body.style.setProperty(property, value);
      }
    },
    immediate,
  );
}
