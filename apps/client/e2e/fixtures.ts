import { test as base, expect, type Page } from '@playwright/test';
import { contentChangesOf, createDb, expireSessions, type Db } from '@tdl/server/testing';

export { expect };

/** Where the home page `/` takes a logged-in user: by default, Inbox on the List page. */
export const defaultListUrl = /\/presets\/inbox\/list$/;

/** The password `signUp` gives every user. */
export const PASSWORD = 'correct horse battery staple';

/** Logs `username` in through the login page, ending on their default list. */
export async function logIn(page: Page, username: string): Promise<void> {
  await page.goto('/login');
  await page.getByRole('textbox', { name: 'Username or email' }).fill(username);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL(defaultListUrl);
}

/** Adds a task to the list on the page, and opens it. Returns the task's ID. */
export async function openNewTask(page: Page, title: string): Promise<string> {
  const newTask = page.getByRole('textbox', { name: 'New task' });
  await newTask.fill(title);
  await newTask.press('Enter');
  await expect(newTask).toHaveValue('');
  await page.getByRole('link', { name: title, exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue(title);
  return page.url().split('/').at(-1) ?? '';
}

/** Creates a list from the sidebar (from Browse, on a phone), ending on it. */
export async function createList(page: Page, title: string): Promise<void> {
  if ((page.viewportSize()?.width ?? Infinity) < 600) {
    await page
      .getByRole('navigation', { name: 'Tabs' })
      .getByRole('tab', { name: 'Browse' })
      .click();
  }
  // The Lists heading's + opens the field.
  await page.getByRole('button', { name: 'New list' }).click();
  const newList = page.getByRole('textbox', { name: 'New list' });
  await newList.fill(title);
  await newList.press('Enter');
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
}

/** Adds a task to the list on the page. */
export async function addTask(page: Page, title: string): Promise<void> {
  const newTask = page.getByRole('textbox', { name: 'New task' });
  await newTask.fill(title);
  await newTask.press('Enter');
  await expect(page.getByRole('link', { name: title, exact: true })).toBeVisible();
}

/** Invites `username` with `role` from the sharing dialog of the list or task on the page. */
export async function invite(
  page: Page,
  username: string,
  role: 'Editor' | 'Commenter' | 'Viewer',
): Promise<void> {
  await page.getByRole('button', { name: 'Share' }).click();
  const dialog = page.getByRole('dialog', { name: 'Share' });
  await dialog.getByRole('textbox', { name: 'Username' }).fill(username);
  await dialog.getByRole('radio', { name: role }).click();
  await dialog.getByRole('button', { name: 'Invite' }).click();
  await expect(dialog.getByRole('status')).toHaveText(`Invitation sent to ${username}.`);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
}

/** Accepts the invitation from `inviter`, ending on what it shares. */
export async function acceptInvitation(page: Page, inviter: string): Promise<void> {
  await page.getByRole('link', { name: 'Invitations' }).click();
  await expect(page).toHaveURL('/invitations');
  await page.getByRole('button', { name: `Accept the invitation from ${inviter}` }).click();
  await expect(page).toHaveURL(/\/(presets|tasks)\//);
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
   * Signs up `username` through the sign-up page, ending logged in on their default list. Their
   * name is `name`, or by default their username and "Tester".
   */
  signUp: (page: Page, username: string, name?: PersonName) => Promise<void>;
  /** Moves the expiry of every session of `username` into the past. */
  expireSession: (username: string) => Promise<void>;
  /** The content changes (`{ field, value }`) the server holds for a record, oldest first. */
  contentChanges: (recordId: string) => Promise<unknown[]>;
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
      await expect(page).toHaveURL(defaultListUrl);
    });
  },
  expireSession: async ({ db }, use) => {
    await use((username) => expireSessions(db, username));
  },
  contentChanges: async ({ db }, use) => {
    await use((recordId) => contentChangesOf(db, recordId));
  },
});
