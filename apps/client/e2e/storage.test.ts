import type { Page } from '@playwright/test';
import { expect, openNewTask, taskDialog, test } from './fixtures.ts';

// Opening the device's storage, beyond the Platforms spec's scenarios.

/** Opens one of the database's files in a worker, as a page that is still closing does, for `ms`. */
const holdDatabaseFile = (page: Page, ms: number) =>
  page.evaluate(async (time) => {
    const source = `(async () => {
      const files = [];
      const walk = async (directory) => {
        for await (const handle of directory.values()) {
          if (handle.kind === 'directory') await walk(handle);
          else files.push(handle);
        }
      };
      await walk(await navigator.storage.getDirectory());
      for (;;) {
        try {
          const access = await files[0].createSyncAccessHandle();
          postMessage('held');
          setTimeout(() => access.close(), ${time});
          return;
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
      }
    })()`;
    const worker = new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })));
    await new Promise((resolve) => {
      worker.onmessage = resolve;
    });
  }, ms);

test('the app starts once a page that is still closing lets go of the database', async ({
  page,
  signUpByRequest,
  context,
}) => {
  await signUpByRequest(page, 'storage-in-use');
  await openNewTask(page, 'Buy milk');
  const task = page.url();
  // A page of the same site without the app, so the tab lock is free.
  const other = await context.newPage();
  await other.route('**/blank', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<p>Blank</p>' }),
  );
  await other.goto('/blank');
  await page.goto('about:blank');
  await holdDatabaseFile(other, 1000);

  await page.goto(task);
  await expect(taskDialog(page)).toBeVisible();
  await expect(page.getByRole('heading', { name: "TDL App couldn't start" })).toBeHidden();
});
