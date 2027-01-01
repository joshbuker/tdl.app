import type { Page } from '@playwright/test';
import { expect, openNewTaskOnServer, taskDialog, test } from './fixtures.ts';

test.use({ timezoneId: 'Europe/London' });

/** Opens the schedule picker from task detail. */
async function openSchedule(page: Page): Promise<void> {
  await taskDialog(page)
    .getByRole('button', { name: /^Schedule/ })
    .click();
}

test.describe('Date picker', () => {
  test('the picker fits a 1280x800 window', async ({ page, signUpByRequest }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await signUpByRequest(page, 'sched-fit');
    await openNewTaskOnServer(page, 'Call plumber');

    await openSchedule(page);
    const picker = page.getByRole('dialog', { name: 'Schedule', exact: true });

    // The popover stays inside the window with no scrolling, the text box included, even with the
    // longest row, Repeat, open.
    await picker.getByRole('button', { name: /^Repeat: / }).click();
    await expect(picker.getByRole('button', { name: 'Custom…' })).toBeInViewport({ ratio: 1 });
    const box = await picker.boundingBox();
    expect(box).not.toBeNull();
    expect((box?.y ?? -1) + (box?.height ?? 0)).toBeLessThanOrEqual(800);
    await expect(picker.getByText('Schedule', { exact: true })).toBeInViewport({ ratio: 1 });
    await expect(picker.getByRole('textbox', { name: 'Type a date' })).toBeInViewport({ ratio: 1 });
    // Opening Duration closes Repeat.
    await picker.getByRole('button', { name: 'Duration: not set' }).click();
    await expect(picker.getByRole('button', { name: 'Custom…' })).toBeHidden();
    const duration = picker.getByRole('group', { name: 'Duration' });
    await expect(duration).toBeInViewport({ ratio: 1 });
    await duration.getByRole('button', { name: '2 hours' }).click();
    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();
    // Focus goes back to the row that opened it.
    const row = taskDialog(page).getByRole('button', { name: /^Schedule/ });
    await expect(row).toContainText('2 hours');
    await expect(row).toBeFocused();
  });

  test('on phones, Enter saves what was typed and the sheet stays closed', async ({
    page,
    signUpByRequest,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signUpByRequest(page, 'sched-phone-enter');
    await openNewTaskOnServer(page, 'Call plumber');
    // Once it has a date, the schedule is a chip, which opens on Enter's release.
    await taskDialog(page).getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Schedule' }).click();
    const picker = page.getByRole('dialog', { name: 'Schedule', exact: true });
    await picker.getByRole('button', { name: /^Today/ }).click();
    await expect(picker).toBeHidden();

    await openSchedule(page);
    await picker.getByRole('textbox', { name: 'Type a date' }).fill('tomorrow');
    await page.keyboard.press('Enter');

    const chip = taskDialog(page).getByRole('button', { name: /^Schedule/ });
    await expect(chip).toContainText('Tomorrow');
    await expect(chip).toBeFocused();
    await expect(picker).toBeHidden();
  });
});
