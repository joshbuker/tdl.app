import { spawn } from 'node:child_process';
import type { ElectronApplication } from '@playwright/test';
import {
  addTask,
  appEnv,
  executablePath,
  expect,
  launchArgs,
  PASSWORD,
  signUp,
  test,
} from './fixtures.ts';

/**
 * How often the app's `second-instance` handler, which restores, shows and focuses its window, has
 * run. Under `xvfb-run` there's no window manager, so the window's focus can't be observed reliably.
 */
function secondInstances(app: ElectronApplication): Promise<number> {
  return app.evaluate(
    () => (globalThis as { tdlSecondInstances?: number }).tdlSecondInstances ?? 0,
  );
}

test.describe('Platforms', () => {
  test('Open the desktop app twice', async ({ launch, userData }) => {
    // Given "alice" has the desktop app open
    const { app, page } = await launch();
    await expect(page.getByRole('button', { name: 'Log in' })).toBeVisible();
    expect(await secondInstances(app)).toBe(0);

    // When she opens it again (`_electron.launch` would reject: no window ever appears)
    const second = spawn(executablePath, launchArgs, { env: appEnv(userData), stdio: 'ignore' });
    const exitCode = await new Promise<number | null>((resolve, reject) => {
      const timer = setTimeout(() => {
        second.kill();
        reject(new Error('the second instance was still running after 5 s'));
      }, 5000);
      second.once('exit', (code) => {
        clearTimeout(timer);
        resolve(code);
      });
    });

    // Then no second window opens
    expect(exitCode).toBe(0);
    expect(app.windows()).toHaveLength(1);
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);

    // And the open window comes to the front
    await expect.poll(() => secondInstances(app)).toBe(1);
  });
});

test.describe('Login', () => {
  test('Desktop without protected storage', async ({ launch }) => {
    // Given the desktop app runs where the operating system has no protected storage
    // (`--password-store=basic`: Chromium's `basic_text` backend, which safeStorage doesn't trust)
    const first = await launch();

    // And "alice" is logged in with a task "Paint fence"
    await signUp(first.page, 'desktop-no-keyring');
    await addTask(first.page, 'Paint fence');
    await expect(first.page.getByRole('link', { name: 'Paint fence', exact: true })).toBeVisible();
    // Once its Undo notice is gone, the task is applied (closing while it's held would ask first).
    const undo = first.page.getByRole('button', { name: 'Undo' });
    await expect(undo).toBeVisible();
    await expect(undo).toHaveCount(0, { timeout: 10_000 });
    await expect(first.page.getByRole('status', { name: 'Sync status' })).toContainText('Synced');

    // When she closes the app and opens it again
    await first.app.close();
    const { page } = await launch();

    // Then she sees "Paint fence" (the app opens on Today, which shows only tasks with dates: it's in Inbox)
    await page
      .getByRole('navigation', { name: 'Navigation' })
      .getByRole('link', { name: 'Inbox' })
      .click();
    await expect(page.getByRole('link', { name: 'Paint fence', exact: true })).toBeVisible();

    // And she is asked to log in again
    const dialog = page.getByRole('dialog', { name: 'Log in again' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('textbox', { name: 'Username or email' }).fill('desktop-no-keyring');
    await dialog.getByLabel('Password').fill(PASSWORD);
    await dialog.getByRole('button', { name: 'Log in' }).click();
    await expect(dialog).toBeHidden();
  });
});
