import type { Page } from '@playwright/test';
import { addTask, expect, test } from './fixtures.ts';

// Personalization's appearance scenarios (its navigation ones are in
// personalization.acceptance.test.ts).

/** Counts the sounds that play in `window.plays`: started, with something in them to hear. */
async function countPlays(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const counter = window as unknown as { plays: number };
    counter.plays = 0;
    const prototype = AudioBufferSourceNode.prototype;
    const start = Object.getOwnPropertyDescriptor(prototype, 'start')?.value as () => void;
    prototype.start = function (this: AudioBufferSourceNode) {
      const heard = this.buffer?.getChannelData(0).some((sample) => Math.abs(sample) > 0.01);
      if (heard === true && this.context.state === 'running') counter.plays += 1;
      start.call(this);
    };
  });
}

const plays = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { plays: number }).plays);

/** Checks the task `title` in the list on the page, which then hides it (as completed). */
async function complete(page: Page, title: string): Promise<void> {
  await page.getByRole('checkbox', { name: `Complete ${title}` }).click();
  await expect(page.getByRole('link', { name: title, exact: true })).toHaveCount(0);
}

async function openInbox(page: Page): Promise<void> {
  await page
    .getByRole('navigation', { name: 'Navigation' })
    .getByRole('link', { name: 'Inbox' })
    .click();
  await expect(page).toHaveURL('/presets/inbox/list');
}

async function openAppearance(page: Page): Promise<void> {
  await page
    .getByRole('navigation', { name: 'Navigation' })
    .getByRole('link', { name: 'Settings' })
    .click();
  await page
    .getByRole('navigation', { name: 'Settings categories' })
    .getByRole('link', { name: 'Appearance' })
    .click();
  await expect(page).toHaveURL('/settings/appearance');
}

const soundsSwitch = (page: Page) =>
  page.getByRole('switch', { name: 'Play a sound when a task is checked or unchecked' });

test.describe('Personalization', () => {
  test('Theme follows the device', async ({ page, signUp }) => {
    // Given "alice" hasn't chosen a theme, and her phone is set to dark mode
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await signUp(page, 'theme-follows-device');

    // Then the app is dark on her phone
    await expect(page.locator('body')).toHaveClass(/\bbody--dark\b/);
    // No bright band: the tab bar isn't white.
    const tabBar = page.locator('footer');
    await expect(tabBar).toBeVisible();
    await expect(tabBar).not.toHaveCSS('background-color', 'rgb(255, 255, 255)');
  });

  test('Sounds play offline', async ({ page, context, signUp }) => {
    await countPlays(page);
    // Given "alice" opened the app and hasn't completed a task since
    const loaded = Promise.all(
      ['task-checked', 'task-unchecked'].map((name) =>
        page.waitForEvent('requestfinished', (request) => request.url().includes(name)),
      ),
    );
    await signUp(page, 'sounds-offline');
    await addTask(page, 'Buy milk');
    await loaded;

    // And she is offline
    await context.setOffline(true);

    // When she completes a task
    await complete(page, 'Buy milk');

    // Then its sound plays
    await expect.poll(() => plays(page)).toBe(1);
  });

  test('Turn off sounds', async ({ page, signUp }) => {
    await countPlays(page);
    await signUp(page, 'turn-off-sounds');
    await addTask(page, 'Buy milk');
    await addTask(page, 'Walk the dog');

    // Given "alice" turned sounds off
    await openAppearance(page);
    const sounds = soundsSwitch(page);
    await expect(sounds).toHaveAttribute('aria-checked', 'true');
    await sounds.click();
    await expect(sounds).toHaveAttribute('aria-checked', 'false');

    // When she completes a task
    await openInbox(page);
    await complete(page, 'Buy milk');

    // Then no sound plays. As a control: once she turns sounds back on, completing another task
    // plays exactly one sound, so the count would include one from the first if it had played.
    await openAppearance(page);
    await soundsSwitch(page).click();
    await expect(soundsSwitch(page)).toHaveAttribute('aria-checked', 'true');
    await openInbox(page);
    await complete(page, 'Walk the dog');
    await expect.poll(() => plays(page)).toBe(1);
    await page.waitForTimeout(500);
    expect(await plays(page)).toBe(1);
  });
});
