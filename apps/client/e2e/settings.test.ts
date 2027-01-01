import type { Page } from '@playwright/test';
import {
  createDialog,
  expect,
  expectTitle,
  openCreateDialog,
  openInbox,
  test,
} from './fixtures.ts';

/** Chooses `option` in the select named `select`. */
async function choose(page: Page, select: string, option: string): Promise<void> {
  const combobox = page.getByRole('combobox', { name: select, exact: true });
  await combobox.click();
  await page.getByRole('option', { name: option, exact: true }).click();
  await expect(combobox).toHaveValue(option);
}

// The Settings page beyond the scenarios (see personalization.acceptance.test.ts).
test.describe('Settings page', () => {
  test('opens on Account each time, not on the mode last used', async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'settings-mode');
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
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'settings-override-note');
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
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'settings-placeholders');
    await page.goto('/settings/server');
    await expect(page.getByRole('heading', { name: 'Server', level: 2 })).toBeVisible();
    const row = page
      .getByRole('listitem')
      .filter({ hasText: "Server isn't built yet. Plan 22 builds it." });
    await expect(row).toBeVisible();
    await expect(row).toHaveAttribute('aria-disabled', 'true');
    // Shown, but nothing in it can be used.
    await expect(row.getByRole('button')).toHaveCount(0);
    await expect(row.getByRole('link')).toHaveCount(0);
  });

  test('the old Devices address opens Account, where Log out logs out', async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'settings-log-out');
    await page.goto('/settings/devices');
    await expect(page).toHaveURL('/settings/account');
    await expect(page.getByRole('region', { name: 'Devices' })).toBeVisible();
    await page.getByRole('main').getByRole('button', { name: 'Log out' }).click();
    await expect(page).toHaveURL('/login');
  });

  test('on a phone, the categories come first, then the one chosen', async ({
    page,
    signUpByRequest,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signUpByRequest(page, 'settings-phone');
    await page.goto('/settings');
    const categories = page.getByRole('navigation', { name: 'Settings categories' });
    await categories.getByRole('link', { name: 'Navigation' }).click();
    await expect(page).toHaveURL('/settings/navigation');
    await expect(categories).toHaveCount(0);
    await page.getByRole('link', { name: 'Back to Settings' }).click();
    await expect(page).toHaveURL('/settings');
    await expect(categories).toBeVisible();
  });

  test('appearance applies app-wide as it changes', async ({ page, signUpByRequest }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await signUpByRequest(page, 'settings-appearance');
    await page.goto('/settings/appearance');
    const body = page.locator('body');
    await expect(body).toHaveClass(/\bbody--light\b/);

    await choose(page, 'Theme', 'Dark');
    await expect(body).toHaveClass(/\bbody--dark\b/);

    await choose(page, 'Text size', 'Largest (150%)');
    await expect(body).toHaveCSS('font-size', '21px');
    // Quasar's controls too, not only the body's text.
    await expect(page.getByRole('button', { name: 'Account', exact: true })).toHaveCSS(
      'font-size',
      '21px',
    );
    await expect(page.getByRole('combobox', { name: 'Theme', exact: true })).toHaveCSS(
      'font-size',
      '21px',
    );

    await choose(page, 'Background', 'Dark red');
    await expect(body).toHaveCSS('background-color', 'rgb(34, 0, 0)');

    await choose(page, 'Background', 'Photo');
    await expect(body).toHaveCSS('background-image', /background.*\.webp/);
    const photo = await body.evaluate((el) => /url\("(.+)"\)/.exec(el.style.backgroundImage)?.[1]);
    const response = await page.request.get(new URL(photo ?? '', page.url()).href);
    expect(response.headers()['content-type']).toBe('image/webp');

    // The theme, like every setting, is kept: it applies again when the app opens.
    await page.reload();
    await expect(body).toHaveClass(/\bbody--dark\b/);
    await expect(body).toHaveCSS('font-size', '21px');
  });

  test('time format is under Language and region, and is kept', async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'settings-time-format');
    await page.goto('/settings/language');
    await expect(
      page.getByRole('heading', { name: 'Language and region', level: 2 }),
    ).toBeVisible();
    await choose(page, 'Time format', '24-hour (15:00)');
    await page.reload();
    await expect(page.getByRole('combobox', { name: 'Time format' })).toHaveValue(
      '24-hour (15:00)',
    );
  });

  test("the time zone is searched by city, and is the account's in both modes", async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'settings-time-zone');
    await page.goto('/settings/language');
    const zone = page.getByRole('combobox', { name: 'Time zone', exact: true });
    await zone.click();
    await zone.fill('são pa');
    await page.getByRole('option', { name: /Sao Paulo \(America\/Sao_Paulo\)/ }).click();
    await expect(zone).toHaveValue('Sao Paulo (UTC-03:00)');

    // This device mode shows the same value, and says it can't differ.
    await page.getByRole('button', { name: 'This device', exact: true }).click();
    await expect(page.getByText("can't differ per device")).toBeVisible();
    await expect(zone).toHaveValue('Sao Paulo (UTC-03:00)');

    await page.reload();
    await expect(zone).toHaveValue('Sao Paulo (UTC-03:00)');
  });

  test('on a phone, the time zone list opens by role, takes focus, and gives it back', async ({
    page,
    signUpByRequest,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signUpByRequest(page, 'settings-zone-phone');
    await page.goto('/settings/language');
    const zone = page.getByRole('combobox', { name: 'Time zone', exact: true });

    // The field sits under its label and note, across the row, with nothing overlapping.
    const label = await page.getByText('Time zone', { exact: true }).first().boundingBox();
    const note = await page.getByText("can't differ per device").boundingBox();
    const field = await zone.locator('xpath=ancestor::label[1]').boundingBox();
    expect(label && note && field).toBeTruthy();
    expect(field!.y).toBeGreaterThanOrEqual(note!.y + note!.height);
    expect(field!.width).toBeGreaterThan(300);
    expect(label!.height).toBeLessThan(30);
    expect(note!.height).toBeLessThan(40);

    await zone.click({ timeout: 5000 });

    // Focus is in the list's search field; typing filters it.
    const search = page.getByRole('dialog').getByRole('combobox');
    await expect(search).toBeFocused();
    await page.keyboard.type('paris');
    await page.getByRole('option', { name: /Paris \(Europe\/Paris\)/ }).click();
    await expect(page.getByRole('dialog')).toBeHidden();

    // The choice is shown, and focus is back on the control.
    await expect(zone).toHaveValue('Paris (UTC+01:00)');
    await expect(zone).toBeFocused();

    // The keyboard reaches it too: Enter opens the list again, Escape closes it and keeps focus.
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog').getByRole('combobox')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(zone).toBeFocused();
  });

  test('at 1280px the longest zone names show whole in the field', async ({
    page,
    signUpByRequest,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await signUpByRequest(page, 'settings-zone-long');
    await page.goto('/settings/language');
    const zone = page.getByRole('combobox', { name: 'Time zone', exact: true });
    for (const [query, shown] of [
      ['rio gallegos', 'Rio Gallegos (UTC-03:00)'],
      ['new salem', 'New Salem (UTC-06:00)'],
    ] as const) {
      await zone.click();
      await zone.fill(query);
      await page.getByRole('option').first().click();
      await expect(zone).toHaveValue(shown);
      const overflow = (): Promise<number> =>
        zone.evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(await overflow()).toBeLessThanOrEqual(0);

      // Negative control: squeezed to 60px, the same measurement reports the clipping.
      const field = page.locator('.zone');
      await field.evaluate((el) => (el.style.width = '60px'));
      expect(await overflow()).toBeGreaterThan(0);
      await field.evaluate((el) => (el.style.width = ''));
    }
  });

  test('recognizing details in titles can be off on this device alone', async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'settings-recognize');
    await page.goto('/settings/tasks');
    const setting = page.getByRole('switch', { name: 'Recognize details in titles' });
    await expect(setting).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('button', { name: 'This device', exact: true }).click();
    await setting.click();
    await expect(setting).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByText('Account: On')).toBeVisible();

    await openInbox(page);
    await openCreateDialog(page);
    await page.keyboard.type('Call tomorrow #');
    const dialog = createDialog(page);
    const name = dialog.getByRole('textbox', { name: 'Task name' });
    await expect(name.locator('mark')).toHaveCount(0);
    await expect(dialog.getByRole('listbox')).toBeHidden();
    await page.keyboard.press('Enter');
    await expectTitle(name, '');
    await page.keyboard.press('Escape');
    await expect(
      page.getByRole('main').getByRole('link', { name: 'Call tomorrow #', exact: true }),
    ).toBeVisible();
  });

  test('expanding repeated tasks everywhere is set under Tasks, for the account or this device', async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'settings-expand');
    await page.goto('/settings/tasks');
    const setting = page.getByRole('switch', { name: 'Expand repeated tasks everywhere' });
    await expect(setting).toHaveAttribute('aria-checked', 'false');
    await expect(
      page.getByText(
        'In Tree, a task that comes after several others is listed under each. Expanding or folding it in one place does it in all of them.',
      ),
    ).toBeVisible();
    await setting.click();
    await expect(setting).toHaveAttribute('aria-checked', 'true');

    const device = page.getByRole('button', { name: 'This device', exact: true });
    await device.click();
    await expect(setting).toHaveAttribute('aria-checked', 'true');
    await setting.click();
    await expect(setting).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByText('Account: On')).toBeVisible();

    await page.getByRole('button', { name: 'Account', exact: true }).click();
    await expect(setting).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByText('This device uses its own value.')).toBeVisible();
  });
});
