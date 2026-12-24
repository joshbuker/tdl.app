import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { ElectronApplication } from '@playwright/test';
import {
  addTask,
  expect,
  launchArgs,
  openedExternally,
  PASSWORD,
  SERVER_URL,
  signUp,
  test,
} from './fixtures.ts';

/**
 * Replaces the main process's `dialog.showMessageBoxSync` with one that records what it's asked
 * and answers `answer` (a button's index), so the test never shows a native dialog.
 */
async function answerMessageBoxes(app: ElectronApplication, answer: number): Promise<void> {
  await app.evaluate((electron, chosen) => {
    const { dialog } = electron as unknown as {
      dialog: { showMessageBoxSync: (...args: unknown[]) => number };
    };
    const record = globalThis as { tdlMessageBoxes?: unknown[] };
    record.tdlMessageBoxes ??= [];
    const asked = record.tdlMessageBoxes;
    dialog.showMessageBoxSync = (...args) => {
      // Called as (window, options) or (options).
      asked.push(args.at(-1));
      return chosen;
    };
  }, answer);
}

/** The buttons of each message box the main process showed since `answerMessageBoxes`. */
function messageBoxButtons(app: ElectronApplication): Promise<string[][]> {
  return app.evaluate(() =>
    ((globalThis as { tdlMessageBoxes?: { buttons?: string[] }[] }).tdlMessageBoxes ?? []).map(
      (options) => options.buttons ?? [],
    ),
  );
}

test.describe('Desktop window', () => {
  test('the page is served from tdl://app, without Node', async ({ launch }) => {
    const { page } = await launch();
    await expect(page.getByRole('button', { name: 'Log in' })).toBeVisible();

    expect(page.url()).toMatch(/^tdl:\/\/app\//);
    expect(
      await page.evaluate(() => {
        const globals = window as unknown as Record<string, unknown>;
        return [typeof globals.require, typeof globals.process];
      }),
    ).toEqual(['undefined', 'undefined']);
  });

  test("the app's own files carry a Content Security Policy", async ({ launch }) => {
    const { page } = await launch();
    await expect(page.getByRole('button', { name: 'Log in' })).toBeVisible();

    const csp = await page.evaluate(async () => {
      const response = await fetch('tdl://app/index.html');
      return response.headers.get('content-security-policy');
    });
    expect(csp).toContain("default-src 'self'");
  });

  test('the task sounds and the background photo load from tdl://app', async ({ launch }) => {
    const { page } = await launch();
    await expect(page.getByRole('button', { name: 'Log in' })).toBeVisible();
    // The built files' names are hashed.
    const assets = await readdir(join(launchArgs[0] ?? '', 'assets'));
    const named = (pattern: RegExp): string =>
      `tdl://app/assets/${assets.find((name) => pattern.test(name)) ?? 'missing'}`;

    const loaded = await page.evaluate(
      async ({ sound, photo }) => {
        // The task sounds play through an audio element, as `playCompletionSound` does.
        const audio = new Audio(sound);
        const playable = await new Promise<boolean>((resolve) => {
          audio.addEventListener('canplaythrough', () => {
            resolve(true);
          });
          audio.addEventListener('error', () => {
            resolve(false);
          });
          audio.load();
        });
        const image = new Image();
        image.src = photo;
        const shown = await image.decode().then(
          () => true,
          () => false,
        );
        return { playable, shown, type: (await fetch(sound)).headers.get('content-type') };
      },
      { sound: named(/^task-checked-.+\.wav$/), photo: named(/^background-.+\.webp$/) },
    );
    expect(loaded).toEqual({ playable: true, shown: true, type: 'audio/wav' });
  });

  test('the server accepts requests from tdl://app with a bearer token', async ({
    launch,
    request,
  }) => {
    // A session for a new user, signed up from the server's own origin.
    const signUp = await request.post(`${SERVER_URL}/api/auth/sign-up/email`, {
      headers: { origin: SERVER_URL },
      data: {
        username: 'desktop-cors',
        email: 'desktop-cors@example.com',
        password: PASSWORD,
        givenName: 'desktop-cors',
        familyName: 'Tester',
        acceptTerms: true,
      },
    });
    expect(signUp.ok()).toBe(true);
    const token = signUp.headers()['set-auth-token'];
    expect(token).toBeTruthy();

    const { page } = await launch();
    await expect(page.getByRole('button', { name: 'Log in' })).toBeVisible();
    const status = await page.evaluate(
      async ({ url, bearer }) => {
        const response = await fetch(`${url}/api/me`, {
          headers: { authorization: `Bearer ${bearer}` },
        });
        return response.status;
      },
      { url: SERVER_URL, bearer: token ?? '' },
    );
    expect(status).toBe(200);
  });

  test('the window stays on the app, and other sites open in the system browser', async ({
    launch,
  }) => {
    const { app, page } = await launch();
    await expect(page.getByRole('button', { name: 'Log in' })).toBeVisible();

    await page.evaluate(() => {
      location.href = 'https://example.com/';
    });
    // A navigation the main process allowed would have happened by now. (Playwright's own view of
    // the page waits for the refused navigation to finish, so ask the page and the main process.)
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => location.href)).toMatch(/^tdl:\/\/app\//);
    expect(
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]?.webContents.getURL(),
      ),
    ).toMatch(/^tdl:\/\/app\//);

    expect(await page.evaluate(() => window.open('https://example.com/') === null)).toBe(true);
    expect(await page.evaluate(() => window.open('file:///etc/passwd') === null)).toBe(true);
    // Mail links open in the mail app; asked for last, so the file link has been refused by now.
    expect(await page.evaluate(() => window.open('mailto:a@b.co') === null)).toBe(true);
    await expect
      .poll(() => openedExternally(app))
      .toEqual(['https://example.com/', 'mailto:a@b.co']);
    // A window the main process failed to refuse would appear shortly after: watch for a second.
    for (let check = 0; check < 5; check += 1) {
      expect(app.windows()).toHaveLength(1);
      await page.waitForTimeout(200);
    }
  });

  test('a link in notes opens in the system browser', async ({ launch }) => {
    const { app, page } = await launch();
    await signUp(page, 'desktop-note-link');
    await addTask(page, 'Paint fence');
    await page.getByRole('link', { name: 'Paint fence', exact: true }).click();
    const notes = page.getByRole('textbox', { name: 'Notes' });
    await notes.fill('See [site](https://example.com/colours)');
    await notes.blur();

    await page.getByRole('group', { name: 'Notes' }).getByRole('link', { name: 'site' }).click();
    await expect.poll(() => openedExternally(app)).toEqual(['https://example.com/colours']);
    expect(app.windows()).toHaveLength(1);
    expect(await page.evaluate(() => location.href)).toMatch(/^tdl:\/\/app\//);
    // Closing while the new task is held for Undo would ask first.
    await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0, { timeout: 10_000 });
  });

  test('closing the window while a change is held asks first, and Stay keeps both', async ({
    launch,
  }) => {
    const { app, page } = await launch();
    await signUp(page, 'desktop-close-held');
    await answerMessageBoxes(app, 1); // Stay
    await addTask(page, 'Paint fence');
    const undo = page.getByRole('button', { name: 'Undo' });
    await expect(undo).toBeVisible();

    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.close();
    });

    await expect.poll(() => messageBoxButtons(app)).toEqual([['Leave', 'Stay']]);
    expect(app.windows()).toHaveLength(1);
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
    await expect(page.getByRole('link', { name: 'Paint fence', exact: true })).toBeVisible();
    // Still held: Undo is still offered.
    await expect(undo).toBeVisible();

    // Leave the change to be applied, so closing the app at the end doesn't ask.
    await expect(undo).toHaveCount(0, { timeout: 10_000 });
  });
});
