import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  _electron,
  test as base,
  expect,
  type ElectronApplication,
  type Page,
} from '@playwright/test';

export { expect };

/** The port of the server the desktop app is built for (`TDL_SERVER_URL` in `pnpm test:electron`). */
export const ELECTRON_E2E_PORT = 3917;
export const SERVER_URL = `http://127.0.0.1:${String(ELECTRON_E2E_PORT)}`;

/** The password `signUp` gives every user. */
export const PASSWORD = 'correct horse battery staple';

/** Where a logged-in user lands: by default, Inbox on the List page (the desktop app's router uses the hash). */
export const defaultListUrl = /#\/presets\/inbox\/list$/;

/** Where `/` takes a logged-in user: Today on the List page. */
export const homeUrl = /#\/presets\/today\/list$/;

const clientDir = fileURLToPath(new URL('..', import.meta.url));

/**
 * Electron, as `src-electron` resolves it: nixpkgs' in nix-shell (npm's `electron` package honours
 * ELECTRON_OVERRIDE_DIST_PATH), npm's download on CI. Playwright's own fallback looks next to
 * playwright-core, where it isn't installed.
 */
export const executablePath = createRequire(join(clientDir, 'src-electron/package.json'))(
  'electron',
) as string;

/**
 * The built app, with Chromium's plain-text password store, so tests never touch the developer's
 * keyring: `safeStorage` then reports no protected storage.
 */
export const launchArgs = [
  join(clientDir, 'dist/electron/UnPackaged'),
  '--password-store=basic',
  // X11 only, so the window opens on the display DISPLAY names: xvfb-run's under `pnpm test:electron`.
  // (Run without xvfb-run on a Wayland desktop, DISPLAY is XWayland's, and windows show there.)
  '--ozone-platform=x11',
];

/**
 * What makes Electron pick Wayland over X11: Electron 45 follows WAYLAND_DISPLAY, or
 * XDG_SESSION_TYPE=wayland (then connecting to the session's default socket). Dropped, so the
 * windows go to the X display in DISPLAY, which `pnpm test:electron` sets to xvfb-run's.
 */
const WAYLAND_VARIABLES = new Set([
  'WAYLAND_DISPLAY',
  'XDG_SESSION_TYPE',
  'ELECTRON_OZONE_PLATFORM_HINT',
  'NIXOS_OZONE_WL',
]);

/** The environment an app instance runs with: its own data folder, and X11. */
export function appEnv(userData: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && !WAYLAND_VARIABLES.has(key)) env[key] = value;
  }
  return { ...env, TDL_USER_DATA: userData };
}

/** The URLs the app handed to the system browser since it was launched. */
export function openedExternally(app: ElectronApplication): Promise<string[]> {
  return app.evaluate(
    () => (globalThis as { tdlOpenedExternally?: string[] }).tdlOpenedExternally ?? [],
  );
}

/** Signs `username` up from the login page, landing on Today, then going to Inbox, their default list. */
export async function signUp(page: Page, username: string): Promise<void> {
  await page.getByRole('link', { name: 'Create an account' }).click();
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Email').fill(`${username}@example.com`);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByLabel('Given name').fill(username);
  await page.getByLabel('Family name').fill('Tester');
  await page.getByRole('checkbox', { name: 'I accept the terms of service' }).click();
  await page.getByRole('button', { name: 'Sign up' }).click();
  await expect(page).toHaveURL(homeUrl);
  await page
    .getByRole('navigation', { name: 'Navigation' })
    .getByRole('link', { name: 'Inbox' })
    .click();
  await expect(page).toHaveURL(defaultListUrl);
}

/** Adds a task to the list on the page through the create dialog, then closes the dialog. */
export async function addTask(page: Page, title: string): Promise<void> {
  await page.getByRole('button', { name: 'Add task', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New task', exact: true });
  const name = dialog.getByRole('textbox', { name: 'Task name' });
  await name.fill(title);
  await name.press('Enter');
  // The box is an editable element, without a value.
  await expect(name).toHaveJSProperty('textContent', '');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('link', { name: title, exact: true })).toBeVisible();
}

interface Fixtures {
  /** A fresh data folder (`TDL_USER_DATA`) for this test's app, deleted afterwards. */
  userData: string;
  /**
   * Launches the app on `userData`, with `shell.openExternal` replaced by a recorder (see
   * `openedExternally`), so tests never open the developer's browser. Closed after the test.
   */
  launch: () => Promise<{ app: ElectronApplication; page: Page }>;
}

export const test = base.extend<Fixtures>({
  userData: async ({}, use) => {
    const dir = await mkdtemp(join(tmpdir(), 'tdl-electron-'));
    await use(dir);
    await rm(dir, { recursive: true, force: true });
  },
  launch: async ({ userData }, use) => {
    const running = new Set<ElectronApplication>();
    await use(async () => {
      const app = await _electron.launch({
        executablePath,
        args: launchArgs,
        // Otherwise Playwright adds --no-sandbox on Linux; the app relies on its sandbox.
        chromiumSandbox: true,
        env: appEnv(userData),
      });
      running.add(app);
      app.once('close', () => running.delete(app));
      await app.evaluate((electron) => {
        const { shell } = electron as unknown as {
          shell: { openExternal: (url: string) => Promise<void> };
        };
        const opened: string[] = [];
        (globalThis as { tdlOpenedExternally?: string[] }).tdlOpenedExternally = opened;
        shell.openExternal = (url) => {
          opened.push(url);
          return Promise.resolve();
        };
      });
      return { app, page: await app.firstWindow() };
    });
    for (const app of running) await app.close();
  },
});
