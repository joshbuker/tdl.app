import { expect, test } from './fixtures.ts';

// The Settings page beyond the scenarios (see personalization.acceptance.test.ts).
test.describe('Settings page', () => {
  test('opens on Account each time, not on the mode last used', async ({ page, signUp }) => {
    await signUp(page, 'settings-mode');
    await page.goto('/settings/navigation');
    const device = page.getByRole('button', { name: 'This device', exact: true });
    await device.click();
    await expect(device).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText(/^This device: Chrome on \w+$/)).toBeVisible();

    // Moving between categories keeps the mode.
    await page
      .getByRole('navigation', { name: 'Settings categories' })
      .getByRole('link', { name: 'Appearance' })
      .click();
    await expect(device).toHaveAttribute('aria-pressed', 'true');

    // Leaving Settings and coming back opens on Account.
    await page
      .getByRole('navigation', { name: 'Navigation' })
      .getByRole('link', { name: 'Inbox' })
      .click();
    await page
      .getByRole('navigation', { name: 'Navigation' })
      .getByRole('link', { name: 'Settings' })
      .click();
    await expect(page.getByRole('button', { name: 'Account', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByText(/^This device: /)).toHaveCount(0);
  });

  test('Account notes a setting this device overrides, and Use account drops it', async ({
    page,
    signUp,
  }) => {
    await signUp(page, 'settings-override-note');
    await page.goto('/settings/navigation');
    await page.getByRole('button', { name: 'This device', exact: true }).click();
    await page.getByRole('switch', { name: 'Tree' }).click();
    const useAccount = page.getByRole('button', { name: 'Use account for Pages shown' });
    await expect(useAccount).toBeVisible();
    await expect(
      page.getByText('Account: List, Calendar, Tree, Graph', { exact: true }),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Account', exact: true }).click();
    await expect(page.getByRole('switch', { name: 'Tree' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(page.getByText('This device uses its own value.')).toHaveCount(1);

    await page.getByRole('button', { name: 'This device', exact: true }).click();
    await useAccount.click();
    await expect(page.getByRole('switch', { name: 'Tree' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(useAccount).toHaveCount(0);
  });

  test("what isn't built yet is a row with nothing to use, saying which plan builds it", async ({
    page,
    signUp,
  }) => {
    await signUp(page, 'settings-placeholders');
    await page.goto('/settings/server');
    await expect(page.getByRole('heading', { name: 'Server', level: 2 })).toBeVisible();
    const row = page
      .getByRole('listitem')
      .filter({ hasText: "Server isn't built yet. Plan 8 builds it." });
    await expect(row).toBeVisible();
    await expect(row).toHaveAttribute('aria-disabled', 'true');
    // Shown, but nothing in it can be used.
    await expect(row.getByRole('button')).toHaveCount(0);
    await expect(row.getByRole('link')).toHaveCount(0);
  });

  test('the old Devices address opens Account, where Log out logs out', async ({
    page,
    signUp,
  }) => {
    await signUp(page, 'settings-log-out');
    await page.goto('/settings/devices');
    await expect(page).toHaveURL('/settings/account');
    await expect(page.getByRole('region', { name: 'Devices' })).toBeVisible();
    await page.getByRole('main').getByRole('button', { name: 'Log out' }).click();
    await expect(page).toHaveURL('/login');
  });

  test('on a phone, the categories come first, then the one chosen', async ({ page, signUp }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signUp(page, 'settings-phone');
    await page.goto('/settings');
    const categories = page.getByRole('navigation', { name: 'Settings categories' });
    await categories.getByRole('link', { name: 'Navigation' }).click();
    await expect(page).toHaveURL('/settings/navigation');
    await expect(categories).toHaveCount(0);
    await page.getByRole('link', { name: 'Back to Settings' }).click();
    await expect(page).toHaveURL('/settings');
    await expect(categories).toBeVisible();
  });
});
