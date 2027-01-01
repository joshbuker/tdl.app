import type { Locator, Page } from '@playwright/test';
import {
  chooseInRow,
  closeTask,
  expect,
  openNewTask,
  setTaskFields,
  showCompleted,
  taskDialog,
  taskRow,
  test,
  undoNotice,
  untilOnServer,
} from './fixtures.ts';

// Thursday 24 December 2026, noon in the account's zone (the browser's, set at sign-up).
const THURSDAY = new Date('2026-12-24T12:00:00Z');

test.use({ timezoneId: 'Europe/London' });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(THURSDAY);
});

/** A date's row in task detail: its label and what it says. */
function dateRow(page: Page, field: 'Schedule' | 'Deadline'): Locator {
  return taskDialog(page).getByRole('button', { name: new RegExp(`^${field}`) });
}

/** Opens a date's picker from task detail. */
async function openPicker(page: Page, field: 'Schedule' | 'Deadline'): Promise<Locator> {
  await dateRow(page, field).click();
  const picker = page.getByRole('dialog', { name: field, exact: true });
  await expect(picker).toBeVisible();
  return picker;
}

/** Types into the picker's text box, which has focus when it opens, and checks the line under it. */
async function type(picker: Locator, text: string, line: string | RegExp): Promise<void> {
  const box = picker.getByRole('textbox', { name: 'Type a date' });
  await expect(box).toBeFocused();
  await box.fill(text);
  await expect(picker.getByText(line)).toBeVisible();
}

test.describe('Recurring tasks', () => {
  test('Recurrence in the schedule field', async ({ page, signUp }) => {
    await signUp(page, 'repeat-typed');
    await openNewTask(page, 'Take out trash');

    // When the user types "monday" into a task's schedule
    let picker = await openPicker(page, 'Schedule');
    await type(picker, 'monday', 'Monday');
    await page.keyboard.press('Enter');
    await expect(picker).toBeHidden();

    // Then it is scheduled for the coming Monday and doesn't recur
    await expect(dateRow(page, 'Schedule')).toHaveAccessibleName('Schedule: Monday');

    // When the user types "every monday" into it instead
    picker = await openPicker(page, 'Schedule');
    await type(picker, 'every monday', /Every Mon · first Mon, Dec 28/);
    await page.keyboard.press('Enter');
    await expect(picker).toBeHidden();

    // Then it recurs every Monday, starting the coming Monday
    await expect(dateRow(page, 'Schedule')).toHaveAccessibleName('Schedule: Monday · Every Mon');
  });

  test('Set a recurrence without typing', async ({ page, signUp, contentChanges }) => {
    await signUp(page, 'repeat-menu');
    // Given "Do laundry" is scheduled for Saturday
    const laundry = await openNewTask(page, 'Do laundry');
    await untilOnServer(contentChanges, laundry);
    await setTaskFields(page, laundry, { schedule: '2026-12-26' });
    await expect(dateRow(page, 'Schedule')).toHaveAccessibleName('Schedule: Saturday');

    // When the user opens Repeat in its schedule picker
    const picker = await openPicker(page, 'Schedule');
    await picker.getByRole('button', { name: "Repeat: Don't repeat" }).click();

    // Then "Every week on Saturday" is offered, and choosing it makes the task recur every Saturday
    const weekly = picker.getByRole('button', { name: 'Every week on Saturday' });
    await expect(weekly).toBeVisible();
    await weekly.click();
    await expect(picker).toBeHidden();
    await expect(dateRow(page, 'Schedule')).toHaveAccessibleName('Schedule: Saturday · Every Sat');
  });

  test('A typed repeat without a day', async ({ page, signUp, contentChanges }) => {
    await signUp(page, 'repeat-no-day');
    // Given it is Thursday, and "Do laundry" is scheduled for Saturday
    const laundry = await openNewTask(page, 'Do laundry');
    await untilOnServer(contentChanges, laundry);
    await setTaskFields(page, laundry, { schedule: '2026-12-26' });
    await expect(dateRow(page, 'Schedule')).toHaveAccessibleName('Schedule: Saturday');

    // When the user types "every week" into its schedule
    const picker = await openPicker(page, 'Schedule');
    await type(picker, 'every week', /Every Sat · first Sat, Dec 26/);
    await page.keyboard.press('Enter');
    await expect(picker).toBeHidden();

    // Then it recurs every Saturday, starting this Saturday
    await expect(dateRow(page, 'Schedule')).toHaveAccessibleName('Schedule: Saturday · Every Sat');
  });

  test('A typed repeat keeps the time', async ({ page, signUp, contentChanges }) => {
    await signUp(page, 'repeat-keeps-time');
    // Given "Do laundry" is scheduled for Saturday at 9:00
    const laundry = await openNewTask(page, 'Do laundry');
    await untilOnServer(contentChanges, laundry);
    await setTaskFields(page, laundry, { schedule: '2026-12-26T09:00+00:00[Europe/London]' });
    await expect(dateRow(page, 'Schedule')).toHaveAccessibleName(/^Schedule: Saturday 9:00\sAM$/);

    // When the user types "every week" into its schedule
    const picker = await openPicker(page, 'Schedule');
    await type(picker, 'every week', /Every Sat at 9:00\sAM · first Sat, Dec 26/);
    await page.keyboard.press('Enter');

    // Then it recurs every Saturday at 9:00
    await expect(dateRow(page, 'Schedule')).toHaveAccessibleName(
      /^Schedule: Saturday 9:00\sAM · Every Sat at 9:00\sAM$/,
    );
  });

  test("Interval in Todoist's phrasing", async ({ page, signUp }) => {
    await signUp(page, 'repeat-interval');
    await openNewTask(page, 'Get a haircut');

    // When the user types "every! 2 weeks" into a task's schedule
    const picker = await openPicker(page, 'Schedule');
    await type(picker, 'every! 2 weeks', /2 weeks after completion · first Thu, Dec 24/);
    await page.keyboard.press('Enter');

    // Then it recurs 2 weeks after each completion
    await expect(dateRow(page, 'Schedule')).toHaveAccessibleName(
      'Schedule: Today · 2 weeks after completion',
    );
  });

  test('Only the schedule recurs', async ({ page, signUp }) => {
    await signUp(page, 'repeat-deadline');
    await openNewTask(page, 'File taxes');

    // When the user types "every monday" into a task's deadline
    const picker = await openPicker(page, 'Deadline');
    await type(picker, 'every monday', 'Only the schedule can repeat');

    // Then it is rejected with a message explaining that only the schedule can repeat
    await page.keyboard.press('Enter');
    await expect(picker).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();
    await expect(dateRow(page, 'Deadline')).toHaveAccessibleName('Deadline: not set');
  });

  test("Complete forever from a row's menu", async ({ page, signUp, contentChanges }) => {
    await signUp(page, 'repeat-forever-row');
    // Given "Yoga class" recurs every Tuesday, and is shown in the list
    const yoga = await openNewTask(page, 'Yoga class');
    await closeTask(page);
    await untilOnServer(contentChanges, yoga);
    await setTaskFields(page, yoga, {
      schedule: '2026-12-29',
      recurrence: {
        kind: 'fixed',
        unit: 'week',
        every: 1,
        weekdays: ['tue'],
        anchor: '2026-12-29',
      },
    });
    const row = taskRow(page, 'Yoga class');
    await expect(row).toContainText('Tuesday');

    // When the user opens its menu and chooses Complete forever
    await chooseInRow(page, 'Yoga class', 'Complete forever');

    // Then "Yoga class" is complete and doesn't come back, and a notice offers Undo
    await expect(row).toHaveCount(0);
    await expect(undoNotice(page)).toContainText('Completed “Yoga class” forever');
    await showCompleted(page);
    await expect(row.getByRole('checkbox', { name: 'Complete Yoga class' })).toBeChecked();
    await expect(row).toContainText('Tuesday');
  });
});
