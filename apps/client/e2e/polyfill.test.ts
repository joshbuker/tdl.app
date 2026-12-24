import { defaultListUrl, expect, test } from './fixtures.ts';

// Devices without a built-in Temporal get the polyfill at boot (Temporal-with-polyfill decision).
test('The app runs without a built-in Temporal', async ({ page, signUp }) => {
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  await page.addInitScript(() => {
    delete (globalThis as { Temporal?: unknown }).Temporal;
  });

  await signUp(page, 'polyfill');

  await expect(page).toHaveURL(defaultListUrl);
  await expect(page.getByRole('heading', { name: 'Inbox', level: 1 })).toBeVisible();
  expect(errors).toEqual([]);
});
