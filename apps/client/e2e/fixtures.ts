import { test as base, expect, type Browser, type Page } from '@playwright/test';
import { defaultPresetView, type BasePreset, type PresetView } from '@tdl/domain';
import { PROTOCOL_VERSION, type RecordRef } from '@tdl/sync';
import {
  contentChangesOf,
  createDb,
  existsOn,
  expireSessions,
  insertSettingOp,
  trashedOn,
  userIdOf,
  type Db,
} from '@tdl/server/testing';
import {
  contentOf,
  creationOf,
  operationsOf,
  taskChanges,
  type Change,
  type ServerTask,
} from './changes.ts';
import {
  acceptInvitation,
  addTask,
  createList,
  homeUrl,
  invite,
  openInbox,
  openTask,
  openTaskId,
  quickFilters,
  taskDialog,
} from './pages.ts';

export * from './changes.ts';
export * from './pages.ts';
export { expect };

/** The password `signUp` and `signUpByRequest` give every user. */
export const PASSWORD = 'correct horse battery staple';

/** Logs `username` in through the login page, ending on their default list. */
export async function logIn(page: Page, username: string): Promise<void> {
  await page.goto('/login');
  await page.getByRole('textbox', { name: 'Username or email' }).fill(username);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL(homeUrl);
  await openInbox(page);
}

/**
 * Waits until the server holds content for a record, e.g. a new task once its Undo notice has
 * gone. `contentChanges` is the fixture of that name.
 */
export async function untilOnServer(
  contentChanges: (recordId: string) => Promise<unknown[]>,
  recordId: string,
): Promise<void> {
  await expect
    .poll(async () => (await contentChanges(recordId)).length, { timeout: 10_000 })
    .toBeGreaterThan(0);
}

/**
 * Sets fields of a task straight on the server, as another device would, for tests that need dates
 * before the pages for entering them exist in the test's path (`{ schedule: '2026-11-16' }`). The
 * open page gets them through the live feed.
 */
export async function setTaskFields(
  page: Page,
  taskId: string,
  fields: Record<string, unknown>,
): Promise<void> {
  await pushChanges(page, contentOf({ type: 'task', id: taskId }, fields));
}

/**
 * Makes changes straight on the server, as one action of another device would. `origin` is the
 * server's, by default the page's own. The operations are dated `ms`, by default ahead of the
 * records' own operations, which the app made a moment ago.
 */
async function pushChanges(
  page: Page,
  changes: readonly Change[],
  { origin = new URL(page.url()).origin, ms = Date.now() + 60_000 } = {},
): Promise<void> {
  const ops = operationsOf(changes, ms);
  const reply = await page.request.post('/api/sync/push', {
    data: { ops },
    headers: { origin, 'tdl-protocol': PROTOCOL_VERSION },
  });
  expect(reply.ok()).toBe(true);
  const { results } = (await reply.json()) as { results: { status: string }[] };
  expect(results.map((r) => r.status)).toEqual(ops.map(() => 'accepted'));
}

/** The ID of the user's default list. */
async function defaultListOf(page: Page): Promise<string> {
  const me = (await (await page.request.get('/api/me')).json()) as { defaultListId: string };
  return me.defaultListId;
}

/**
 * Adds tasks, in this order, with the links between them, straight on the server, as another device
 * would: for tests that need many, or what takes long to enter. The open page gets them through the
 * live feed. Gives each task's ID by its title.
 */
export async function addOnServer(
  page: Page,
  tasks: readonly ServerTask[],
): Promise<(title: string) => string> {
  const { changes, idOf } = taskChanges(tasks, await defaultListOf(page));
  // The server takes 500 at a time.
  for (let from = 0; from < changes.length; from += 500) {
    await pushChanges(page, changes.slice(from, from + 500));
  }
  return idOf;
}

/** The IDs of the tasks made by `addTaskOnServer`, by page and title, for `addLinkOnServer`. */
const added = new WeakMap<Page, Map<string, string[]>>();

/** When it is for the page: its own clock, which a test may have set. */
const pageNow = (page: Page): Promise<number> => page.evaluate(() => Date.now());

/** The list that the create dialog would put a task in, from this page. Throws if it'd do more. */
async function listHere(page: Page): Promise<string> {
  const preset = /^\/presets\/([^/]+)\//.exec(new URL(page.url()).pathname)?.[1] ?? '';
  const filters = ['list', 'tags', 'advanced'].map((kind) => `[data-item="${kind}"].on`);
  const filtered = await quickFilters(page).locator(filters.join(', ')).count();
  if (/^(tag|saved)-/.test(preset) || filtered > 0) {
    throw new Error(
      `On ${preset} a new task also gets what the page is for or filters for: ` +
        'use addTask or openNewTask, which go through the create dialog',
    );
  }
  return preset.startsWith('list-') ? preset.slice('list-'.length) : defaultListOf(page);
}

/**
 * As `addTask`, but straight on the server, as another device would: for tests that aren't about
 * creating the task, and don't need that to be this device's own change (held for Undo, say, or not
 * sent yet). There is no notice. The task is dated by the page's clock.
 */
export async function addTaskOnServer(page: Page, title: string): Promise<void> {
  const meta = { kind: 'createTask', listId: await listHere(page) } as const;
  const { id, changes } = creationOf('task', meta, { title });
  await pushChanges(page, changes, { ms: await pageNow(page) });
  const ids = added.get(page) ?? new Map<string, string[]>();
  added.set(page, ids.set(title, [...(ids.get(title) ?? []), id]));
  // By its ID, as there may be another with the title. In the tree it can have several rows.
  const row = page.locator(`[data-task-id="${id}"]`).first();
  await expect(row.getByRole('link', { name: title, exact: true })).toBeVisible();
}

/** As `openNewTask`, but the task is added as by `addTaskOnServer`. Returns the task's ID. */
export async function openNewTaskOnServer(page: Page, title: string): Promise<string> {
  await addTaskOnServer(page, title);
  await openTask(page, title);
  return openTaskId(page);
}

/** Makes a list or tag on the server, and opens its page from the sidebar (Browse, on a phone). */
async function createEntry(page: Page, kind: 'list' | 'tag', title: string): Promise<string> {
  const meta = { kind: kind === 'list' ? 'createList' : 'createTag' } as const;
  const { id, changes } = creationOf(kind, meta, { title });
  await pushChanges(page, changes, { ms: await pageNow(page) });
  if ((page.viewportSize()?.width ?? Infinity) < 600) {
    await page
      .getByRole('navigation', { name: 'Tabs' })
      .getByRole('tab', { name: 'Browse' })
      .click();
  }
  await page.locator(`[data-${kind}-id="${id}"]`).getByRole('link').click();
  await expect(page).toHaveURL(new RegExp(`/presets/${kind}-${id}/list$`));
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  return id;
}

/**
 * As `createList`, but straight on the server, as another device would (see `addTaskOnServer`).
 * It ends on the list.
 */
export async function createListOnServer(page: Page, title: string): Promise<void> {
  await createEntry(page, 'list', title);
}

/**
 * As `createTag`, but straight on the server, as another device would (see `addTaskOnServer`).
 * It ends on the tag's page. Returns the tag's ID.
 */
export function createTagOnServer(page: Page, title: string): Promise<string> {
  return createEntry(page, 'tag', title);
}

/** The ID of the one task titled `title` that was added on this page or has a row on it. */
async function taskTitled(page: Page, title: string): Promise<string> {
  // Not by role: task detail, when open, hides the rows from assistive technology.
  const shown = await page
    .locator('[data-task-id]')
    .evaluateAll(
      (rows, title) =>
        rows
          .filter((row) => row.querySelector('a')?.textContent.trim() === title)
          .map((row) => row.getAttribute('data-task-id') ?? ''),
      title,
    );
  const [id, ...others] = new Set([...(added.get(page)?.get(title) ?? []), ...shown]);
  if (id === undefined) throw new Error(`No task ${title} was added here or has a row on the page`);
  if (others.length > 0) throw new Error(`Several tasks are titled ${title}`);
  return id;
}

/**
 * As `addLink`, but straight on the server, as another device would (see `addTaskOnServer`): links
 * the task open in task detail to the one titled `title`. The server must have both (see
 * `untilOnServer`, for one added through the app).
 */
export async function addLinkOnServer(
  page: Page,
  title: string,
  direction: 'prerequisite' | 'postrequisite' = 'prerequisite',
  kind: 'Required' | 'Preferred' = 'Required',
): Promise<void> {
  const [open, other] = [openTaskId(page), await taskTitled(page, title)];
  const [prerequisiteId, postrequisiteId] =
    direction === 'prerequisite' ? [other, open] : [open, other];
  const { changes } = creationOf(
    'link',
    { kind: 'createLink', prerequisiteId, postrequisiteId },
    kind === 'Preferred' ? { kind: 'soft' } : {},
  );
  await pushChanges(page, changes, { ms: await pageNow(page) });
  const heading = direction === 'prerequisite' ? 'Prerequisites' : 'Postrequisites';
  await expect(
    taskDialog(page)
      .getByRole('region', { name: heading })
      .getByRole('link', { name: title, exact: true }),
  ).toBeVisible();
}

/**
 * Moves a task (or a list) to the Trash straight on the server, as another device would, without the open
 * page losing focus (a second browser page would take it). The page gets it through the live feed.
 */
export async function trashOnServer(
  page: Page,
  id: string,
  type: 'task' | 'list' = 'task',
): Promise<void> {
  await pushChanges(page, [{ record: { type, id }, meta: { kind: 'trash', replaces: null } }]);
}

/**
 * Makes a required link straight on the server, as another device would, even one that closes a loop,
 * which the app refuses. The server must have both tasks (see `untilOnServer`). The open page gets
 * it through the live feed.
 */
export async function linkOnServer(
  page: Page,
  prerequisiteId: string,
  postrequisiteId: string,
): Promise<void> {
  const meta = { kind: 'createLink', prerequisiteId, postrequisiteId } as const;
  await pushChanges(page, creationOf('link', meta).changes);
}

/**
 * Puts a tag on a task straight on the server, as another device would. The server must have
 * both (see `untilOnServer`). The open page gets it through the live feed.
 */
export async function tagTask(page: Page, taskId: string, tagId: string): Promise<void> {
  await pushChanges(page, creationOf('tagging', { kind: 'createTagging', taskId, tagId }).changes);
}

/** Deletes a tag straight on the server, as another device would. */
export async function deleteTagOnServer(page: Page, tagId: string): Promise<void> {
  await pushChanges(page, [{ record: { type: 'tag', id: tagId }, meta: { kind: 'deleteTag' } }]);
}

/**
 * Alice (`page`) shares a list with bob, who gets his own browser; both open its task. Their
 * usernames are `<name>-alice` and `<name>-bob`.
 */
export async function shareTask(
  browser: Browser,
  page: Page,
  signUp: (page: Page, username: string) => Promise<void>,
  name: string,
  { title = 'Paint fence', role = 'Editor' }: { title?: string; role?: 'Editor' | 'Viewer' } = {},
): Promise<{ bob: Page; taskId: string }> {
  const bobContext = await browser.newContext();
  const bob = await bobContext.newPage();
  await signUp(bob, `${name}-bob`);
  await signUp(page, `${name}-alice`);
  await createList(page, 'House');
  await addTask(page, title);
  await invite(page, `${name}-bob`, role);
  await acceptInvitation(bob, `${name}-alice`);
  await openTask(bob, title);
  await openTask(page, title);
  return { bob, taskId: openTaskId(page) };
}

function fromSetup(name: string): string {
  const value = process.env[name];
  if (value === undefined) throw new Error(`${name} is not set: is e2e/global-setup.ts running?`);
  return value;
}

interface PersonName {
  givenName: string;
  familyName: string;
}

interface Fixtures {
  /**
   * Signs up `username` through the sign-up page, ending logged in on Inbox, their default list. Their
   * name is `name`, or by default their username and "Tester".
   */
  signUp: (page: Page, username: string, name?: PersonName) => Promise<void>;
  /**
   * As `signUp`, but the account is made by a request, which is faster: for tests that aren't
   * about a spec's scenario or about signing up.
   */
  signUpByRequest: (page: Page, username: string, name?: PersonName) => Promise<void>;
  /** Moves the expiry of every session of `username` into the past. */
  expireSession: (username: string) => Promise<void>;
  /** The content changes (`{ field, value, replaces }`) the server holds for a record, oldest first. */
  contentChanges: (recordId: string) => Promise<unknown[]>;
  /** Whether the server holds the task or list as trashed. */
  trashed: (type: 'task' | 'list', id: string) => Promise<boolean>;
  /** Whether the server still holds the task or list: false once it's permanently deleted. */
  exists: (type: 'task' | 'list', id: string) => Promise<boolean>;
  /**
   * Stores a setting of `username`'s account as another device would have, without the server's
   * validation (it refuses, e.g., a time zone it doesn't know). Takes effect when the app next loads.
   */
  insertSettingOp: (username: string, field: string, value: unknown) => Promise<void>;
  /**
   * Gives `username` a saved preset as another device would have, last in their order. Gives its ID.
   * Shows when the app next loads, or as its live feed next brings something.
   */
  insertSaved: (
    username: string,
    title: string,
    saved?: { base?: BasePreset; view?: Partial<PresetView> },
  ) => Promise<string>;
}

export const test = base.extend<Fixtures, { db: Db }>({
  baseURL: async ({}, use) => {
    await use(fromSetup('TDL_E2E_BASE_URL'));
  },
  db: [
    async ({}, use) => {
      const handle = createDb(fromSetup('TDL_E2E_DATABASE_URL'));
      await use(handle.db);
      await handle.close();
    },
    { scope: 'worker' },
  ],
  signUp: async ({}, use) => {
    await use(async (page, username, name = { givenName: username, familyName: 'Tester' }) => {
      await page.goto('/signup');
      await page.getByLabel('Username').fill(username);
      await page.getByLabel('Email').fill(`${username}@example.com`);
      await page.getByLabel('Password').fill(PASSWORD);
      await page.getByLabel('Given name').fill(name.givenName);
      await page.getByLabel('Family name').fill(name.familyName);
      await page.getByRole('checkbox', { name: 'I accept the terms of service' }).click();
      await page.getByRole('button', { name: 'Sign up' }).click();
      await expect(page).toHaveURL(homeUrl);
      await openInbox(page);
    });
  },
  signUpByRequest: async ({}, use) => {
    await use(async (page, username, name = { givenName: username, familyName: 'Tester' }) => {
      // The page may still be blank, so the server's origin comes from the setup.
      const origin = new URL(fromSetup('TDL_E2E_BASE_URL')).origin;
      // The context's request, so that the session's cookie is the page's.
      const reply = await page.context().request.post('/api/auth/sign-up/email', {
        data: {
          username,
          email: `${username}@example.com`,
          password: PASSWORD,
          ...name,
          acceptTerms: true,
        },
        headers: { origin },
      });
      if (!reply.ok()) throw new Error(`Sign-up of ${username} failed: ${await reply.text()}`);
      const { user } = (await reply.json()) as { user: { id: string } };
      // The sign-up form stores the device's time zone; without it the account would be in UTC.
      const timeZone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
      const settings: RecordRef = { type: 'settings', id: user.id };
      await pushChanges(page, contentOf(settings, { timeZone }), { origin, ms: Date.now() });
      await openInbox(page);
      // The heading shows before the first sync has brought the list; this button shows after.
      await expect(
        page.getByRole('main').getByRole('button', { name: 'Add task', exact: true }),
      ).toBeVisible();
    });
  },
  expireSession: async ({ db }, use) => {
    await use((username) => expireSessions(db, username));
  },
  contentChanges: async ({ db }, use) => {
    await use((recordId) => contentChangesOf(db, recordId));
  },
  trashed: async ({ db }, use) => {
    await use((type, id) => trashedOn(db, type, id));
  },
  exists: async ({ db }, use) => {
    await use((type, id) => existsOn(db, type, id));
  },
  insertSaved: async ({ insertSettingOp }, use) => {
    const orders = new Map<string, string[]>();
    await use(async (username, title, { base = 'all', view = {} } = {}) => {
      const id = crypto.randomUUID();
      const order = [...(orders.get(username) ?? []), id];
      orders.set(username, order);
      await insertSettingOp(username, `saved.${id}.base`, base);
      await insertSettingOp(username, `saved.${id}.view`, { ...defaultPresetView(base), ...view });
      await insertSettingOp(username, 'savedOrder', order);
      await insertSettingOp(username, `saved.${id}.title`, title);
      return id;
    });
  },
  insertSettingOp: async ({ db }, use) => {
    await use(async (username, field, value) => {
      await insertSettingOp(db, await userIdOf(db, username), field, value);
    });
  },
});
