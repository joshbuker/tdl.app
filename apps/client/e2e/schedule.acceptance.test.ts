import type { Locator, Page } from '@playwright/test';
import {
  closeTask,
  expect,
  openNewTask,
  openTaskId,
  setTaskFields,
  taskDialog,
  test,
  untilOnServer,
} from './fixtures.ts';

// Monday 2026-11-16, in the zone the account is in (the browser's, set at sign-up).
const MONDAY = new Date('2026-11-16T12:00:00Z');

test.use({ timezoneId: 'Europe/London' });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(MONDAY);
});

/** The schedule's row in task detail: its label and what it says. */
function scheduleRow(page: Page): Locator {
  return taskDialog(page).getByRole('button', { name: /^Schedule/ });
}

/** Opens the schedule picker from task detail. */
async function openSchedule(page: Page): Promise<Locator> {
  await scheduleRow(page).click();
  const picker = page.getByRole('dialog', { name: 'Schedule', exact: true });
  await expect(picker).toBeVisible();
  return picker;
}

/** Chooses a day in the picker's calendar (the month shown is November 2026). */
async function pickDay(picker: Locator, day: number): Promise<void> {
  await picker.getByRole('button', { name: `${day} November 2026`, exact: true }).click();
}

/** Opens the picker's Time or Duration row, and gives its choices. */
async function openRow(picker: Locator, row: 'Time' | 'Duration'): Promise<Locator> {
  await picker.getByRole('button', { name: new RegExp(`^${row}: `) }).click();
  return picker.getByRole('group', { name: row });
}

test.describe('Schedule', () => {
  test('Schedule a date only', async ({ page, signUp }) => {
    await signUp(page, 'sched-date');
    // When the user schedules "Call plumber" for Thursday
    await openNewTask(page, 'Call plumber');
    const picker = await openSchedule(page);
    await pickDay(picker, 19);
    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();

    // Then "Call plumber" shows Thursday and no time
    await expect(scheduleRow(page)).toContainText('Thursday');
    await expect(scheduleRow(page)).not.toContainText(/\d:\d\d/);
  });

  test('Phones open the picker without the keyboard', async ({ page, signUp }) => {
    // Given "alice" is on a phone
    await page.setViewportSize({ width: 390, height: 844 });
    await signUp(page, 'sched-phone-focus');
    await openNewTask(page, 'Call plumber');

    // When "alice" opens a task's schedule picker
    await taskDialog(page).getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Schedule' }).click();
    let picker = page.getByRole('dialog', { name: 'Schedule', exact: true });
    await expect(picker).toBeVisible();
    const box = () => picker.getByRole('textbox', { name: 'Type a date' });

    // Then its text box isn't focused, so the keyboard stays down (focus is in the sheet itself)
    await expect
      .poll(() => picker.evaluate((el) => el.contains(document.activeElement)))
      .toBe(true);
    await page.waitForTimeout(500); // past the sheet's opening animation, when focus would move
    await expect(box()).not.toBeFocused();
    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();

    // And on desktop the text box is focused, ready to type
    await page.setViewportSize({ width: 1280, height: 720 });
    picker = await openSchedule(page);
    await expect(box()).toBeFocused();
  });

  test('Duration without a date', async ({ page, signUp }) => {
    await signUp(page, 'sched-duration');
    // When the user gives "Write report" a duration of 2 hours
    await openNewTask(page, 'Write report');
    const picker = await openSchedule(page);
    await (await openRow(picker, 'Duration')).getByRole('button', { name: '2 hours' }).click();
    await page.keyboard.press('Escape');

    // Then "Write report" shows its duration and has no date
    await expect(scheduleRow(page)).toContainText('2 hours');
    await expect(scheduleRow(page)).not.toContainText(/Today|Tomorrow|day/);
  });

  test('Time needs a date', async ({ page, signUp }) => {
    await signUp(page, 'sched-time');
    // Given "Call plumber" has no date and does not repeat
    await openNewTask(page, 'Call plumber');
    // When the user tries to give it a time of 09:00 only
    const picker = await openSchedule(page);
    await (await openRow(picker, 'Time')).getByRole('button', { name: /^9:00/ }).click();

    // Then the time is not saved and the user is asked for a date
    await expect(picker.getByText('Pick a date first: a time needs one.')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(scheduleRow(page)).toHaveAccessibleName('Schedule: not set');
  });

  test('Date, time and duration', async ({ page, signUp }) => {
    await signUp(page, 'sched-all');
    // When the user schedules "Dentist" for Thursday at 17:00 for 1 hour
    await openNewTask(page, 'Dentist');
    const picker = await openSchedule(page);
    await pickDay(picker, 19);
    await (await openRow(picker, 'Time')).getByRole('button', { name: /^5:00/ }).click();
    await (await openRow(picker, 'Duration')).getByRole('button', { name: '1 hour' }).click();
    await page.keyboard.press('Escape');

    // Then "Dentist" shows Thursday 17:00 to 18:00 (as the account shows times)
    await expect(scheduleRow(page)).toContainText(/Thursday 5:00\s*PM to 6:00\s*PM/);
  });

  test('Duration in days', async ({ page, signUp }) => {
    await signUp(page, 'sched-days');
    // When the user gives "Paint fence" a duration of 2 days
    await openNewTask(page, 'Paint fence');
    const picker = await openSchedule(page);
    const duration = await openRow(picker, 'Duration');
    await duration.getByRole('button', { name: 'Other…' }).click();
    await picker.getByRole('spinbutton', { name: 'Amount' }).fill('2');
    await picker.getByRole('button', { name: 'Days', exact: true }).click();
    await picker.getByRole('button', { name: 'Set', exact: true }).click();
    await page.keyboard.press('Escape');

    // Then "Paint fence" shows a duration of 2 days
    await expect(scheduleRow(page)).toContainText('2 days');
  });

  test('Changing one part keeps the others', async ({ page, signUp, contentChanges }) => {
    await signUp(page, 'sched-keep');
    // Given "Dentist" is scheduled for Thursday at 17:00 for 1 hour
    await openNewTask(page, 'Dentist');
    const dentist = openTaskId(page);
    await untilOnServer(contentChanges, dentist);
    await setTaskFields(page, dentist, {
      schedule: '2026-11-19T17:00+00:00[Europe/London]',
      duration: 'PT1H',
    });
    await expect(scheduleRow(page)).toContainText(/Thursday 5:00\s*PM to 6:00\s*PM/);

    // When the user changes the date to Friday
    const picker = await openSchedule(page);
    await pickDay(picker, 20);
    await page.keyboard.press('Escape');

    // Then "Dentist" shows Friday 17:00 to 18:00
    await expect(scheduleRow(page)).toContainText(/Friday 5:00\s*PM to 6:00\s*PM/);
    await closeTask(page);
  });
});
