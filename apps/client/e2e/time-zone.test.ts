import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

// Beyond the scenarios (see time-zone.acceptance.test.ts): the device is in Paris.
test.use({ timezoneId: 'Europe/Paris' });

/** The switch bar: a status above the page. */
function bar(page: Page) {
  return page.getByRole('status').filter({ hasText: 'Your device is in' });
}

test('the page sees the context time zone as the device zone', async ({ page }) => {
  await page.goto('/login');
  expect(await page.evaluate(() => Temporal.Now.timeZoneId())).toBe('Europe/Paris');
});

test('the switch bar never takes focus, and Keep dismisses it too', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'tz-keep');
  await page.goto('/settings/language');
  const select = page.getByRole('combobox', { name: 'Time zone', exact: true });
  await select.click();
  await select.fill('Tokyo');
  await page.getByRole('option', { name: 'Tokyo (Asia/Tokyo)' }).click();
  await expect(bar(page)).toBeVisible();
  // Focus stayed where it was: in the time zone field the user just used.
  await expect(select).toBeFocused();
  await bar(page).getByRole('button', { name: 'Keep Tokyo' }).click();
  await expect(bar(page)).toBeHidden();
});

test.describe('in Tokyo', () => {
  test.use({ timezoneId: 'Asia/Tokyo' });

  test("an account made by request is in the browser's zone", async ({ page, signUpByRequest }) => {
    await signUpByRequest(page, 'tz-by-request');
    await page.goto('/settings/language');
    await expect(page.getByRole('combobox', { name: 'Time zone', exact: true })).toHaveValue(
      /Tokyo/,
    );
    await expect(bar(page)).toHaveCount(0);
  });
});
