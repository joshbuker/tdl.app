import type { AppState } from '@tdl/app-core';
import { describe, expect, test } from 'vitest';
import { nextTick, shallowRef, triggerRef } from 'vue';
import type { AppViewState } from '../composables/useApp.ts';
import { createAuthGuard, followState, redirectFor } from './guards.ts';

const ready = { kind: 'ready', me: { defaultListId: 'inbox-id' } } as unknown as AppState;
const page = { meta: {} };
const loginPage = { meta: { public: true, guest: true } };
const publicPage = { meta: { public: true } };
const homePage = { meta: { home: true } };
const listAddress = { meta: { listRedirect: true }, params: { listId: 'house-id' } };
const TASK = '0193f1c2-7a3b-7c4d-8e5f-0a1b2c3d4e5f';
const taskAddress = { meta: { taskRedirect: true }, params: { taskId: TASK } };

const HOME = '/presets/inbox/list';
const home = (): string => HOME;
const synced = (): Promise<void> => Promise.resolve();
const listPath = (listId: string): string => `/presets/list-${listId}/tree`;

/** A first sync that ends when `end` is called. */
function heldSync(): { firstSync: () => Promise<void>; end: () => void } {
  let end = (): void => undefined;
  const done = new Promise<void>((resolve) => {
    end = resolve;
  });
  return { firstSync: () => done, end };
}

describe('redirectFor', () => {
  test('logged out, a page other than login goes to the login page', () => {
    expect(redirectFor({ kind: 'logged-out' }, page, home)).toBe('/login');
  });

  test('logged out, the login and sign-up pages open', () => {
    expect(redirectFor({ kind: 'logged-out' }, loginPage, home)).toBeNull();
  });

  test('logged in, any page opens', () => {
    expect(redirectFor(ready, page, home)).toBeNull();
  });

  test('logged in, the login and sign-up pages go home', () => {
    expect(redirectFor(ready, loginPage, home)).toBe(HOME);
  });

  test('logged in, a public page that is not only for guests opens', () => {
    expect(redirectFor(ready, publicPage, home)).toBeNull();
  });

  test('logged in, the home page goes where the app opens', () => {
    expect(redirectFor(ready, homePage, home)).toBe(HOME);
  });

  test('logged out, the home page goes to the login page', () => {
    expect(redirectFor({ kind: 'logged-out' }, homePage, home)).toBe('/login');
  });

  test("logged in, a task's address opens it over the page the app opens on", () => {
    expect(redirectFor(ready, taskAddress, home)).toBe(`${HOME}?task=${TASK}`);
  });

  test("logged out, a task's address goes to the login page", () => {
    expect(redirectFor({ kind: 'logged-out' }, taskAddress, home)).toBe('/login');
  });

  test('open in another tab, nothing redirects', () => {
    expect(redirectFor({ kind: 'other-tab' }, page, home)).toBeNull();
  });
});

describe('createAuthGuard', () => {
  test('waits while the app is starting, then decides', async () => {
    const state = shallowRef<AppViewState>({ kind: 'starting' });
    const guard = createAuthGuard(state, home, synced, listPath);
    let decided: string | true | undefined;
    const navigation = guard(page).then((result) => {
      decided = result;
    });
    await Promise.resolve();
    expect(decided).toBeUndefined();

    state.value = { kind: 'logged-out' };
    await navigation;
    expect(decided).toBe('/login');
  });

  test('lets the page open once the app is ready', async () => {
    const state = shallowRef<AppViewState>(ready);
    await expect(createAuthGuard(state, home, synced, listPath)(page)).resolves.toBe(true);
  });

  test('waits while the app is open in another tab, then decides', async () => {
    const state = shallowRef<AppViewState>({ kind: 'other-tab' });
    let decided: string | true | undefined;
    const navigation = createAuthGuard(
      state,
      home,
      synced,
      listPath,
    )(homePage).then((result) => {
      decided = result;
    });
    await Promise.resolve();
    expect(decided).toBeUndefined();

    state.value = ready;
    await navigation;
    expect(decided).toBe('/presets/inbox/list');
  });

  test('going home waits for the first sync', async () => {
    const state = shallowRef<AppViewState>(ready);
    const sync = heldSync();
    let decided: string | true | undefined;
    const navigation = createAuthGuard(
      state,
      home,
      sync.firstSync,
      listPath,
    )(homePage).then((result) => {
      decided = result;
    });
    await nextTick();
    expect(decided).toBeUndefined();

    sync.end();
    await navigation;
    expect(decided).toBe(HOME);
  });

  test("a list's slice address goes to its preset, once the app is ready", async () => {
    const state = shallowRef<AppViewState>({ kind: 'starting' });
    const navigation = createAuthGuard(state, home, synced, listPath)(listAddress);
    state.value = ready;
    await expect(navigation).resolves.toBe('/presets/list-house-id/tree');
  });

  test("logged out, a list's slice address goes to the login page", async () => {
    const state = shallowRef<AppViewState>({ kind: 'logged-out' });
    await expect(createAuthGuard(state, home, synced, listPath)(listAddress)).resolves.toBe(
      '/login',
    );
  });
});

describe('followState', () => {
  test('logging out in place goes to the login page', async () => {
    const state = shallowRef<AppViewState>(ready);
    const went: string[] = [];
    followState(
      state,
      () => page,
      (path) => went.push(path),
      home,
      synced,
    );
    state.value = { kind: 'logged-out' };
    await nextTick();
    expect(went).toEqual(['/login']);
  });

  test('logging in on the login page goes to the default list', async () => {
    const state = shallowRef<AppViewState>({ kind: 'logged-out' });
    const sync = heldSync();
    const went: string[] = [];
    followState(
      state,
      () => loginPage,
      (path) => went.push(path),
      home,
      sync.firstSync,
    );
    state.value = ready;
    await nextTick();
    expect(went).toEqual([]);

    sync.end();
    await sync.firstSync();
    await nextTick();
    expect(went).toEqual([HOME]);
  });

  test('changes during the first sync go home once', async () => {
    const state = shallowRef<AppViewState>({ kind: 'logged-out' });
    const sync = heldSync();
    const went: string[] = [];
    followState(
      state,
      () => loginPage,
      (path) => went.push(path),
      home,
      sync.firstSync,
    );
    state.value = ready;
    await nextTick();
    triggerRef(state);
    await nextTick();
    triggerRef(state);
    await nextTick();

    sync.end();
    await sync.firstSync();
    await nextTick();
    expect(went).toEqual([HOME]);
  });

  test('moving on during the first sync stays put', async () => {
    const state = shallowRef<AppViewState>({ kind: 'logged-out' });
    const sync = heldSync();
    let current: { meta: Record<string, unknown> } = loginPage;
    const went: string[] = [];
    followState(
      state,
      () => current,
      (path) => went.push(path),
      home,
      sync.firstSync,
    );
    state.value = ready;
    await nextTick();
    current = page;

    sync.end();
    await sync.firstSync();
    await nextTick();
    expect(went).toEqual([]);
  });

  test('changes that keep the page open move nothing', async () => {
    const state = shallowRef<AppViewState>({ kind: 'logged-out' });
    const went: string[] = [];
    followState(
      state,
      () => publicPage,
      (path) => went.push(path),
      home,
      synced,
    );
    state.value = ready;
    await nextTick();
    triggerRef(state);
    await nextTick();
    expect(went).toEqual([]);
  });

  test('leaves starting up to the navigation guard', async () => {
    const state = shallowRef<AppViewState>({ kind: 'starting' });
    const went: string[] = [];
    followState(
      state,
      () => page,
      (path) => went.push(path),
      home,
      synced,
    );
    state.value = { kind: 'logged-out' };
    await nextTick();
    state.value = { kind: 'other-tab' };
    await nextTick();
    expect(went).toEqual([]);
  });
});
