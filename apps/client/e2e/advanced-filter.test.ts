import type { Browser, Locator, Page } from '@playwright/test';
import type { FilterGroup } from '@tdl/domain';
import {
  addTask,
  advancedFilter,
  chooseIn,
  closeTask,
  createList,
  createTag,
  expect,
  logIn,
  openNewTask,
  quickFilters,
  searchDialog,
  searchField,
  searchResults,
  setTaskFields,
  tagTask,
  test,
  trashOnServer,
  untilOnServer,
} from './fixtures.ts';

// The advanced filter's builder, beyond the Filtering and sorting spec's scenarios: on wide screens
// and phones, unfinished conditions, two devices, the keyboard, and small windows.

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 720 };
const DEVICES = [
  ['desktop', DESKTOP],
  ['a phone', PHONE],
] as const;

const UNFINISHED = "Not used until it's filled in";

const chip = (page: Page, name: string): Locator =>
  quickFilters(page).getByRole('button', { name, exact: true });

/** A condition or a group of the builder. */
const box = (page: Page, name: string): Locator =>
  advancedFilter(page).getByRole('group', { name, exact: true });

/** The builder's outermost group. */
const outermost = (page: Page): Locator => box(page, 'Show tasks that match');

const conditions = (page: Page): Locator =>
  advancedFilter(page).getByRole('group', { name: /^Condition/ });

async function expectTasks(page: Page, titles: string[]): Promise<void> {
  await expect(page.getByRole('main').locator('[data-task-id]').getByRole('link')).toHaveText(
    titles,
  );
}

/** Opens the builder from + Filter. */
async function openBuilder(page: Page): Promise<void> {
  await chip(page, 'Add filter').click();
  await page
    .getByRole('dialog', { name: 'Add filter' })
    .getByRole('button', { name: 'Advanced filter…' })
    .click();
  await expect(outermost(page)).toBeFocused();
}

async function closeBuilder(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(advancedFilter(page)).toBeHidden();
}

/** Adds a condition on the title at the end of the outermost group, the `place`th of as many. */
async function addTitle(page: Page, place: number, text: string): Promise<void> {
  const name = `Condition ${String(place)} of ${String(place)}`;
  await outermost(page).getByRole('button', { name: 'Add condition' }).last().click();
  await chooseIn(page, name, 'Field', 'Title');
  await box(page, name).getByRole('textbox', { name: 'Text' }).fill(text);
}

/** Another device of the same user, on All tasks. */
async function secondDevice(browser: Browser, username: string): Promise<Page> {
  const context = await browser.newContext({ viewport: DESKTOP });
  const other = await context.newPage();
  await logIn(other, username);
  await other.goto('/presets/all/list');
  return other;
}

/** Turns an advanced filter on without the builder, as another device could have. */
async function withStored(
  page: Page,
  insert: (username: string, field: string, value: unknown) => Promise<void>,
  username: string,
  filter: FilterGroup,
  label: string,
): Promise<void> {
  await insert(username, 'preset.all.filterAdvanced', filter);
  await page.goto('/presets/all/list');
  // It may still be on its way when the page shows.
  await expect(async () => {
    await page.reload();
    await expect(chip(page, label)).toBeVisible({ timeout: 2_000 });
  }).toPass();
}

for (const [device, viewport] of DEVICES) {
  const width = String(viewport.width);

  test(`on ${device}, the page follows each condition of a nested filter at once`, async ({
    page,
    signUpByRequest,
    contentChanges,
  }) => {
    test.slow();
    await signUpByRequest(page, `advanced-nested-${width}`);
    const phone = await createTag(page, 'Phone');
    await createList(page, 'Home');
    const ids: Record<string, string> = {};
    for (const title of ['Mow lawn', 'Call plumber']) {
      ids[title] = await openNewTask(page, title);
      await closeTask(page);
      await untilOnServer(contentChanges, ids[title]);
    }
    await addTask(page, 'Paint fence');
    await createList(page, 'Work');
    ids['Send invoice'] = await openNewTask(page, 'Send invoice');
    await closeTask(page);
    await untilOnServer(contentChanges, ids['Send invoice']);
    await untilOnServer(contentChanges, phone);
    await setTaskFields(page, ids['Mow lawn'] ?? '', { deadline: '2020-01-01' });
    await setTaskFields(page, ids['Send invoice'], { deadline: '2020-01-01' });
    await tagTask(page, ids['Call plumber'] ?? '', phone);
    await page.setViewportSize(viewport);
    await page.goto('/presets/all/list');
    const all = ['Mow lawn', 'Call plumber', 'Paint fence', 'Send invoice'];
    const rows = page.getByRole('main').locator('[data-task-id]').getByRole('link');
    await expect(rows).toHaveCount(all.length);

    await openBuilder(page);
    await expect(chip(page, 'Filter: no conditions yet')).toBeAttached();
    await expect(chip(page, 'Remove the advanced filter')).toHaveCount(0);
    await outermost(page).getByRole('button', { name: 'Add condition' }).click();
    await expect(box(page, 'Condition 1 of 1').getByText(UNFINISHED)).toBeVisible();
    await expect(rows).toHaveCount(all.length);
    await chooseIn(page, 'Condition 1 of 1', 'Value', 'Home');
    await expect(rows).toHaveCount(3);
    await expect(chip(page, 'Filter: 1 condition')).toBeAttached();
    await page.keyboard.press('Escape');
    await expect(advancedFilter(page).getByText(UNFINISHED)).toHaveCount(0);

    await outermost(page).getByRole('button', { name: 'Add group' }).click();
    const inner = box(page, 'Group 1');
    await expect(inner.getByRole('radio', { name: 'Any of these' })).toBeChecked();
    await chooseIn(page, 'Condition 1 of 1, in group 1', 'Field', 'Deadline or implied');
    // Starts as overdue.
    await expectTasks(page, ['Mow lawn']);
    await inner.getByRole('button', { name: 'Add condition' }).click();
    await chooseIn(page, 'Condition 2 of 2, in group 1', 'Field', 'Tags');
    await chooseIn(page, 'Condition 2 of 2, in group 1', 'Value', 'Phone');
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: 'Call plumber' })).toHaveCount(1);
    await expect(chip(page, 'Filter: 3 conditions')).toBeAttached();
    await page.keyboard.press('Escape');

    // A group goes with all it holds.
    await inner.getByRole('button', { name: 'Remove group 1 and what it holds' }).click();
    await expect(conditions(page)).toHaveCount(1);
    await expect(rows).toHaveCount(3);
    await closeBuilder(page);
    await expect(chip(page, 'Filter: 1 condition')).toBeFocused();
    await page.reload();
    await expect(chip(page, 'Filter: 1 condition')).toBeVisible();
    await expect(rows).toHaveCount(3);
  });

  test(`on ${device}, opening and closing it on quick filters changes nothing`, async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, `advanced-look-${width}`);
    await page.setViewportSize(viewport);
    await page.goto('/presets/today/list');
    await chip(page, 'Deadline filter').click();
    await page
      .getByRole('dialog', { name: 'Deadline filter' })
      .getByRole('button', { name: 'Overdue' })
      .click();
    await expect(chip(page, 'Overdue')).toBeFocused();
    await openBuilder(page);
    await expect(conditions(page)).toHaveCount(2);
    await expect(chip(page, 'Filter: 2 conditions')).toBeAttached();
    await expect(chip(page, 'Overdue')).toHaveCount(0);
    // Nor does a condition that isn't filled in.
    await outermost(page).getByRole('button', { name: 'Add condition' }).click();
    await expect(advancedFilter(page).getByText(UNFINISHED)).toBeVisible();
    await closeBuilder(page);
    await expect(chip(page, 'Add filter')).toBeFocused();
    for (const reload of [false, true]) {
      if (reload) await page.reload();
      await expect(chip(page, 'Overdue')).toBeVisible();
      await expect(chip(page, 'Next up')).toHaveAttribute('aria-pressed', 'true');
      await expect(chip(page, 'Filter: 2 conditions')).toHaveCount(0);
    }
    await openBuilder(page);
    await expect(conditions(page)).toHaveCount(2);

    // Removing every condition turns the quick filters off too.
    await box(page, 'Condition 1 of 2')
      .getByRole('button', { name: /^Remove/ })
      .click();
    await box(page, 'Condition 1 of 1')
      .getByRole('button', { name: /^Remove/ })
      .click();
    await expect(chip(page, 'Filter: no conditions yet')).toBeAttached();
    await closeBuilder(page);
    await expect(chip(page, 'Deadline filter')).toBeVisible();
    await expect(chip(page, 'Next up')).toHaveAttribute('aria-pressed', 'false');
  });

  test(`on ${device}, text is stored once typing pauses, and on closing`, async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, `advanced-text-${width}`);
    await addTask(page, 'Buy milk');
    await addTask(page, 'Buy paint');
    await page.setViewportSize(viewport);
    await page.goto('/presets/all/list');
    await openBuilder(page);
    await addTitle(page, 1, 'milk');
    await expectTasks(page, ['Buy milk']);
    // Its place in the text stays, and spaces around it are kept in the box.
    const text = box(page, 'Condition 1 of 1').getByRole('textbox', { name: 'Text' });
    await expect(text).toBeFocused();
    await text.fill('paint ');
    await expectTasks(page, ['Buy paint']);
    await expect(text).toHaveValue('paint ');

    // Closing it stores what is typed at once.
    await text.fill('milk');
    await closeBuilder(page);
    await expectTasks(page, ['Buy milk']);

    // Emptied, it isn't used, and is gone the next time.
    await chip(page, 'Filter: 1 condition').click();
    await text.fill('');
    await expect(advancedFilter(page).getByText(UNFINISHED)).toBeVisible();
    await expect(chip(page, 'Filter: no conditions yet')).toBeAttached();
    await expect(conditions(page)).toHaveCount(1);
    await closeBuilder(page);
    await expect(chip(page, 'Add filter')).toBeFocused();
    await openBuilder(page);
    await expect(conditions(page)).toHaveCount(0);
  });

  test(`on ${device}, the keyboard alone builds, changes and removes it`, async ({
    page,
    signUpByRequest,
  }) => {
    test.slow();
    await signUpByRequest(page, `advanced-keyboard-${width}`);
    await addTask(page, 'Buy milk');
    await addTask(page, 'Mow lawn');
    await page.setViewportSize(viewport);
    await page.goto('/presets/all/list');
    const press = async (...keys: string[]): Promise<void> => {
      for (const key of keys) await page.keyboard.press(key);
    };
    const part = (condition: string, name: string) =>
      box(page, condition).getByRole('combobox', { name });
    /** Presses Enter, then again once focus has moved: that must do nothing more. */
    const twice = async (then: Locator): Promise<void> => {
      await press('Enter');
      await expect(then).toBeFocused();
      const count = await conditions(page).count();
      await press('Enter');
      await page.waitForTimeout(300);
      await expect(then).toBeFocused();
      await expect(conditions(page)).toHaveCount(count);
    };

    await chip(page, 'Add filter').focus();
    await press('Enter');
    await expect(
      page.getByRole('dialog', { name: 'Add filter' }).getByRole('button', { name: 'Tags' }),
    ).toBeFocused();
    await press('End', 'Enter');
    await expect(outermost(page)).toBeFocused();

    // All or Any, then + Condition: focus goes to its field.
    await press('Tab');
    await expect(outermost(page).getByRole('radio', { name: 'All of these' })).toBeFocused();
    await press('Tab');
    await expect(advancedFilter(page).getByRole('button', { name: 'Add condition' })).toBeFocused();
    await press('Enter');
    await expect(part('Condition 1 of 1', 'Field')).toBeFocused();
    await expect(page.getByRole('option')).toHaveCount(0);
    // Its field: Title is the third.
    await press('Enter');
    await expect(page.getByRole('option', { name: 'List', exact: true })).toBeVisible();
    await press('ArrowDown', 'ArrowDown', 'Enter');
    await expect(part('Condition 1 of 1', 'Field')).toHaveValue('Title');
    await expect(page.getByRole('option')).toHaveCount(0);
    await press('Tab');
    await expect(part('Condition 1 of 1', 'Comparison')).toBeFocused();
    await press('Tab');
    await page.keyboard.type('milk');
    await expectTasks(page, ['Buy milk']);

    // Escape closes only the box's own list.
    await press('Shift+Tab', 'Enter');
    await expect(page.getByRole('option', { name: 'is not', exact: true })).toBeVisible();
    await press('Escape');
    await expect(page.getByRole('option')).toHaveCount(0);
    await expect(part('Condition 1 of 1', 'Comparison')).toBeFocused();
    await expect(advancedFilter(page)).toBeVisible();

    // A group: focus goes to its first condition.
    await press('Tab', 'Tab', 'Tab');
    await expect(
      outermost(page).getByRole('button', { name: 'Add condition', exact: true }),
    ).toBeFocused();
    await press('Tab', 'Enter');
    await expect(part('Condition 1 of 1, in group 1', 'Field')).toBeFocused();
    await box(page, 'Group 1').getByRole('button', { name: 'Add condition' }).press('Enter');
    await expect(part('Condition 2 of 2, in group 1', 'Field')).toBeFocused();

    // Removed: the next item, the previous one, the group, none of which Enter does anything to.
    const remove = (name: string) => box(page, name).getByRole('button', { name: /^Remove/ });
    await remove('Condition 1 of 2, in group 1').focus();
    await twice(box(page, 'Condition 1 of 1, in group 1'));
    await expect(box(page, 'Condition 1 of 1, in group 1')).toHaveCSS('outline-style', 'solid');
    await remove('Condition 1 of 1, in group 1').focus();
    await twice(box(page, 'Group 1'));
    await advancedFilter(page)
      .getByRole('button', { name: 'Remove group 1 and what it holds' })
      .focus();
    await twice(box(page, 'Condition 1 of 1'));

    // Escape goes back to the chip.
    await press('Escape');
    await expect(advancedFilter(page)).toBeHidden();
    await expect(chip(page, 'Filter: 1 condition')).toBeFocused();
    await page.waitForTimeout(500);
    await expect(chip(page, 'Filter: 1 condition')).toBeFocused();

    // With its last condition gone, there is no chip to go back to.
    await press('Enter');
    await expect(outermost(page)).toBeFocused();
    await remove('Condition 1 of 1').focus();
    await twice(outermost(page));
    await press('Escape');
    await expect(advancedFilter(page)).toBeHidden();
    await expect(chip(page, 'Add filter')).toBeFocused();
    await page.waitForTimeout(500);
    await expect(chip(page, 'Add filter')).toBeFocused();
    await expect(page.getByRole('main').locator('[data-task-id]')).toHaveCount(2);
  });

  test(`on ${device}, the palette opens it, and its ✕ removes it`, async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, `advanced-palette-${width}`);
    await page.setViewportSize(viewport);
    await page.goto('/presets/all/list');
    await expect(chip(page, 'Add filter')).toBeVisible();
    await page.keyboard.press('Control+k');
    await searchField(page).fill('Advanced filter');
    await searchResults(page).getByRole('option', { name: 'Advanced filter…' }).click();
    await expect(searchDialog(page)).toBeHidden();
    await expect(outermost(page)).toBeFocused();
    await page.waitForTimeout(500);
    await expect(outermost(page)).toBeFocused();
    await addTitle(page, 1, 'milk');
    await closeBuilder(page);
    await expect(chip(page, 'Filter: 1 condition')).toBeFocused();

    // Blocked tasks go by its conditions now.
    await page.keyboard.press('Control+k');
    await searchField(page).fill('blocked');
    await expect(searchResults(page).getByRole('option', { name: /blocked tasks/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(searchDialog(page)).toBeHidden();

    await chip(page, 'Remove the advanced filter').press('Enter');
    await expect(chip(page, 'Add filter')).toBeFocused();
    await expect(chip(page, 'List filter')).toBeVisible();
  });

  test(`on ${device}, a filter three groups deep shows, and can be changed`, async ({
    page,
    signUpByRequest,
    insertSettingOp,
  }) => {
    const username = `advanced-deep-${width}`;
    await signUpByRequest(page, username);
    await addTask(page, 'Buy milk');
    await addTask(page, 'Buy paint');
    await page.setViewportSize(viewport);
    const text = { field: 'title', op: 'contains', text: 'milk' } as const;
    const deepest: FilterGroup = { match: 'all', items: [text] };
    const filter: FilterGroup = {
      match: 'all',
      items: [{ match: 'any', items: [{ match: 'all', items: [{ ...deepest, match: 'any' }] }] }],
    };
    await withStored(page, insertSettingOp, username, filter, 'Filter: 1 condition');
    await expectTasks(page, ['Buy milk']);
    await chip(page, 'Filter: 1 condition').click();
    const group = box(page, 'Group 1.1.1');
    await expect(group).toBeVisible();
    await group.getByRole('textbox', { name: 'Text' }).fill('paint');
    await expectTasks(page, ['Buy paint']);
    await expect(group.getByRole('button', { name: 'Add group' })).toHaveCount(0);
    await group.getByRole('button', { name: 'Add condition' }).click();
    await expect(box(page, 'Condition 2 of 2, in group 1.1.1')).toBeVisible();
    // Still offered a level up from the deepest one offered.
    await expect(box(page, 'Group 1').getByRole('button', { name: 'Add group' })).toHaveCount(1);
  });

  test(`on ${device}, a condition on a list that has gone says so`, async ({
    page,
    signUpByRequest,
    contentChanges,
  }) => {
    await signUpByRequest(page, `advanced-gone-${width}`);
    await addTask(page, 'Buy milk');
    await createList(page, 'Home');
    const home = /list-([^/]+)/.exec(page.url())?.[1] ?? '';
    await untilOnServer(contentChanges, home);
    await page.setViewportSize(viewport);
    await page.goto('/presets/all/list');
    await openBuilder(page);
    await outermost(page).getByRole('button', { name: 'Add condition' }).click();
    await chooseIn(page, 'Condition 1 of 1', 'Value', 'Home');
    await page.keyboard.press('Escape');
    await expectTasks(page, []);
    await trashOnServer(page, home, 'list');
    const condition = box(page, 'Condition 1 of 1');
    await expect(condition).toContainText("a list that's gone");
    await expect(condition).toContainText("Not used: it names no list that's still there");
    await expectTasks(page, ['Buy milk']);
    // It can be unticked.
    await chooseIn(page, 'Condition 1 of 1', 'Value', "a list that's gone");
    await expect(condition).toContainText('Choose lists');
    await expect(condition).toContainText(UNFINISHED);
  });
}

test('two quick changes both count', async ({ page, signUpByRequest }) => {
  await signUpByRequest(page, 'advanced-quick');
  await page.goto('/presets/all/list');
  await openBuilder(page);
  await addTitle(page, 1, 'milk');
  await addTitle(page, 2, 'paint');
  await expect(chip(page, 'Filter: 2 conditions')).toBeVisible();
  // In one go, before the first can have been stored, or shown.
  await advancedFilter(page).evaluate((builder) => {
    const any = [...builder.querySelectorAll<HTMLElement>('input[type="radio"]')][1];
    const remove = builder.querySelector<HTMLElement>('[aria-label="Remove condition 1 of 2"]');
    if (any === undefined || remove === null) throw new Error('not in the builder');
    any.click();
    remove.click();
  });
  await expect(conditions(page)).toHaveCount(1);
  await expect(outermost(page).getByRole('radio', { name: 'Any of these' })).toBeChecked();
  // The builder shows a change before it is stored; the chip, once it is.
  await expect(chip(page, 'Filter: 1 condition')).toBeVisible();
  await page.reload();
  await chip(page, 'Filter: 1 condition').click();
  await expect(outermost(page).getByRole('radio', { name: 'Any of these' })).toBeChecked();
  await expect(box(page, 'Condition 1 of 1').getByRole('textbox')).toHaveValue('paint');
});

test('every kind of value can be given', async ({ page, signUpByRequest }) => {
  await page.clock.setFixedTime(new Date('2026-11-18T13:00:00Z'));
  await signUpByRequest(page, 'advanced-values');
  await page.goto('/presets/all/list');
  await openBuilder(page);
  await outermost(page).getByRole('button', { name: 'Add condition' }).click();
  const condition = box(page, 'Condition 1 of 1');
  const one = chip(page, 'Filter: 1 condition');
  const none = chip(page, 'Filter: no conditions yet');

  // A day: today, a number of days from it, or a date.
  await chooseIn(page, 'Condition 1 of 1', 'Field', 'Schedule');
  await chooseIn(page, 'Condition 1 of 1', 'Comparison', 'is before');
  await expect(condition.getByRole('combobox', { name: 'Day' })).toHaveValue('today');
  await expect(one).toBeVisible();
  await chooseIn(page, 'Condition 1 of 1', 'Day', 'days from today');
  await expect(condition).toContainText(UNFINISHED);
  await expect(none).toBeVisible();
  const count = condition.getByRole('textbox', { name: 'Number of days' });
  await count.fill('two');
  await expect(condition).toContainText('type a whole number of days');
  await count.fill('3');
  await expect(one).toBeVisible();
  await chooseIn(page, 'Condition 1 of 1', 'Day', 'exact date');
  await expect(none).toBeVisible();
  await condition.getByRole('button', { name: 'Pick a date' }).press('Enter');
  const picker = page.getByRole('dialog', { name: 'Pick a date' });
  // Only a day: no time, repeat or "No date".
  await expect(picker.getByRole('button', { name: /^Time/ })).toHaveCount(0);
  await expect(picker.getByText('No deadline')).toHaveCount(0);
  await picker.getByRole('textbox').fill('nov 30 at 3pm');
  await picker.getByRole('textbox').press('Enter');
  await expect(picker).toBeHidden();
  const date = condition.getByRole('button', { name: /^Date:.*Nov 30/ });
  await expect(date).toBeFocused();
  await expect(one).toBeVisible();
  await date.click();
  await picker.getByText('24', { exact: true }).click();
  await expect(picker).toBeHidden();
  await expect(condition.getByRole('button', { name: /^Date:.*Nov 24/ })).toBeVisible();

  // A length.
  await chooseIn(page, 'Condition 1 of 1', 'Field', 'Duration');
  await expect(none).toBeVisible();
  const length = condition.getByRole('textbox', { name: 'Length' });
  await length.fill('soon');
  await expect(condition).toContainText('Type a length such as 45m, 2h or 1 day.');
  await length.fill('45m');
  await expect(one).toBeVisible();
  await closeBuilder(page);
  await one.click();
  await expect(length).toHaveValue('45 min');

  // One that needs no value.
  await chooseIn(page, 'Condition 1 of 1', 'Comparison', 'is empty');
  await expect(length).toHaveCount(0);
  await expect(one).toBeVisible();
});

test('"next week" is its first day, or its Friday for a deadline, as in the field compared', async ({
  page,
  signUpByRequest,
}) => {
  await page.clock.setFixedTime(new Date('2026-11-18T13:00:00Z'));
  await signUpByRequest(page, 'advanced-next-week');
  await page.goto('/presets/all/list');
  await openBuilder(page);
  await outermost(page).getByRole('button', { name: 'Add condition' }).click();
  const condition = box(page, 'Condition 1 of 1');
  const picker = page.getByRole('dialog', { name: 'Pick a date' });

  // Weeks start on Sunday in the browser's region.
  for (const [field, date] of [
    ['Schedule', /^Date:.*Nov 22/],
    ['Own deadline', /^Date:.*Nov 27/],
    ['Deadline or implied', /^Date:.*Nov 27/],
  ] as const) {
    await chooseIn(page, 'Condition 1 of 1', 'Field', field);
    await chooseIn(page, 'Condition 1 of 1', 'Comparison', 'is before');
    await chooseIn(page, 'Condition 1 of 1', 'Day', 'exact date');
    await condition.getByRole('button', { name: /^(Pick a date|Date:)/ }).click();
    await picker.getByRole('textbox').fill('next week');
    await picker.getByRole('textbox').press('Enter');
    await expect(picker).toBeHidden();
    await expect(condition.getByRole('button', { name: date })).toBeVisible();
  }
});

test("another device's change shows in the open builder, unless this one is in the middle of something", async ({
  page,
  browser,
  signUpByRequest,
}) => {
  test.slow();
  await signUpByRequest(page, 'advanced-devices');
  await page.goto('/presets/all/list');
  await openBuilder(page);
  await addTitle(page, 1, 'milk');
  await expect(chip(page, 'Filter: 1 condition')).toBeVisible();
  const other = await secondDevice(browser, 'advanced-devices');
  await chip(other, 'Filter: 1 condition').click();
  const text = (on: Page, condition: string) =>
    box(on, condition).getByRole('textbox', { name: 'Text' });
  await expect(text(other, 'Condition 1 of 1')).toHaveValue('milk');

  // With nothing unfinished here, it shows at once, and focus stays.
  await text(page, 'Condition 1 of 1').focus();
  await text(other, 'Condition 1 of 1').fill('paint');
  await expect(text(page, 'Condition 1 of 1')).toHaveValue('paint');
  await expect(text(page, 'Condition 1 of 1')).toBeFocused();
  await expect(advancedFilter(page).getByText('changed on another device')).toBeAttached();

  // With one unfinished, it stays as it is, and its next change wins.
  await outermost(page).getByRole('button', { name: 'Add condition' }).click();
  await expect(conditions(page)).toHaveCount(2);
  await addTitle(other, 2, 'fence');
  await expect(chip(page, 'Filter: 2 conditions')).toBeVisible();
  await expect(advancedFilter(page).getByText(UNFINISHED)).toBeVisible();
  await expect(text(page, 'Condition 1 of 2')).toHaveValue('paint');
  await expect(box(page, 'Condition 2 of 2').getByRole('textbox', { name: 'Text' })).toHaveCount(0);
  await chooseIn(page, 'Condition 2 of 2', 'Field', 'High priority');
  await expect(box(other, 'Condition 2 of 2').getByRole('combobox', { name: 'Field' })).toHaveValue(
    'High priority',
  );

  // Removed there while focus is in it here: focus goes to the nearest one left.
  await text(page, 'Condition 1 of 2').focus();
  await box(other, 'Condition 1 of 2')
    .getByRole('button', { name: /^Remove/ })
    .click();
  await expect(conditions(page)).toHaveCount(1);
  await expect(advancedFilter(page).locator(':focus')).toHaveCount(1);
  await other.context().close();
});

test("text typed but not stored yet is kept over another device's change, and wins", async ({
  page,
  browser,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'advanced-typing');
  await page.goto('/presets/all/list');
  await openBuilder(page);
  await addTitle(page, 1, 'milk');
  await expect(chip(page, 'Filter: 1 condition')).toBeVisible();
  const other = await secondDevice(browser, 'advanced-typing');
  await chip(other, 'Filter: 1 condition').click();
  await chooseIn(other, 'Condition 1 of 1', 'Comparison', 'is');

  // Typing goes on for as long as the other device's change takes to arrive.
  const text = box(page, 'Condition 1 of 1').getByRole('textbox', { name: 'Text' });
  await text.focus();
  await page.keyboard.press('End');
  let typed = 'milk';
  await addTitle(other, 2, 'fence');
  for (let i = 0; i < 25; i += 1) {
    await page.keyboard.type('x');
    typed += 'x';
    await page.waitForTimeout(100);
  }
  await expect(text).toHaveValue(typed);
  await expect(text).toBeFocused();
  await expect(box(other, 'Condition 1 of 1').getByRole('textbox', { name: 'Text' })).toHaveValue(
    typed,
  );
  await expect(text).toHaveValue(typed);
  await other.context().close();
});

test('text not stored yet goes to the preset it was typed on, not the one gone to', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'advanced-switch');
  await page.goto('/presets/all/list');
  await expect(chip(page, 'Add filter')).toBeVisible();
  await page.goto('/presets/inbox/list');
  await openBuilder(page);
  await addTitle(page, 1, 'milk');
  // Before typing has paused.
  await page.goBack();
  await expect(page).toHaveURL('/presets/all/list');
  await expect(advancedFilter(page)).toHaveCount(0);
  await expect(chip(page, 'Add filter')).toBeVisible();
  await page.goto('/presets/inbox/list');
  await expect(chip(page, 'Filter: 1 condition')).toBeVisible();
  await page.goto('/presets/all/list');
  await expect(chip(page, 'Add filter')).toBeVisible();
});

test("why a condition isn't used is said, and belongs to its box", async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'advanced-notes');
  await page.goto('/presets/all/list');
  await openBuilder(page);
  await outermost(page).getByRole('button', { name: 'Add condition' }).click();
  const one = box(page, 'Condition 1 of 1');
  await expect(one.getByRole('combobox', { name: 'Value' })).toHaveAccessibleDescription(
    UNFINISHED,
  );
  await chooseIn(page, 'Condition 1 of 1', 'Field', 'Duration');
  const length = one.getByRole('textbox', { name: 'Length' });
  await expect(length).toHaveAccessibleDescription(UNFINISHED);
  await expect(length).not.toHaveAttribute('aria-invalid', 'true');
  await length.fill('soon');
  await expect(length).toHaveAttribute('aria-invalid', 'true');
  await expect(one.getByRole('status')).not.toBeEmpty();
  await length.fill('45m');
  await expect(length).not.toHaveAttribute('aria-invalid', 'true');
  await expect(one.getByRole('status')).toHaveText('');
});

test('opened again at once after closing, it stays open where it was', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'advanced-reopen');
  await page.goto('/presets/all/list');
  await openBuilder(page);
  await addTitle(page, 1, 'milk');
  await expect(chip(page, 'Filter: 1 condition')).toBeVisible();
  await box(page, 'Condition 1 of 1').getByRole('textbox', { name: 'Text' }).fill('paint');
  await page.keyboard.press('Escape');
  await chip(page, 'Filter: 1 condition').click();
  await page.waitForTimeout(500);
  await expect(advancedFilter(page)).toBeVisible();
  await page.setViewportSize(PHONE);
  await expect(advancedFilter(page)).toHaveCount(0);
});

test('the popover stays where it is as its first condition is finished, and unfinished again', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'advanced-still');
  await page.goto('/presets/all/list');
  await openBuilder(page);
  await outermost(page).getByRole('button', { name: 'Add condition' }).click();
  await chooseIn(page, 'Condition 1 of 1', 'Field', 'Title');
  const card = page.locator('.advanced-filter');
  const place = async () => {
    const found = await card.boundingBox();
    return [Math.round(found?.x ?? -1), Math.round(found?.y ?? -1)];
  };
  // Once it has grown in.
  await expect.poll(async () => (await card.boundingBox())?.width).toBe(640);
  const before = await place();
  const text = box(page, 'Condition 1 of 1').getByRole('textbox', { name: 'Text' });
  await text.fill('milk');
  await expect(chip(page, 'Remove the advanced filter')).toBeVisible();
  expect(await place()).toEqual(before);
  await text.fill('');
  await expect(chip(page, 'Remove the advanced filter')).toHaveCount(0);
  expect(await place()).toEqual(before);
  // Under the chip, with nothing of it outside the window however much it holds.
  for (let i = 2; i < 12; i += 1) {
    await outermost(page).getByRole('button', { name: 'Add condition' }).click();
    await expect(conditions(page)).toHaveCount(i);
  }
  expect(await place()).toEqual(before);
  const full = await card.boundingBox();
  expect((full?.y ?? 0) + (full?.height ?? Infinity)).toBeLessThanOrEqual(DESKTOP.height);
  await expect(box(page, 'Condition 11 of 11')).toBeInViewport();
});

for (const [from, to] of [
  [1100, 500],
  [500, 1100],
] as const) {
  test(`from ${String(from)} to ${String(to)} px wide, the open builder closes, and focus is on what opens it`, async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, `advanced-resize-${String(from)}`);
    await page.setViewportSize({ width: from, height: 720 });
    await page.goto('/presets/all/list');
    await openBuilder(page);
    await addTitle(page, 1, 'milk');
    // Before typing has paused: it's stored all the same.
    await page.setViewportSize({ width: to, height: 720 });
    await expect(advancedFilter(page)).toHaveCount(0);
    await expect(chip(page, 'Filter: 1 condition')).toBeFocused();
    await page.waitForTimeout(500);
    await expect(chip(page, 'Filter: 1 condition')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(box(page, 'Condition 1 of 1').getByRole('textbox')).toHaveValue('milk');
  });
}

test('at 320 px with large text, nothing scrolls sideways, and Done can be reached', async ({
  page,
  signUpByRequest,
  insertSettingOp,
}) => {
  await signUpByRequest(page, 'advanced-small');
  await createList(page, 'A list with a title of sixty letters, too long for any phone');
  const list = /list-([^/]+)/.exec(page.url())?.[1] ?? '';
  await page.goto('/settings/appearance');
  await page.getByRole('combobox', { name: 'Text size', exact: true }).click();
  await page.getByRole('option', { name: '150%' }).click();
  await page.setViewportSize({ width: 320, height: 640 });
  const filter: FilterGroup = {
    match: 'all',
    items: [
      { field: 'list', op: 'any', listIds: [list] },
      { field: 'schedule', op: 'onOrBefore', day: { kind: 'relative', days: 3 } },
      {
        match: 'any',
        items: [
          { field: 'effectiveDeadline', op: 'due', within: 'week' },
          {
            match: 'all',
            items: [{ field: 'deadline', op: 'on', day: { kind: 'date', date: '2026-11-18' } }],
          },
        ],
      },
    ],
  };
  await withStored(page, insertSettingOp, 'advanced-small', filter, 'Filter: 4 conditions');
  await chip(page, 'Filter: 4 conditions').click();
  const builder = page.locator('.advanced-filter');
  await expect(box(page, 'Group 1.1')).toBeAttached();
  const sideways = () =>
    builder.evaluate((card) =>
      [card, ...card.querySelectorAll('.builder-body, .condition')]
        .filter((part) => part.scrollWidth > part.clientWidth + 1)
        .map((part) => part.className),
    );
  await expect.poll(sideways).toEqual([]);
  // Every control is in the window's width, and big enough to tap.
  const controls = await builder.evaluate((card) =>
    [...card.querySelectorAll('button, .q-field, .option')].map((part) => {
      const { left, right, width, height } = part.getBoundingClientRect();
      return left >= 0 && right <= window.innerWidth && width >= 24 && height >= 24;
    }),
  );
  expect(controls.length).toBeGreaterThan(10);
  expect(controls).not.toContain(false);
  const last = advancedFilter(page).getByRole('button', { name: 'Add group' }).last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport({ ratio: 1 });
  const done = advancedFilter(page).getByRole('button', { name: 'Done' });
  await expect(done).toBeInViewport({ ratio: 1 });
  await done.click();
  await expect(advancedFilter(page)).toBeHidden();
  await expect(chip(page, 'Filter: 4 conditions')).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});
