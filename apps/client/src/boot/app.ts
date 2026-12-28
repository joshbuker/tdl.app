import { defineBoot } from '#q-app';
import { AppController } from '@tdl/app-core';
import { listPresetId, type Settings } from '@tdl/domain';
import { Dark, setCssVar } from 'quasar';
import { computed, watch } from 'vue';
import backgroundUrl from '@/assets/background.webp';
import { appKey, startApp } from '@/composables/useApp.ts';
import { errorNoticesKey } from '@/composables/useNotices.ts';
import { deferredPlatform } from '@/platform/deferred-platform.ts';
import { appMode, loadPlatform, serverUrl } from '@/platform/select.ts';
import { createAuthGuard, followState } from '@/router/guards.ts';
import { backgroundStyle, darkMode, primaryColour, rootFontSize } from '@/shell/appearance.ts';
import { homePath, rememberedPath } from '@/shell/navigation.ts';
import { ErrorNotices, errorNoticeOf, notices } from '@/shell/notices.ts';

const FIRST_SYNC_WAIT_MS = 5000;

// Starts the app core without waiting, so the page can show that another tab has the app open.
export default defineBoot(({ app, router }) => {
  const mode = appMode(import.meta.env);
  const loaded = loadPlatform(mode);
  // Failures the app core reports without stopping (e.g. a held sharing request the server
  // refuses once it's made) show as error notices.
  const errorNotices = new ErrorNotices();
  const server = serverUrl(mode, import.meta.env, location.origin);
  const controller = new AppController({
    baseUrl: server,
    platform: deferredPlatform(mode === 'web' ? 'cookie' : 'token', loaded),
    onError: (error) => {
      console.error(error);
      errorNotices.show(errorNoticeOf(error));
    },
    onLinkKept: () => {
      errorNotices.show(notices.linkKept());
    },
  });
  const state = startApp(controller, async (onWaiting) => (await loaded).acquireLock(onWaiting));
  app.provide(appKey, { state, controller, serverUrl: server });
  app.provide(errorNoticesKey, errorNotices);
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

/** Applies the theme, its accent colour, the text size and background now and whenever they change. */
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
    () => Dark.isActive,
    (dark) => {
      setCssVar('primary', primaryColour(dark));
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
    [() => settings.value.background, () => Dark.isActive],
    ([background, dark]) => {
      const style = backgroundStyle(background, dark, backgroundUrl);
      for (const [property, value] of Object.entries(style)) {
        document.body.style.setProperty(property, value);
      }
    },
    immediate,
  );
}
