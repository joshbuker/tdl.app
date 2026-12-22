import type { Page } from '@playwright/test';
import { addTask, expect, test } from './fixtures.ts';

// Personalization's appearance scenarios (its navigation ones are in
// personalization.acceptance.test.ts).

/** Counts calls to `play()` on audio and video in `window.plays`, without playing anything. */
async function countPlays(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const counter = window as unknown as { plays: number };
    counter.plays = 0;
    HTMLMediaElement.prototype.play = function play(): Promise<void> {
      counter.plays += 1;
      return Promise.resolve();
    };
  });
}

const plays = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { plays: number }).plays);

/** Checks the task `title` in the list on the page. */
async function complete(page: Page, title: string): Promise<void> {
  const checkbox = page.getByRole('checkbox', { name: `Complete ${title}` });
  await checkbox.click();
  await expect(checkbox).toHaveAttribute('aria-checked', 'true');
}

async function openInbox(page: Page): Promise<void> {
  await page
    .getByRole('navigation', { name: 'Navigation' })
    .getByRole('link', { name: 'Inbox' })
    .click();
  await expect(page).toHaveURL('/presets/inbox/list');
}

test.describe('Personalization', () => {
  test('Theme follows the device', async ({ page, signUp }) => {
    // Given "alice" hasn't chosen a theme, and her phone is set to dark mode
    await page.emulateMedia({ colorScheme: 'dark' });
    await signUp(page, 'theme-follows-device');

    // Then the app is dark on her phone
    await expect(page.locator('body')).toHaveClass(/\bbody--dark\b/);
  });

  test('Turn off sounds', async ({ page, signUp }) => {
    await countPlays(page);
    await signUp(page, 'turn-off-sounds');
    await addTask(page, 'Buy milk');
    await addTask(page, 'Walk the dog');

    // With sounds on, as by default, completing a task plays a sound.
    await complete(page, 'Buy milk');
    await expect.poll(() => plays(page)).toBe(1);

    // Given "alice" turned sounds off
    await page
      .getByRole('navigation', { name: 'Navigation' })
      .getByRole('link', { name: 'Settings' })
      .click();
    await page
      .getByRole('navigation', { name: 'Settings categories' })
      .getByRole('link', { name: 'Appearance' })
      .click();
    const sounds = page.getByRole('switch', {
      name: 'Play a sound when a task is checked or unchecked',
    });
    await expect(sounds).toHaveAttribute('aria-checked', 'true');
    await sounds.click();
    await expect(sounds).toHaveAttribute('aria-checked', 'false');

    // When she completes a task
    await openInbox(page);
    await complete(page, 'Walk the dog');

    // Then no sound plays
    expect(await plays(page)).toBe(1);
  });
});
