import type { Page } from '@playwright/test';
import { expect, openNewTask, taskDialog, test } from './fixtures.ts';

test.use({ timezoneId: 'Europe/London' });

/** Opens the schedule picker from task detail. */
async function openSchedule(page: Page): Promise<void> {
  await taskDialog(page)
    .getByRole('button', { name: /^Schedule/ })
    .click();
}

test.describe('Date picker', () => {
  test('the picker fits a 1280x800 window', async ({ page, signUp }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await signUp(page, 'sched-fit');
    await openNewTask(page, 'Call plumber');

    await openSchedule(page);
    const picker = page.getByRole('dialog', { name: 'Schedule', exact: true });

    // The popover stays inside the window, Time and Duration included, with no scrolling.
    const box = await picker.boundingBox();
    expect(box).not.toBeNull();
    expect((box?.y ?? -1) + (box?.height ?? 0)).toBeLessThanOrEqual(800);
    await expect(picker.getByText('Schedule', { exact: true })).toBeInViewport({ ratio: 1 });
    const duration = picker.getByRole('group', { name: 'Duration' });
    await expect(picker.getByRole('group', { name: 'Time' })).toBeInViewport({ ratio: 1 });
    await expect(duration).toBeInViewport({ ratio: 1 });
    await duration.getByRole('button', { name: '2 hours' }).click();
    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();
    // Focus goes back to the row that opened it.
    const row = taskDialog(page).getByRole('button', { name: /^Schedule/ });
    await expect(row).toContainText('2 hours');
    await expect(row).toBeFocused();
  });
});
