import type { Page } from '@playwright/test';
import { expect, openNewTask, openTaskId, setTaskFields, test, untilOnServer } from './fixtures.ts';

/** The switch bar: a status above the page. */
function bar(page: Page) {
  return page.getByRole('status').filter({ hasText: 'Your device is in' });
}

/** Chooses a zone in Settings' time zone field. */
async function chooseZone(page: Page, query: string, option: string): Promise<void> {
  const select = page.getByRole('combobox', { name: 'Time zone', exact: true });
  await select.click();
  await select.fill(query);
  await page.getByRole('option', { name: option }).click();
}

test.describe('Time zone', () => {
  test.describe('device zone', () => {
    test.use({ timezoneId: 'Europe/Paris' });

    test('the page sees the context time zone', async ({ page }) => {
      await page.goto('/login');
      expect(await page.evaluate(() => Temporal.Now.timeZoneId())).toBe('Europe/Paris');
    });

    test("Suggest the device's time zone", async ({ page, signUp }) => {
      await signUp(page, 'tz-suggest');
      // Given the account's time zone is Tokyo and the device is in Paris
      await page.goto('/settings/language');
      await chooseZone(page, 'Tokyo', 'Tokyo (Asia/Tokyo)');
      await expect(bar(page)).toBeVisible();

      // When the user opens the app
      await page.goto('/presets/inbox/list');

      // Then a bar above the page offers to switch to Paris, and nothing changes until the user accepts
      await expect(bar(page)).toHaveText(/Your device is in Paris time\. Switch from Tokyo\?/);
      await expect(bar(page).getByRole('button', { name: 'Switch' })).toBeVisible();
      await expect(bar(page).getByRole('button', { name: 'Keep Tokyo' })).toBeVisible();
      await expect(bar(page).getByRole('button', { name: 'Dismiss' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Inbox', level: 1 })).toBeVisible();
      await page.goto('/settings/language');
      await expect(page.getByRole('combobox', { name: 'Time zone', exact: true })).toHaveValue(
        /Tokyo/,
      );

      // Switch takes the account to Paris and the bar goes.
      await bar(page).getByRole('button', { name: 'Switch' }).click();
      await expect(bar(page)).toBeHidden();
      await expect(page.getByRole('combobox', { name: 'Time zone', exact: true })).toHaveValue(
        /Paris/,
      );
    });

    test('Dismiss the offer for a time zone', async ({ page, signUp }) => {
      await signUp(page, 'tz-dismiss');
      // Given the account's time zone is Tokyo, the device is in Paris, and the user dismissed the offer
      await page.goto('/settings/language');
      await chooseZone(page, 'Tokyo', 'Tokyo (Asia/Tokyo)');
      await expect(bar(page)).toBeVisible();
      await bar(page).getByRole('button', { name: 'Dismiss' }).click();
      await expect(bar(page)).toBeHidden();

      // When the user opens the app again in Paris
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();

      // Then the app doesn't offer to switch to Paris again
      await expect(bar(page)).toHaveCount(0);
    });

    test('The bar never takes focus and Keep dismisses too', async ({ page, signUp }) => {
      await signUp(page, 'tz-keep');
      await page.goto('/settings/language');
      await chooseZone(page, 'Tokyo', 'Tokyo (Asia/Tokyo)');
      await expect(bar(page)).toBeVisible();
      await expect(bar(page).locator(':focus')).toHaveCount(0);
      await bar(page).getByRole('button', { name: 'Keep Tokyo' }).click();
      await expect(bar(page)).toBeHidden();
    });
  });

  test.describe('new account', () => {
    test.use({ timezoneId: 'Europe/Paris' });

    test("New account uses the device's time zone", async ({ page, signUp }) => {
      // Given "carol"'s device is set to Paris
      // When she signs up
      await signUp(page, 'tz-carol');
      // Then her time zone is Paris
      await page.goto('/settings/language');
      await expect(page.getByRole('combobox', { name: 'Time zone', exact: true })).toHaveValue(
        /Paris/,
      );
      await expect(bar(page)).toHaveCount(0);
    });
  });

  test.describe('changing it', () => {
    test.use({ timezoneId: 'Europe/Paris' });

    test('Changing the time zone updates today', async ({ page, signUp, contentChanges }) => {
      // 23:30 on Monday in Paris (22:30Z), 07:30 Tuesday in Tokyo
      await page.clock.setFixedTime(new Date('2026-11-16T22:30:00Z'));
      await signUp(page, 'tz-today');
      // And "Call plumber" is scheduled for Tuesday
      await openNewTask(page, 'Call plumber');
      const plumber = openTaskId(page);
      await untilOnServer(contentChanges, plumber);
      await setTaskFields(page, plumber, { schedule: '2026-11-17' });
      await page.goto('/presets/today/list');
      await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Call plumber', exact: true })).toHaveCount(0);

      // When the user changes their time zone to Tokyo
      await page.goto('/settings/language');
      await chooseZone(page, 'Tokyo', 'Tokyo (Asia/Tokyo)');

      // Then "Call plumber" counts as today's at once, without a reload
      await page.getByRole('link', { name: 'Today', exact: true }).first().click();
      await expect(page.getByRole('link', { name: 'Call plumber', exact: true })).toBeVisible();
    });
  });
});
