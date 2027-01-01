import { addTaskOnServer, createListOnServer, expect, lowestContrast, test } from './fixtures.ts';

// Appearance beyond the scenarios (see appearance.acceptance.test.ts).
test.describe('Appearance', () => {
  test("this device's own theme applies at once, and Use account drops it", async ({
    page,
    signUpByRequest,
  }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await signUpByRequest(page, 'appearance-device-theme');
    await page
      .getByRole('navigation', { name: 'Navigation' })
      .getByRole('link', { name: 'Settings' })
      .click();
    await page
      .getByRole('navigation', { name: 'Settings categories' })
      .getByRole('link', { name: 'Appearance' })
      .click();
    const body = page.locator('body');
    await expect(body).toHaveClass(/\bbody--light\b/);

    await page.getByRole('button', { name: 'This device', exact: true }).click();
    const theme = page.getByRole('combobox', { name: 'Theme', exact: true });
    await theme.click();
    await page.getByRole('option', { name: 'Dark', exact: true }).click();
    await expect(theme).toHaveValue('Dark');
    await expect(body).toHaveClass(/\bbody--dark\b/);

    await page.getByRole('button', { name: 'Use account for Theme' }).click();
    await expect(body).toHaveClass(/\bbody--light\b/);
  });

  test('backgrounds show in the dark theme only', async ({ page, signUpByRequest }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await signUpByRequest(page, 'appearance-dark-only');
    await page.goto('/settings/appearance');
    await expect(page.getByText('Shows in the dark theme')).toBeVisible();
    const select = page.getByRole('combobox', { name: 'Background', exact: true });
    await select.click();
    await page.getByRole('option', { name: 'Photo', exact: true }).click();
    await expect(select).toHaveValue('Photo');
    const body = page.locator('body');
    await expect(body).toHaveCSS('background-image', 'none');

    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(body).toHaveClass(/\bbody--dark\b/);
    await expect(body).toHaveCSS('background-image', /^url\(/);
  });
});

for (const scheme of ['light', 'dark'] as const) {
  test(`text keeps AA contrast on every background in the ${scheme} theme`, async ({
    page,
    signUpByRequest,
  }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await signUpByRequest(page, `appearance-contrast-${scheme}`);
    await createListOnServer(page, 'House');
    await addTaskOnServer(page, 'Paint fence');
    const sidebar = page.getByRole('navigation', { name: 'Navigation' });
    for (const background of ['Default', 'Black', 'Dark red', 'Photo']) {
      await page.goto('/settings/appearance');
      const select = page.getByRole('combobox', { name: 'Background', exact: true });
      await select.click();
      await page.getByRole('option', { name: background, exact: true }).click();
      await expect(select).toHaveValue(background);

      // An empty page's message, and a task's title.
      await sidebar.getByRole('link', { name: 'Inbox' }).click();
      await expect(page.locator('body')).toHaveClass(new RegExp(`\\bbody--${scheme}\\b`));
      const message = page.getByText('Your Inbox is empty.', { exact: false });
      expect(await lowestContrast(message), `${background}: empty message`).toBeGreaterThanOrEqual(
        4.5,
      );
      await sidebar.getByRole('link', { name: 'House' }).click();
      const title = page.getByRole('link', { name: 'Paint fence', exact: true });
      expect(await lowestContrast(title), `${background}: task title`).toBeGreaterThanOrEqual(4.5);
    }
  });
}
