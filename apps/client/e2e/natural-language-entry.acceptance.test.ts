import type { Locator, Page } from '@playwright/test';
import {
  createDialog,
  createList,
  createTag,
  expect,
  expectTitle,
  openCreateDialog,
  openInbox,
  openNewTask,
  openTask,
  taskDialog,
  test,
  undoNotice,
} from './fixtures.ts';

// Thursday 24 December 2026, noon in the account's zone (the browser's, set at sign-up).
const THURSDAY = new Date('2026-12-24T12:00:00Z');
/** For picking the coming Friday, which on a Thursday is "Tomorrow". */
const MONDAY = new Date('2026-12-21T12:00:00Z');

test.use({ timezoneId: 'Europe/London' });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(THURSDAY);
});

/** The title's box in the create dialog. */
const nameBox = (page: Page): Locator =>
  createDialog(page).getByRole('textbox', { name: 'Task name' });

/** The title's box in task detail. */
const openTitle = (page: Page): Locator => taskDialog(page).getByRole('textbox', { name: 'Title' });

/** The names the menu offers. */
const offered = (page: Page): Locator => createDialog(page).getByRole('option');
const offeredTitles = (page: Page): Locator => offered(page).locator('.ellipsis');

/** Types a title in the create dialog, letter by letter, and checks what is highlighted in it. */
async function typeTitle(page: Page, title: string, highlighted: string[]): Promise<void> {
  await openCreateDialog(page);
  await page.keyboard.type(title);
  await expect(nameBox(page).locator('mark')).toHaveText(highlighted);
}

/** Adds what is typed with Enter, closes the dialog, and opens the task, which is titled `title`. */
async function addAndOpen(page: Page, title: string, list = 'Inbox'): Promise<void> {
  await page.keyboard.press('Enter');
  await expectTitle(nameBox(page), '');
  await page.keyboard.press('Escape');
  await expect(createDialog(page)).toBeHidden();
  await page
    .getByRole('navigation', { name: 'Navigation' })
    .getByRole('link', { name: new RegExp(`^${list}( \\d+ next up)?$`) })
    .click();
  await openTask(page, title);
  await expect(taskDialog(page).getByRole('button', { name: `List: ${list}` })).toBeVisible();
}

/** Checks the open task's dates; those not named must not be set. */
async function expectDates(
  page: Page,
  dates: { Schedule?: string; Deadline?: string; Prioritize?: string },
): Promise<void> {
  for (const field of ['Schedule', 'Deadline', 'Prioritize'] as const) {
    await expect(
      taskDialog(page).getByRole('button', { name: new RegExp(`^${field}: `) }),
    ).toHaveAccessibleName(`${field}: ${dates[field] ?? 'not set'}`);
  }
}

/** Picks a day with the create dialog's date chip. The month shown is December 2026. */
async function pickWithChip(page: Page, day: string): Promise<void> {
  await createDialog(page)
    .getByRole('button', { name: /^Date: / })
    .click();
  const picker = page.getByRole('dialog', { name: 'Schedule', exact: true });
  await picker.getByRole('button', { name: day, exact: true }).click();
  await page.keyboard.press('Escape');
  // The picker gives focus back to its chip once it has gone.
  await expect(createDialog(page).getByRole('button', { name: /^Date: / })).toBeFocused();
}

test.describe('Natural-language entry', () => {
  test("Parse a new task's title", async ({ page, signUp }) => {
    await signUp(page, 'nle-parse');
    // Given the user has a list "Home" and a tag "phone"
    await createList(page, 'Home');
    await createTag(page, 'phone');
    await openInbox(page);

    // When the user creates "Call plumber tomorrow at 3pm #Home @phone"
    await typeTitle(page, 'Call plumber tomorrow at 3pm #Home @phone', [
      'tomorrow at 3pm',
      '#Home',
      '@phone',
    ]);

    // Then the task is titled "Call plumber", scheduled for tomorrow at 15:00, in "Home", tagged
    // "phone"
    await addAndOpen(page, 'Call plumber', 'Home');
    await expectDates(page, { Schedule: 'Tomorrow 3:00\u202fPM' });
    await expect(taskDialog(page).getByText('phone', { exact: true })).toBeVisible();
  });

  test("Recurrence in a new task's title", async ({ page, signUp }) => {
    await signUp(page, 'nle-recurrence');
    // When the user creates a task titled "Water plants every Monday at 9am"
    await typeTitle(page, 'Water plants every Monday at 9am', ['every Monday at 9am']);

    // Then the task is titled "Water plants" and recurs every Monday at 09:00
    await addAndOpen(page, 'Water plants');
    await expectDates(page, {
      Schedule: 'Monday 9:00\u202fAM · Every Mon at 9:00\u202fAM',
    });
  });

  test('An approximate time after a day', async ({ page, signUp }) => {
    await signUp(page, 'nle-around');
    // When the user creates a task titled "Dinner friday around 7pm"
    await typeTitle(page, 'Dinner friday around 7pm', ['friday around 7pm']);
    // Then the task is titled "Dinner" and scheduled for Friday at 19:00
    await addAndOpen(page, 'Dinner');
    await expectDates(page, { Schedule: 'Tomorrow 7:00\u202fPM' });
  });

  test('Recurring date in a date field', async ({ page, signUp }) => {
    await signUp(page, 'nle-repeat');
    // Given a task "Water plants"
    await openNewTask(page, 'Water plants');

    // When the user types "every Monday at 9am" into its schedule
    const row = taskDialog(page).getByRole('button', { name: /^Schedule/ });
    await row.click();
    const picker = page.getByRole('dialog', { name: 'Schedule', exact: true });
    await picker.getByRole('textbox', { name: 'Type a date' }).fill('every Monday at 9am');
    await expect(picker.getByText(/Every Mon at 9:00\sAM · first Mon, /)).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(picker).toBeHidden();

    // Then it recurs every Monday at 09:00
    await expect(row).toHaveAccessibleName(/^Schedule: Monday 9:00\sAM · Every Mon at 9:00\sAM$/);
  });

  test('New list needs confirmation', async ({ page, signUp }) => {
    await signUp(page, 'nle-new-list');
    // Given the user has no list "Garage"
    // When the user types "Sweep floor #Garage"
    await typeTitle(page, 'Sweep floor #Garage', []);
    // Then creating the list "Garage" is offered
    await expect(offeredTitles(page)).toHaveText(['Create list “Garage”']);
    await expect(offered(page)).toHaveAttribute('aria-selected', 'false');

    // And the list is created only if the user chooses it
    await addAndOpen(page, 'Sweep floor #Garage');
    const lists = page.getByRole('navigation', { name: 'Navigation' }).locator('[data-list-id]');
    await expect(lists.filter({ hasText: 'Garage' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(taskDialog(page)).toBeHidden();

    await typeTitle(page, 'Mop floor #Garage', []);
    await offered(page).click();
    await expect(nameBox(page).locator('mark')).toHaveText(['#Garage']);
    await addAndOpen(page, 'Mop floor', 'Garage');
  });

  test('Dismiss a recognized part', async ({ page, signUp }) => {
    await signUp(page, 'nle-dismiss');
    // When the user types "Read Tomorrow" and clicks the highlighted "Tomorrow"
    await typeTitle(page, 'Read Tomorrow', ['Tomorrow']);
    await nameBox(page).locator('mark').click();
    await expect(nameBox(page).locator('mark')).toHaveCount(0);

    // Then the task is titled "Read Tomorrow" with no schedule
    await addAndOpen(page, 'Read Tomorrow');
    await expectDates(page, {});
  });

  test('The last date in a title counts', async ({ page, signUp }) => {
    await signUp(page, 'nle-last');
    // When the user creates "Send Monday report tomorrow"
    await typeTitle(page, 'Send Monday report tomorrow', ['tomorrow']);

    // Then the task is titled "Send Monday report" and scheduled for tomorrow
    await addAndOpen(page, 'Send Monday report');
    await expectDates(page, { Schedule: 'Tomorrow' });
  });

  test('Dismissing the last date brings back the earlier one', async ({ page, signUp }) => {
    await signUp(page, 'nle-earlier');
    // Given the user has typed "Call doctor about Tuesday appointment tomorrow" in a new task's
    // title, and only "tomorrow" is highlighted
    const title = 'Call doctor about Tuesday appointment tomorrow';
    await typeTitle(page, title, ['tomorrow']);
    const highlighted = nameBox(page).locator('mark');

    // When they click "tomorrow"
    await highlighted.click();

    // Then only "Tuesday" is highlighted
    await expect(highlighted).toHaveText(['Tuesday']);

    // And clicking that too leaves the whole title as typed, with no schedule
    await highlighted.click();
    await expect(highlighted).toHaveCount(0);
    await addAndOpen(page, title);
    await expectDates(page, {});
  });

  test('The longest matching name is used', async ({ page, signUp }) => {
    await signUp(page, 'nle-longest');
    // Given the user has the lists "Home" and "Home Garage"
    await createList(page, 'Home');
    await createList(page, 'Home Garage');
    await openInbox(page);

    // When the user creates "Sweep floor #Home Garage today" without picking from the menu
    await typeTitle(page, 'Sweep floor #Home Garage today', ['#Home Garage', 'today']);

    // Then the task is titled "Sweep floor", scheduled for today, in "Home Garage"
    await addAndOpen(page, 'Sweep floor', 'Home Garage');
    await expectDates(page, { Schedule: 'Today' });
  });

  test('Lists with the same title are picked from the menu', async ({ page, signUp }) => {
    await signUp(page, 'nle-same-title');
    // Given the user has two lists "Home"
    await createList(page, 'Home');
    await openInbox(page);
    await createList(page, 'Home');
    await openInbox(page);

    // When the user types "Sweep floor #Home" without picking from the menu
    await typeTitle(page, 'Sweep floor #Home', []);

    // Then neither list is chosen, and both are offered
    await expect(offeredTitles(page)).toHaveText(['Home', 'Home']);
    for (const list of await offered(page).all()) {
      await expect(list).toHaveAttribute('aria-selected', 'false');
    }
    await expect(createDialog(page).getByRole('button', { name: 'List: Inbox' })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(offered(page)).toHaveCount(2);
    await expectTitle(nameBox(page), 'Sweep floor #Home');
  });

  test('Deadline in the title', async ({ page, signUp }) => {
    await signUp(page, 'nle-braces');
    // When the user creates "File taxes {April 15}"
    await typeTitle(page, 'File taxes {April 15}', ['{April 15}']);

    // Then the task is titled "File taxes" with a deadline of April 15
    await addAndOpen(page, 'File taxes');
    await expectDates(page, { Deadline: 'Thu, Apr 15, 2027' });
  });

  test('Deadline in words', async ({ page, signUp }) => {
    await signUp(page, 'nle-by');
    // When the user creates "Finish report by friday"
    await typeTitle(page, 'Finish report by friday', ['by friday']);

    // Then the task is titled "Finish report" with a deadline of the coming Friday and no schedule
    await addAndOpen(page, 'Finish report');
    await expectDates(page, { Deadline: 'Tomorrow' });
  });

  test('Deadline with a time', async ({ page, signUp }) => {
    await signUp(page, 'nle-due-time');
    // When the user creates "Submit form due on Saturday at 5pm"
    await typeTitle(page, 'Submit form due on Saturday at 5pm', ['due on Saturday at 5pm']);

    // Then the task is titled "Submit form" with a deadline of the coming Saturday at 17:00 and no
    // schedule
    await addAndOpen(page, 'Submit form');
    await expectDates(page, { Deadline: 'Saturday 5:00\u202fPM' });
  });

  test('Start date in words', async ({ page, signUp }) => {
    await signUp(page, 'nle-start');
    // When the user creates "Paint fence start on thursday"
    await typeTitle(page, 'Paint fence start on thursday', ['start on thursday']);

    // Then the task is titled "Paint fence" and scheduled for the coming Thursday, which on a
    // Thursday is a week later
    await addAndOpen(page, 'Paint fence');
    await expectDates(page, { Schedule: 'Thu, Dec 31' });
  });

  test('Prioritize date in words', async ({ page, signUp }) => {
    await signUp(page, 'nle-prioritize');
    // When the user creates "Renew passport prioritize on Friday"
    await typeTitle(page, 'Renew passport prioritize on Friday', ['prioritize on Friday']);

    // Then the task is titled "Renew passport" with a prioritize date of the coming Friday and no
    // schedule
    await addAndOpen(page, 'Renew passport');
    await expectDates(page, { Prioritize: 'Tomorrow' });
  });

  test('Three dates in one title', async ({ page, signUp }) => {
    await signUp(page, 'nle-three');
    // When the user creates "Paint fence start on thursday prioritize on friday deadline next week"
    await typeTitle(page, 'Paint fence start on thursday prioritize on friday deadline next week', [
      'start on thursday',
      'prioritize on friday',
      'deadline next week',
    ]);

    // Then the task is titled "Paint fence", with each date set to what was typed for it, the
    // deadline being the Friday of next week
    await addAndOpen(page, 'Paint fence');
    await expectDates(page, {
      Schedule: 'Thu, Dec 31',
      Deadline: 'Fri, Jan 1, 2027',
      Prioritize: 'Tomorrow',
    });
  });

  test('Next week starts on its first day, and is due on its Friday', async ({ page, signUp }) => {
    await signUp(page, 'nle-next-week');
    // Given the user's week starts on Monday
    await page.goto('/settings/language');
    await page.getByRole('combobox', { name: 'First day of the week' }).click();
    await page.getByRole('option', { name: 'Monday', exact: true }).click();
    await openInbox(page);
    await openNewTask(page, 'Paint fence');

    // When they type "next week" into a task's schedule, prioritize date and deadline
    for (const [field, dialog] of [
      ['Schedule', 'Schedule'],
      ['Prioritize', 'Prioritize date'],
      ['Deadline', 'Deadline'],
    ] as const) {
      await taskDialog(page)
        .getByRole('button', { name: new RegExp(`^${field}: `) })
        .click();
      const picker = page.getByRole('dialog', { name: dialog, exact: true });
      await picker.getByRole('textbox', { name: 'Type a date' }).fill('next week');
      await page.keyboard.press('Enter');
      await expect(picker).toBeHidden();
    }

    // Then the schedule and the prioritize date are Monday of next week, and the deadline is its
    // Friday
    await expectDates(page, {
      Schedule: 'Monday',
      Prioritize: 'Monday',
      Deadline: 'Fri, Jan 1, 2027',
    });
  });

  test('A task that begins with "Start"', async ({ page, signUp }) => {
    await signUp(page, 'nle-begins-start');
    // When the user creates "Start Monday report"
    await typeTitle(page, 'Start Monday report', ['Monday']);

    // Then the task is titled "Start report" and scheduled for the coming Monday
    await addAndOpen(page, 'Start report');
    await expectDates(page, { Schedule: 'Monday' });
  });

  test('Type a date while editing a title', async ({ page, signUp }) => {
    await signUp(page, 'nle-edit-date');
    await openInbox(page);
    // Given a task "Call plumber"
    await openNewTask(page, 'Call plumber');

    // When the user changes its title to "Call plumber tomorrow"
    await openTitle(page).focus();
    await page.keyboard.type(' tomorrow');
    await expect(openTitle(page).locator('mark')).toHaveText(['tomorrow']);
    await page.keyboard.press('Enter');

    // Then the task is titled "Call plumber" and scheduled for tomorrow
    await expectTitle(openTitle(page), 'Call plumber');
    await expectDates(page, { Schedule: 'Tomorrow' });
  });

  test('Words already in a title are left alone', async ({ page, signUp }) => {
    await signUp(page, 'nle-edit-old');
    await openInbox(page);
    // Given a task titled "Raed Tomorrow and Tomorrow" with no schedule
    await openCreateDialog(page);
    await page.keyboard.type('Raed Tomorrow and Tomorrow');
    // Dismissing the last one gives the highlight to the one before it.
    await nameBox(page).locator('mark').click();
    await nameBox(page).locator('mark').click();
    await expect(nameBox(page).locator('mark')).toHaveCount(0);
    await addAndOpen(page, 'Raed Tomorrow and Tomorrow');
    await expectDates(page, {});

    // When the user corrects "Raed" to "Read"
    await openTitle(page).focus();
    await page.keyboard.press('Home');
    for (const key of ['ArrowRight', 'Delete', 'Delete', 'e', 'a']) await page.keyboard.press(key);
    await expectTitle(openTitle(page), 'Read Tomorrow and Tomorrow');
    await expect(openTitle(page).locator('mark')).toHaveCount(0);
    await page.keyboard.press('Enter');

    // Then the task is titled "Read Tomorrow and Tomorrow" with no schedule
    await expect(undoNotice(page)).toContainText('Renamed to “Read Tomorrow and Tomorrow”');
    await expectTitle(openTitle(page), 'Read Tomorrow and Tomorrow');
    await expectDates(page, {});
  });

  test('Lengths and fractions stay in the title', async ({ page, signUp }) => {
    await signUp(page, 'nle-lengths');
    // When the user creates "Book 2 weeks holiday"
    await typeTitle(page, 'Book 2 weeks holiday', []);

    // Then the task is titled "Book 2 weeks holiday" with no schedule
    await addAndOpen(page, 'Book 2 weeks holiday');
    await expectDates(page, {});
  });

  test('A number before a day stays in the title', async ({ page, signUp }) => {
    await signUp(page, 'nle-number');
    // When the user creates "Finish chapter 12 tomorrow at 5pm"
    await typeTitle(page, 'Finish chapter 12 tomorrow at 5pm', ['tomorrow at 5pm']);

    // Then the task is titled "Finish chapter 12" and scheduled for tomorrow at 17:00
    await addAndOpen(page, 'Finish chapter 12');
    await expectDates(page, { Schedule: 'Tomorrow 5:00\u202fPM' });
  });

  test('A part of the day stays in the title', async ({ page, signUp }) => {
    await signUp(page, 'nle-morning');
    // When the user creates "Call mom tomorrow morning"
    await typeTitle(page, 'Call mom tomorrow morning', ['tomorrow']);

    // Then the task is titled "Call mom morning" and scheduled for tomorrow
    await addAndOpen(page, 'Call mom morning');
    await expectDates(page, { Schedule: 'Tomorrow' });
  });

  test('From one time to another', async ({ page, signUp }) => {
    await signUp(page, 'nle-from');
    // When the user creates "Meeting from 3pm to 5pm"
    await typeTitle(page, 'Meeting from 3pm to 5pm', ['from 3pm to 5pm']);

    // Then the task is titled "Meeting" and scheduled for 15:00 for 2 hours
    await addAndOpen(page, 'Meeting');
    await expectDates(page, { Schedule: 'Today 3:00\u202fPM to 5:00\u202fPM' });
  });

  test("A time that a repeat can't take", async ({ page, signUp }) => {
    await signUp(page, 'nle-repeat-range');
    // When the user creates "Standup every weekday 9:30-9:45"
    await typeTitle(page, 'Standup every weekday 9:30-9:45', ['every weekday']);

    // Then the task is titled "Standup 9:30-9:45" and recurs every weekday
    await addAndOpen(page, 'Standup 9:30-9:45');
    await expectDates(page, { Schedule: 'Today · Every weekday' });
  });

  test('Picking a date after typing one', async ({ page, signUp }) => {
    await page.clock.setFixedTime(MONDAY);
    await signUp(page, 'nle-pick-after');
    // Given the user has typed "Call plumber tomorrow" in a new task's title
    await typeTitle(page, 'Call plumber tomorrow', ['tomorrow']);

    // When they pick Friday with the date chip and create the task
    await pickWithChip(page, '25 December 2026');
    await expect(nameBox(page).locator('mark')).toHaveCount(0);
    await nameBox(page).focus();

    // Then the task is titled "Call plumber tomorrow" and scheduled for Friday
    await addAndOpen(page, 'Call plumber tomorrow');
    await expectDates(page, { Schedule: 'Friday' });
  });

  test('Typing a date after picking one', async ({ page, signUp }) => {
    await page.clock.setFixedTime(MONDAY);
    await signUp(page, 'nle-type-after');
    // Given the user has picked Friday with a new task's date chip
    await openCreateDialog(page);
    await page.keyboard.type('Call plumber');
    await pickWithChip(page, '25 December 2026');
    const chip = createDialog(page).getByRole('button', { name: /^Date: / });
    await expect(chip).toHaveAccessibleName('Date: Friday');

    // When they create the task with the title "Call plumber tomorrow"
    await nameBox(page).focus();
    await page.keyboard.type(' tomorrow');
    await expect(chip).toHaveAccessibleName('Date: Tomorrow');

    // Then the task is titled "Call plumber" and scheduled for tomorrow
    await addAndOpen(page, 'Call plumber');
    await expectDates(page, { Schedule: 'Tomorrow' });
  });

  test('Move a task by editing its title', async ({ page, signUp }) => {
    await signUp(page, 'nle-edit-move');
    // Given a task "Sweep floor" in "Home", and a list "Garage"
    await createList(page, 'Garage');
    await createList(page, 'Home');
    await openNewTask(page, 'Sweep floor');
    const list = (name: string): Locator =>
      taskDialog(page).getByRole('button', { name: `List: ${name}` });
    await expect(list('Home')).toBeVisible();

    // When the user changes its title to "Sweep floor #Garage"
    await openTitle(page).focus();
    await page.keyboard.type(' #Garage');
    await page.keyboard.press('Enter');

    // Then the task is titled "Sweep floor" and is in "Garage"
    await expect(list('Garage')).toBeVisible();
    await expectTitle(openTitle(page), 'Sweep floor');

    // And one Undo takes back both
    await undoNotice(page).getByRole('button', { name: 'Undo' }).click();
    await expect(list('Home')).toBeVisible();
    await expectTitle(openTitle(page), 'Sweep floor');
  });

  test('Recognition turned off', async ({ page, signUp }) => {
    await signUp(page, 'nle-off');
    await createList(page, 'Home');
    // Given the setting to recognize details in titles is off
    await page.goto('/settings/tasks');
    const setting = page.getByRole('switch', { name: 'Recognize details in titles' });
    await expect(setting).toHaveAttribute('aria-checked', 'true');
    await setting.click();
    await expect(setting).toHaveAttribute('aria-checked', 'false');
    await openInbox(page);

    // When the user creates "Call plumber tomorrow #Home"
    await typeTitle(page, 'Call plumber tomorrow #Home', []);
    await expect(offered(page)).toHaveCount(0);

    // Then the task is titled "Call plumber tomorrow #Home", in their default list, with no
    // schedule
    await addAndOpen(page, 'Call plumber tomorrow #Home');
    await expectDates(page, {});
  });
});
