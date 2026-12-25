import { expect, openNewTask, taskDialog, test } from './fixtures.ts';

// Thursday 24 December 2026, noon in the account's zone (the browser's, set at sign-up).
const THURSDAY = new Date('2026-12-24T12:00:00Z');

test.use({ timezoneId: 'Europe/London' });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(THURSDAY);
});

test.describe('Natural-language entry', () => {
  test('Recurring date in a date field', async ({ page, signUp }) => {
    await signUp(page, 'nle-repeat');
    // Given a task "Water plants"
    await openNewTask(page, 'Water plants');

    // When the user types "every Monday at 9am" into its schedule
    const row = taskDialog(page).getByRole('button', { name: /^Schedule/ });
    await row.click();
    const picker = page.getByRole('dialog', { name: 'Schedule', exact: true });
    await picker.getByRole('textbox', { name: 'Type a date' }).fill('every Monday at 9am');
    await expect(picker.getByText(/Every Mon at 9:00\sAM · first Monday 9:00\sAM/)).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(picker).toBeHidden();

    // Then it recurs every Monday at 09:00
    await expect(row).toHaveAccessibleName(/^Schedule: Monday 9:00\sAM · Every Mon at 9:00\sAM$/);
  });
});
