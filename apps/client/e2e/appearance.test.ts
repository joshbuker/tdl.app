import { expect, test } from './fixtures.ts';

// Appearance beyond the scenarios (see appearance.acceptance.test.ts).
test.describe('Appearance', () => {
  test("this device's own theme applies at once, and Use account drops it", async ({
    page,
    signUp,
  }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await signUp(page, 'appearance-device-theme');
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
});
