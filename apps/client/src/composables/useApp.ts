import type { AppController, AppState, PageMemoryView } from '@tdl/app-core';
import {
  buildGraph,
  nextUpCountByList,
  nextUpCountByTag,
  type Id,
  type Person,
  type Settings,
} from '@tdl/domain';
import type { DeviceState } from '@tdl/sync';
import {
  computed,
  inject,
  shallowRef,
  triggerRef,
  type ComputedRef,
  type InjectionKey,
  type ShallowRef,
} from 'vue';
import { leavingListIds } from '../display/sharing-display.ts';
import {
  navigationLists,
  navigationTags,
  presetNames,
  type NavigationList,
  type NavigationTag,
  type PresetNames,
} from '../shell/navigation.ts';
import { useHeld } from './useUndo.ts';

/**
 * What the UI shows: the app core's state, that the app is open in another tab, or that it
 * couldn't start (e.g. its storage can't be opened), with the reason.
 */
export type AppViewState = AppState | { kind: 'other-tab' } | { kind: 'failed'; reason: string };

/** The app core's state once it's ready: the user, their replica and Undo. */
export type ReadyState = Extract<AppState, { kind: 'ready' }>;

export interface AppContext {
  state: ShallowRef<AppViewState>;
  controller: AppController;
  /** The server's address, without a trailing slash: it also serves the web app, so links point there. */
  serverUrl: string;
}

export const appKey: InjectionKey<AppContext> = Symbol('app');

/** The app's state and controller, provided by the `app` boot file. */
export function useApp(): AppContext {
  const context = inject(appKey);
  if (context === undefined) throw new Error('app-not-provided');
  return context;
}

/**
 * The open replica's state, or null until the app is ready. It reads the app state on every
 * change: the controller triggers it in place when the replica changes, with the same object, so
 * going through the replica (which stays the same object) wouldn't pass the change on.
 */
export function deviceOf(state: ShallowRef<AppViewState>): ComputedRef<DeviceState | null> {
  return computed(() => (state.value.kind === 'ready' ? state.value.replica.state() : null));
}

/** `deviceOf` the app's state. */
export function useDevice(): ComputedRef<DeviceState | null> {
  return deviceOf(useApp().state);
}

/**
 * Takes the tab lock, then starts the app core. While another tab holds the lock, the state is
 * `other-tab`; if starting fails, it is `failed`. Returns the state at once; it follows the
 * controller from then on.
 */
export function startApp(
  controller: AppController,
  acquireLock: (onWaiting: () => void) => Promise<void>,
): ShallowRef<AppViewState> {
  const state = shallowRef<AppViewState>(controller.state());
  const follow = (): void => {
    state.value = controller.state();
    // The controller also notifies when the open replica changes, with the same state object.
    triggerRef(state);
  };
  let stop = (): void => undefined;
  void (async () => {
    await acquireLock(() => {
      state.value = { kind: 'other-tab' };
    });
    stop = controller.onChange(follow);
    follow();
    await controller.start();
  })().catch((error: unknown) => {
    console.error(error);
    // Sync failures don't reach here (the app core shows them in the sync status): this is the
    // device's storage or a bug, and the app can't run without its data, so it stops here.
    stop();
    state.value = {
      kind: 'failed',
      reason: error instanceof Error ? error.message : String(error),
    };
  });
  return state;
}

/**
 * The effective settings (see `AppController.settings`), followed as they change: the controller
 * notifies, and `startApp` triggers the state, on every change.
 */
export function useSettings(): ComputedRef<Settings> {
  const { state, controller } = useApp();
  return computed(() => {
    void state.value;
    return controller.settings();
  });
}

/**
 * What the device remembers about the pages (see `AppController.pageMemory`), followed as it
 * changes: the controller notifies, and `startApp` triggers the state.
 */
export function usePageMemory(): ComputedRef<PageMemoryView> {
  const { state, controller } = useApp();
  return computed(() => {
    void state.value;
    return controller.pageMemory();
  });
}

/**
 * Looks up the names of people the user shares with (see `AppController.person`), followed as
 * they arrive: the controller notifies when a name becomes known, and `startApp` triggers the state.
 */
export function usePeople(): ComputedRef<(id: Id) => Person | null> {
  const { state, controller } = useApp();
  return computed(() => {
    void state.value;
    return (id) => controller.person(id);
  });
}

/**
 * The lists the sidebar and Browse show (see `navigationLists`), in the user's order, without any
 * the user is leaving: none until the app is ready.
 */
export function useNavigationLists(): ComputedRef<NavigationList[]> {
  const { state, controller } = useApp();
  const device = deviceOf(state);
  const held = useHeld();
  return computed(() => {
    if (device.value === null || state.value.kind !== 'ready') return [];
    const request = held.value?.kind === 'request' ? held.value.request : null;
    const { me } = state.value;
    const leaving = leavingListIds(device.value, me.userId, request);
    const { listOrder } = controller.settings();
    const { tasks, links } = device.value;
    const counts = nextUpCountByList(buildGraph(tasks.values(), links.values()));
    return navigationLists(device.value.lists, me.defaultListId, listOrder, counts, leaving);
  });
}

/** The tags the sidebar and Browse show, in the user's order: none until the app is ready. */
export function useNavigationTags(): ComputedRef<NavigationTag[]> {
  const device = useDevice();
  const settings = useSettings();
  return computed(() => {
    if (device.value === null) return [];
    const { tasks, links, tags, taggings } = device.value;
    const graph = buildGraph(tasks.values(), links.values());
    const counts = nextUpCountByTag(graph, tags, taggings.values());
    return navigationTags(tags, settings.value.tagOrder, counts);
  });
}

/** The lists, tags and saved presets on the device, for naming presets: none until the app is ready. */
export function usePresetNames(): ComputedRef<PresetNames> {
  const device = useDevice();
  const settings = useSettings();
  return computed(() => presetNames(device.value, settings.value));
}
