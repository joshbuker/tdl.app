import { type Page } from '@playwright/test';
import { createList, homeUrl, expect, openNewTask, test, untilOnServer } from './fixtures.ts';

// The login and sign-up pages, beyond the spec's scenarios.

test('signing up ends logged in on the default list', async ({ page, signUp }) => {
  await signUp(page, 'pages-signup');
  await expect(page.getByRole('textbox', { name: 'Username or email' })).toBeHidden();
});

/** How long the first pull is held back: long enough to move on before it ends. */
const HOLD_MS = 3000;

/** Holds the device's first pull back, so its first sync ends a while after it is logged in. */
async function holdFirstPull(page: Page): Promise<void> {
  let held = false;
  await page.route('**/api/sync/pull**', async (route) => {
    if (!held) {
      held = true;
      await new Promise((resolve) => setTimeout(resolve, HOLD_MS));
    }
    await route.continue();
  });
}

/**
 * While the first sync is still held back (the app waits for it before going home, so the page is
 * still `from`), opens a new list from the sidebar. Then checks that nothing takes the user back
 * once the first sync is over.
 */
async function staysOnNewList(page: Page, from: string): Promise<void> {
  await expect(page.getByRole('button', { name: 'New list' })).toBeVisible();
  await expect(page).toHaveURL(from);
  await createList(page, 'House');
  const houseUrl = page.url();
  await page.waitForTimeout(HOLD_MS + 1000);
  await expect(page).toHaveURL(houseUrl);
  await expect(page.getByRole('heading', { name: 'House' })).toBeVisible();
}

test('moving on after signing up, during the first sync, stays put', async ({ page }) => {
  await holdFirstPull(page);
  await page.goto('/signup');
  await page.getByLabel('Username').fill('pages-slow-signup');
  await page.getByLabel('Email').fill('pages-slow-signup@example.com');
  await page.getByLabel('Password').fill('correct horse battery staple');
  await page.getByLabel('Given name').fill('Slow');
  await page.getByLabel('Family name').fill('Sync');
  await page.getByRole('checkbox', { name: 'I accept the terms of service' }).click();
  await page.getByRole('button', { name: 'Sign up' }).click();
  await staysOnNewList(page, '/signup');
});

test('moving on after logging in, during the first sync, stays put', async ({
  browser,
  page,
  signUp,
}) => {
  await signUp(page, 'pages-slow-login');
  const fresh = await browser.newPage();
  await holdFirstPull(fresh);
  await fresh.goto('/login');
  await fresh.getByRole('textbox', { name: 'Username or email' }).fill('pages-slow-login');
  await fresh.getByLabel('Password').fill('correct horse battery staple');
  await fresh.getByRole('button', { name: 'Log in' }).click();
  await staysOnNewList(fresh, '/login');
  await fresh.close();
});

test('logging in ends on the page the app opens on', async ({ page, browser, signUp }) => {
  await signUp(page, 'pages-login');
  const fresh = await browser.newPage();
  await fresh.goto('/login');
  await fresh.getByLabel('Username or email').fill('pages-login');
  await fresh.getByLabel('Password').fill('correct horse battery staple');
  await fresh.getByRole('button', { name: 'Log in' }).click();
  await expect(fresh).toHaveURL(homeUrl);
  await fresh.close();
});

test('a wrong password shows why', async ({ page, signUp, browser }) => {
  await signUp(page, 'pages-wrong');
  const fresh = await browser.newPage();
  await fresh.goto('/login');
  await fresh.getByLabel('Username or email').fill('pages-wrong');
  await fresh.getByLabel('Password').fill('not the password');
  await fresh.getByRole('button', { name: 'Log in' }).click();
  await expect(fresh.getByRole('alert')).toHaveText('Wrong username or password.');
  await expect(fresh).toHaveURL('/login');
  await fresh.close();
});

test('sign-up shows field errors on their fields', async ({ page, signUp, browser }) => {
  await signUp(page, 'pages-taken');
  const fresh = await browser.newPage();
  await fresh.goto('/signup');
  await fresh.getByLabel('Username').fill('pages-taken');
  await fresh.getByLabel('Email').fill('someone-else@example.com');
  await fresh.getByLabel('Password').fill('correct horse battery staple');
  await fresh.getByLabel('Given name').fill('Someone');
  await fresh.getByLabel('Family name').fill('Else');
  await fresh.getByRole('button', { name: 'Sign up' }).click();
  await expect(fresh.getByText('This is already taken.')).toBeVisible();
  await expect(fresh.getByText('This is required.')).toBeVisible();
  await expect(fresh).toHaveURL('/signup');
  await fresh.close();
});

test('an expired session no longer works', async ({ page, signUp, expireSession }) => {
  await signUp(page, 'pages-expired');
  expect((await page.request.get('/api/me')).status()).toBe(200);
  await expireSession('pages-expired');
  expect((await page.request.get('/api/me')).status()).toBe(401);
});

test('logging out from the menu ends on the login page', async ({ page, signUp }) => {
  await signUp(page, 'pages-log-out');
  // With a change still on its way (sign-up sets the time zone), logging out would warn first.
  await expect(page.getByRole('status', { name: 'Sync status' })).toContainText('Synced');
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Log out' }).click();
  await expect(page).toHaveURL('/login');
  await page.goto('/');
  await expect(page).toHaveURL('/login');
});

test('logging out with unsynced changes warns first', async ({
  page,
  signUp,
  expireSession,
  contentChanges,
}) => {
  await signUp(page, 'pages-log-out-unsynced');
  // The new task is held for Undo, then synced, before the session expires.
  await untilOnServer(contentChanges, await openNewTask(page, 'Paint fence'));
  await expireSession('pages-log-out-unsynced');
  const title = page.getByRole('textbox', { name: 'Title' });
  await title.fill('Paint the fence');
  await title.press('Enter');

  const session = page.getByRole('dialog', { name: 'Log in again' });
  await session.getByRole('button', { name: 'Log out' }).click();
  const warning = page.getByRole('dialog', { name: 'Unsynced changes' });
  await expect(warning).toContainText("1 change hasn't synced yet.");
  await expect(session).toBeHidden();

  // Logging in again closes the warning, and the log-in dialog comes back.
  await warning.getByRole('button', { name: 'Log in again' }).click();
  await expect(warning).toBeHidden();
  await expect(session).toBeVisible();

  await session.getByRole('button', { name: 'Log out' }).click();
  await warning.getByRole('button', { name: 'Discard and log out' }).click();
  await expect(page).toHaveURL('/login');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('notes typed just before logging out count as unsynced, so the app asks first', async ({
  page,
  signUp,
  expireSession,
  contentChanges,
}) => {
  await signUp(page, 'pages-typed-logout');
  const taskId = await openNewTask(page, 'Paint fence');
  await untilOnServer(contentChanges, taskId);
  await expireSession('pages-typed-logout');
  await page.reload();
  const session = page.getByRole('dialog', { name: 'Log in again' });
  await expect(session).toBeVisible();

  // The page stays usable, and the notes wait a second before they're saved.
  await page.getByRole('textbox', { name: 'Notes' }).fill('Use the blue paint');
  await session.getByRole('button', { name: 'Log out' }).click();
  const warning = page.getByRole('dialog', { name: 'Unsynced changes' });
  await expect(warning).toContainText("1 change hasn't synced yet");
  await warning.getByRole('button', { name: 'Log in again' }).click();
  await expect(page.getByText('Use the blue paint')).toBeVisible();
});

test("logging out says so while the server doesn't answer, and gives up waiting", async ({
  page,
  signUp,
}) => {
  await signUp(page, 'pages-slow-logout');
  await expect(page.getByRole('status', { name: 'Sync status' })).toContainText('Synced');
  let asked = 0;
  await page.route('**/api/auth/sign-out', () => {
    asked += 1; // Never answered.
  });
  await page.goto('/settings/account');
  await page.getByRole('main').getByRole('button', { name: 'Log out' }).click();
  await expect(page.getByRole('dialog', { name: 'Logging out…' })).toBeVisible();
  await expect(page).toHaveURL(/\/login/, { timeout: 10_000 });
  await expect(page.getByRole('dialog', { name: 'Logging out…' })).toBeHidden();
  expect(asked).toBe(1);
});

test("a title that can't be saved counts as a change that logging out would lose", async ({
  page,
  signUp,
  contentChanges,
}) => {
  await signUp(page, 'pages-refused-logout');
  await untilOnServer(contentChanges, await openNewTask(page, 'Paint fence'));
  const title = page.getByRole('textbox', { name: 'Title' });
  await title.fill('x'.repeat(5000));
  await title.press('Enter');
  await expect(page.getByRole('dialog').getByRole('alert').first()).toBeVisible();
  // Over the open task, as with the command palette.
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill('Log out');
  await page.getByRole('option', { name: 'Log out', exact: true }).click();
  const warning = page.getByRole('dialog', { name: 'Unsynced changes' });
  await expect(warning).toContainText("1 change hasn't synced yet");
  await warning.getByRole('button', { name: 'Stay logged in' }).click();
  await expect(warning).toBeHidden();
});
