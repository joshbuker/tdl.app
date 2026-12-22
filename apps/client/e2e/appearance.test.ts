import type { Locator } from '@playwright/test';
import { addTask, createList, expect, test } from './fixtures.ts';

type Rgba = [number, number, number, number];

/** Parses a computed `rgb()` or `rgba()` colour. */
function parseColour(css: string): Rgba {
  const parts = /rgba?\(([^)]+)\)/.exec(css)?.[1]?.split(',').map(Number) ?? [];
  const [r = 0, g = 0, b = 0, a = 1] = parts;
  return [r, g, b, a];
}

/** `top` laid over the opaque `under`. */
function over(top: Rgba, under: Rgba): Rgba {
  const a = top[3];
  return [0, 1, 2].map((i) => (top[i] ?? 0) * a + (under[i] ?? 0) * (1 - a)).concat(1) as Rgba;
}

/** WCAG's contrast ratio of two opaque colours. */
function contrast(x: Rgba, y: Rgba): number {
  const luminance = (c: Rgba): number => {
    const [r, g, b] = c.slice(0, 3).map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
  };
  const [light, dark] = [luminance(x), luminance(y)].sort((p, q) => q - p);
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
}

const WHITE: Rgba = [255, 255, 255, 1];
const BLACK: Rgba = [0, 0, 0, 1];

/**
 * The lowest contrast of some text against what's behind it: the backgrounds of the elements it
 * sits in, over the body's colour, or over white and black for the photo.
 */
async function lowestContrast(text: Locator): Promise<number> {
  const seen = await text.evaluate((element) => {
    // The photo covers the body's colour, so only the layers above the body count.
    const photo = getComputedStyle(document.body).backgroundImage !== 'none';
    const top = photo ? document.body : null;
    const layers: string[] = [];
    for (let node: Element | null = element; node !== top; node = node.parentElement) {
      if (node === null) break;
      layers.push(getComputedStyle(node).backgroundColor);
    }
    return { text: getComputedStyle(element).color, layers, photo };
  });
  const bottoms = seen.photo ? [WHITE, BLACK] : [WHITE];
  return Math.min(
    ...bottoms.map((bottom) => {
      // From the page's canvas up to the message.
      const behind = seen.layers.reduceRight(
        (under, layer) => over(parseColour(layer), under),
        bottom,
      );
      return contrast(over(parseColour(seen.text), behind), behind);
    }),
  );
}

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

  test('backgrounds show in the dark theme only', async ({ page, signUp }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await signUp(page, 'appearance-dark-only');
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
    signUp,
  }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await signUp(page, `appearance-contrast-${scheme}`);
    await createList(page, 'House');
    await addTask(page, 'Paint fence');
    const sidebar = page.getByRole('navigation', { name: 'Navigation' });
    for (const background of ['Default', 'Black', 'Dark red', 'Photo']) {
      // Within the app, not by reloading: a reload just after adding the task can lose its title
      // under load (see the wireframe pass report).
      await sidebar.getByRole('link', { name: 'Settings' }).click();
      await page
        .getByRole('navigation', { name: 'Settings categories' })
        .getByRole('link', { name: 'Appearance' })
        .click();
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
