import { watch, type ShallowRef, type WatchStopHandle } from 'vue';
import type { AppViewState } from '../composables/useApp.ts';
import { taskLinkPath } from '../shell/dialogs.ts';

/**
 * The part of a route the guard reads: `meta.public` marks the pages open without logging in,
 * `meta.guest` those only for logged-out users (login and sign-up), and `meta.home` the home page,
 * which goes where the app opens. `meta.listRedirect` marks `/lists/:listId`, the slice's address
 * of a list, which goes to the list's preset, and `meta.taskRedirect` marks `/tasks/:taskId`, a
 * task's link, which opens the task over the page the app opens on.
 */
export interface GuardedRoute {
  meta: Record<PropertyKey, unknown>;
  params?: Record<string, unknown>;
}

/**
 * Where a navigation must go instead, or null to let it through. Pages other than login require
 * being logged in, and a logged-in user who opens the home page, or the login or sign-up page, is
 * taken where the app opens (`home`); a task's link opens the task's dialog there.
 */
export function redirectFor(
  state: AppViewState,
  to: GuardedRoute,
  home: () => string,
): string | null {
  if (state.kind === 'logged-out' && to.meta.public !== true) return '/login';
  if (state.kind !== 'ready') return null;
  if (to.meta.home === true || to.meta.guest === true) return home();
  if (to.meta.taskRedirect === true) return taskLinkPath(String(to.params?.taskId), home());
  return null;
}

/** Whether the app doesn't know yet if the user is logged in: it's starting, or waiting for another tab. */
function undecided(state: AppViewState): boolean {
  return state.kind === 'starting' || state.kind === 'other-tab';
}

/**
 * A navigation guard. While the app is starting (or open in another tab), it waits for the app to
 * know whether the user is logged in, so nothing redirects on a guess. Before going home it waits
 * for the first sync (`firstSync` never hangs), so a new device opens where the account says.
 * `/lists/:listId` goes to `listPath(listId)` without checking the list is on the device: one
 * accepted moments ago may not have synced yet.
 */
export function createAuthGuard(
  state: ShallowRef<AppViewState>,
  home: () => string,
  firstSync: () => Promise<void>,
  listPath: (listId: string) => string,
): (to: GuardedRoute) => Promise<string | true> {
  return async (to) => {
    if (undecided(state.value)) {
      await new Promise<void>((resolve) => {
        const stop = watch(state, (current) => {
          if (undecided(current)) return;
          stop();
          resolve();
        });
      });
    }
    if (state.value.kind === 'ready' && to.meta.listRedirect === true) {
      return listPath(String(to.params?.listId));
    }
    if (redirectFor(state.value, to, home) === null) return true;
    if (state.value.kind === 'ready') await firstSync();
    return redirectFor(state.value, to, home) ?? true;
  };
}

/**
 * Moves the user when the state changes under the current page, which the guard (run only on
 * navigation) doesn't see: e.g. logging out, or a revoked session, goes to the login page, and
 * logging in on the login page goes home. Going home waits for the first sync, then decides
 * again, so a user who has moved on meanwhile stays put. Changes while the app starts are left to
 * the guard, which is still deciding the first navigation.
 */
export function followState(
  state: ShallowRef<AppViewState>,
  currentRoute: () => GuardedRoute,
  go: (path: string) => void,
  home: () => string,
  firstSync: () => Promise<void>,
): WatchStopHandle {
  // Set while waiting for the first sync before going home: the replica changes many times
  // meanwhile, and one wait is enough.
  let waiting = false;
  return watch(state, (current, previous) => {
    if (undecided(previous) || undecided(current)) return;
    const to = redirectFor(current, currentRoute(), home);
    if (to === null) return;
    if (current.kind !== 'ready') {
      go(to);
      return;
    }
    if (waiting) return;
    waiting = true;
    void firstSync().then(() => {
      waiting = false;
      const again = redirectFor(state.value, currentRoute(), home);
      if (again !== null) go(again);
    });
  });
}
