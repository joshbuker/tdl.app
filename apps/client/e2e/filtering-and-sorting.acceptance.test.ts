import type { Page } from '@playwright/test';
import {
  addOnServer,
  addTask,
  advancedFilter,
  chooseIn,
  closeTask,
  createDialog,
  createList,
  createTag,
  expect,
  expectTitle,
  expectTree,
  openCreateDialog,
  openNewTask,
  openTaskId,
  quickFilters,
  rowTags,
  setTaskFields,
  showCompleted,
  taskDialog,
  openTask,
  test,
  undoNotice,
  untilOnServer,
  openTagPicker,
  tagOption,
  tagPicker,
  logIn,
} from './fixtures.ts';

/** Turns on one choice of a quick filter whose chip is always there, and closes its menu. */
async function filterBy(page: Page, filter: 'List' | 'Deadline', choice: string): Promise<void> {
  await quickFilters(page)
    .getByRole('button', { name: `${filter} filter` })
    .click();
  const menu = page.getByRole('dialog', { name: `${filter} filter` });
  await menu
    .getByRole(filter === 'List' ? 'checkbox' : 'button', { name: choice, exact: true })
    .click();
  if (filter === 'List') {
    await expect(menu.getByRole('checkbox', { name: choice, exact: true })).toBeChecked();
    await page.keyboard.press('Escape');
  }
  await expect(menu).toBeHidden();
}

test.use({ timezoneId: 'Europe/Paris' });

test.describe('Filtering and sorting', () => {
  test('Today shows tasks completed today', async ({ page, signUp, contentChanges }) => {
    // 14:00 Wednesday in Paris
    await page.clock.setFixedTime(new Date('2026-11-18T13:00:00Z'));
    await signUp(page, 'today-completed');
    // Given "Call plumber" was completed today and "Buy milk" was completed yesterday
    const completed = new Map([
      ['Call plumber', '2026-11-18T09:00:00Z'],
      ['Buy milk', '2026-11-17T09:00:00Z'],
    ]);
    for (const [title, completedAt] of completed) {
      await openNewTask(page, title);
      const id = openTaskId(page);
      await untilOnServer(contentChanges, id);
      await setTaskFields(page, id, { completedAt });
      await closeTask(page);
    }

    // When the user selects Today and shows completed tasks
    await page.goto('/presets/today/list');
    await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
    await page.getByRole('banner').getByRole('button', { name: 'More' }).click();
    await page.getByRole('menuitemcheckbox', { name: 'Show completed tasks' }).click();
    await page.keyboard.press('Escape');

    // Then "Call plumber" is shown, crossed out
    const plumber = page.getByRole('link', { name: 'Call plumber', exact: true });
    await expect(plumber).toBeVisible();
    await expect(plumber).toHaveClass(/text-strike/);
    // And "Buy milk" is not shown
    await expect(page.getByRole('link', { name: 'Buy milk', exact: true })).toHaveCount(0);
  });

  test("Today doesn't offer hiding tasks scheduled later", async ({ page, signUp }) => {
    await signUp(page, 'today-no-later');
    await addTask(page, 'Buy milk');

    // When the user selects Today
    await page.goto('/presets/today/list');
    await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();

    // Then the toggle for tasks scheduled later is not offered
    await page.getByRole('banner').getByRole('button', { name: 'More' }).click();
    await expect(
      page.getByRole('menuitemcheckbox', { name: 'Show completed tasks' }),
    ).toBeVisible();
    await expect(page.getByRole('menuitemcheckbox', { name: /scheduled later/i })).toHaveCount(0);
    await page.keyboard.press('Escape');

    // (while another page still offers it)
    await page.goto('/presets/inbox/list');
    await page.getByRole('banner').getByRole('button', { name: 'More' }).click();
    await expect(page.getByRole('menuitemcheckbox', { name: /scheduled later/i })).toBeVisible();
  });

  test('Reset a changed preset', async ({ page, signUp }) => {
    await signUp(page, 'reset-changed');
    await addTask(page, 'Buy milk');
    await addTask(page, 'File taxes');
    await page.getByRole('checkbox', { name: 'Complete File taxes' }).click();
    await createList(page, 'Home');
    await addTask(page, 'Paint fence');

    // Given the user has filtered All Tasks by the list "Home" and shows completed tasks there
    await page.goto('/presets/all/list');
    const tasks = page.getByRole('main').locator('[data-task-id]').getByRole('link');
    await expect(tasks).toHaveText(['Buy milk', 'Paint fence']);
    await showCompleted(page);
    await expect(tasks).toHaveCount(3);
    await filterBy(page, 'List', 'Home');
    await expect(tasks).toHaveText(['Paint fence']);
    const row = quickFilters(page);
    await expect(row.getByText('Changed')).toBeVisible();

    // When they choose Reset
    await row.getByRole('button', { name: 'Reset' }).click();

    // Then All Tasks shows the tasks of every list again, and hides completed tasks
    await expect(tasks).toHaveText(['Buy milk', 'Paint fence']);
    // And it no longer says it is changed
    await expect(row.getByText('Changed')).toHaveCount(0);
    await expect(row.getByRole('button', { name: 'Reset' })).toHaveCount(0);
  });

  test('Presets work on every page', async ({ page, signUp }) => {
    // 14:00 Wednesday in Paris
    await page.clock.install({ time: new Date('2026-11-18T13:00:00Z') });
    await signUp(page, 'presets-every-page');
    // Given "Call plumber" is scheduled for today and "Write report" for next week
    await addOnServer(page, [
      { title: 'Call plumber', fields: { schedule: '2026-11-18' } },
      { title: 'Write report', fields: { schedule: '2026-11-25' } },
    ]);

    // When the user selects Today on the Tree page
    await page.goto('/presets/today/tree');

    // Then the tree shows "Call plumber" and not "Write report"
    await expectTree(page, ['Call plumber']);
    await page.goto('/presets/all/tree');
    await expectTree(page, ['Call plumber', 'Write report']);
  });

  test('Each preset remembers its sorts', async ({ page, signUp }) => {
    await signUp(page, 'sorts-remembered');
    await addTask(page, 'Mow lawn');
    await addTask(page, 'Buy milk');
    const tasks = page.getByRole('main').locator('[data-task-id]').getByRole('link');
    const preset = (name: string) =>
      page.getByRole('navigation', { name: 'Navigation' }).getByRole('link', { name });

    // Given the user has sorted All Tasks by title
    await preset('All tasks').click();
    await expect(tasks).toHaveText(['Mow lawn', 'Buy milk']);
    const sort = page.getByRole('banner').getByRole('button', { name: /^Sort/ });
    await sort.click();
    const menu = page.getByRole('dialog', { name: 'Sort', exact: true });
    await menu.getByRole('button', { name: 'Title', exact: true }).click();
    await expect(tasks).toHaveText(['Buy milk', 'Mow lawn']);
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();

    // When they select Inbox, then All Tasks again
    await preset('Inbox').click();
    await expect(page.getByRole('heading', { name: 'Inbox', level: 1 })).toBeVisible();
    // Then [...] Inbox is not
    await expect(tasks).toHaveText(['Mow lawn', 'Buy milk']);
    await expect(sort).toHaveAccessibleName('Sort');
    await preset('All tasks').click();
    await expect(page.getByRole('heading', { name: 'All tasks', level: 1 })).toBeVisible();

    // Then All Tasks is sorted by title
    await expect(tasks).toHaveText(['Buy milk', 'Mow lawn']);
    await expect(sort).toHaveAccessibleName('Sort: Title');
  });

  test('A new task takes the list and tags filtered for', async ({ page, signUp }) => {
    await signUp(page, 'new-takes');
    await createList(page, 'Home');
    // Given the user is viewing the tag @Phone, filtered to the list "Home"
    await createTag(page, 'Phone');
    await filterBy(page, 'List', 'Home');

    // When they create "Call plumber"
    await addTask(page, 'Call plumber');

    // Then it is in "Home", tagged @Phone, and shown on the page
    const task = page.getByRole('main').getByRole('link', { name: 'Call plumber', exact: true });
    await expect(task).toBeVisible();
    await openTask(page, 'Call plumber');
    await expect(taskDialog(page).getByRole('button', { name: 'List: Home' })).toBeVisible();
    await closeTask(page);
    await page.goto('/presets/all/list');
    await expect(rowTags(page, 'Call plumber')).toContainText('Phone');
  });

  test('A new task hidden by a filter says so', async ({ page, signUp }) => {
    await signUp(page, 'new-hidden');
    // Given the user has filtered All Tasks for overdue tasks
    await page.goto('/presets/all/list');
    await filterBy(page, 'Deadline', 'Overdue');

    // When they create "Buy milk"
    await openCreateDialog(page);
    const name = createDialog(page).getByRole('textbox', { name: 'Task name' });
    await name.fill('Buy milk');
    await name.press('Enter');

    // Then its notice says that a filter hides it
    await expect(undoNotice(page)).toContainText('A filter hides it here');
  });

  test('Quick filters become conditions', async ({ page, signUp, contentChanges }) => {
    // 14:00 Wednesday in Paris
    await page.clock.setFixedTime(new Date('2026-11-18T13:00:00Z'));
    await signUp(page, 'advanced-from-quick');
    await addTask(page, 'Buy milk');
    await createList(page, 'Home');
    const lawn = await openNewTask(page, 'Mow lawn');
    await closeTask(page);
    await untilOnServer(contentChanges, lawn);
    await setTaskFields(page, lawn, { deadline: '2026-11-18' });
    await addTask(page, 'Paint fence');
    // Given the user has filtered All Tasks by the list "Home" and the deadline Today
    await page.goto('/presets/all/list');
    await filterBy(page, 'List', 'Home');
    await filterBy(page, 'Deadline', 'Today');
    const tasks = page.getByRole('main').locator('[data-task-id]').getByRole('link');
    await expect(tasks).toHaveText(['Mow lawn']);

    // When they open the advanced filter
    await quickFilters(page).getByRole('button', { name: 'Add filter' }).click();
    await page
      .getByRole('dialog', { name: 'Add filter' })
      .getByRole('button', { name: 'Advanced filter…' })
      .click();

    // Then it starts with those two as its conditions
    const builder = advancedFilter(page);
    const field = (name: string, box: string) =>
      builder.getByRole('group', { name, exact: true }).getByRole('combobox', { name: box });
    await expect(builder.getByRole('group', { name: /^Condition/ })).toHaveCount(2);
    await expect(field('Condition 1 of 2', 'Field')).toHaveValue('List');
    await expect(field('Condition 1 of 2', 'Comparison')).toHaveValue('is any of');
    await expect(builder.getByRole('group', { name: 'Condition 1 of 2' })).toContainText('Home');
    await expect(field('Condition 2 of 2', 'Field')).toHaveValue('Deadline or implied');
    await expect(field('Condition 2 of 2', 'Comparison')).toHaveValue('is today or overdue');
    // And the same tasks are shown
    await expect(tasks).toHaveText(['Mow lawn']);
  });

  test('Removing the advanced filter', async ({ page, signUp }) => {
    await signUp(page, 'advanced-removed');
    await createList(page, 'Home');
    // Given the user has turned the quick filters "Home" and Next up into an advanced filter
    await page.goto('/presets/all/list');
    await filterBy(page, 'List', 'Home');
    const row = quickFilters(page);
    await row.getByRole('button', { name: 'Next up', exact: true }).click();
    await row.getByRole('button', { name: 'Add filter' }).click();
    await page
      .getByRole('dialog', { name: 'Add filter' })
      .getByRole('button', { name: 'Advanced filter…' })
      .click();
    await advancedFilter(page).getByRole('radio', { name: 'Any of these' }).check();
    await page.keyboard.press('Escape');
    await expect(advancedFilter(page)).toBeHidden();
    await expect(row.getByRole('button', { name: 'Filter: 2 conditions' })).toBeVisible();
    await expect(row.getByRole('button', { name: 'Next up' })).toHaveCount(0);

    // When they remove it
    await row.getByRole('button', { name: 'Remove the advanced filter' }).click();

    // Then the quick filters are back, all of them off
    await expect(row.getByRole('button', { name: 'List filter' })).toBeVisible();
    await expect(row.getByRole('button', { name: 'Deadline filter' })).toBeVisible();
    await expect(row.getByRole('button', { name: 'Next up', exact: true })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await expect(row.getByRole('button', { name: /^Remove/ })).toHaveCount(0);
  });

  test('A new task takes what every match must have', async ({ page, signUp }) => {
    await signUp(page, 'advanced-new-task');
    await createList(page, 'Home');
    await createTag(page, 'Phone');
    // Given the user has built an advanced filter: the list is "Home", and any of: due today, or
    // tagged @Phone
    await page.goto('/presets/all/list');
    await quickFilters(page).getByRole('button', { name: 'Add filter' }).click();
    await page
      .getByRole('dialog', { name: 'Add filter' })
      .getByRole('button', { name: 'Advanced filter…' })
      .click();
    const builder = advancedFilter(page);
    await builder.getByRole('button', { name: 'Add condition' }).click();
    await chooseIn(page, 'Condition 1 of 1', 'Value', 'Home');
    await page.keyboard.press('Escape');
    await builder.getByRole('button', { name: 'Add group' }).click();
    await chooseIn(page, 'Condition 1 of 1, in group 1', 'Field', 'Deadline or implied');
    await chooseIn(page, 'Condition 1 of 1, in group 1', 'Comparison', 'is today or overdue');
    await builder
      .getByRole('group', { name: 'Group 1', exact: true })
      .getByRole('button', { name: 'Add condition' })
      .click();
    await chooseIn(page, 'Condition 2 of 2, in group 1', 'Field', 'Tags');
    await chooseIn(page, 'Condition 2 of 2, in group 1', 'Value', 'Phone');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(builder).toBeHidden();
    await expect(
      quickFilters(page).getByRole('button', { name: 'Filter: 3 conditions' }),
    ).toBeVisible();

    // When they create "Buy paint"
    await openCreateDialog(page);
    const name = createDialog(page).getByRole('textbox', { name: 'Task name' });
    await name.fill('Buy paint');
    await name.press('Enter');
    await expectTitle(name, '');
    await page.keyboard.press('Escape');
    await expect(createDialog(page)).toBeHidden();

    // Then it is in "Home", with no tags
    await quickFilters(page).getByRole('button', { name: 'Remove the advanced filter' }).click();
    await openTask(page, 'Buy paint');
    await expect(taskDialog(page).getByRole('button', { name: 'List: Home' })).toBeVisible();
    await closeTask(page);
    await expect(rowTags(page, 'Buy paint')).toHaveCount(0);
  });

  test('Rename and reorder saved presets', async ({ page, signUp, insertSaved }) => {
    // Given the user saved "Errands by deadline", then "Quick calls"
    await signUp(page, 'saved-reorder');
    await insertSaved('saved-reorder', 'Errands by deadline');
    await insertSaved('saved-reorder', 'Quick calls');
    await page.goto('/presets/all/list');
    const sidebar = page.getByRole('navigation', { name: 'Navigation' });
    const saved = sidebar.locator('[data-saved-id] .q-item__section--main');
    await expect(saved).toHaveText(['Errands by deadline', 'Quick calls']);

    // When they rename "Quick calls" to "Calls" and move it up
    await sidebar.getByRole('button', { name: 'More for Quick calls' }).click();
    await page.getByRole('menuitem', { name: 'Rename' }).click();
    await page.getByRole('textbox', { name: 'Rename Quick calls' }).fill('Calls');
    await page.keyboard.press('Enter');
    await expect(saved).toHaveText(['Errands by deadline', 'Calls']);
    await sidebar.getByRole('button', { name: 'More for Calls' }).click();
    await page.getByRole('menuitem', { name: 'Move up' }).click();

    // Then their presets are "Calls", then "Errands by deadline"
    await expect(saved).toHaveText(['Calls', 'Errands by deadline']);
  });

  test('Delete a saved preset', async ({ page, signUp, insertSaved }) => {
    // Given the user saved a preset "Errands by deadline"
    await signUp(page, 'saved-delete');
    await insertSaved('saved-delete', 'Errands by deadline');
    await page.goto('/presets/all/list');
    const sidebar = page.getByRole('navigation', { name: 'Navigation' });
    await expect(sidebar.getByRole('link', { name: 'Errands by deadline' })).toBeVisible();

    // When they delete it
    await sidebar.getByRole('button', { name: 'More for Errands by deadline' }).click();
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();

    // Then it no longer appears among their presets
    await expect(sidebar.getByRole('link', { name: 'Errands by deadline' })).toHaveCount(0);
  });

  /** On All tasks, a preset "Errands by deadline": tagged @Errands, by deadline. */
  async function errands(
    page: Page,
    contentChanges: (id: string) => Promise<unknown[]>,
  ): Promise<void> {
    await createTag(page, 'Errands');
    await createList(page, 'Home');
    for (const [title, day] of [
      ['Buy paint', '2090-05-02'],
      ['Post letter', '2090-05-01'],
    ] as const) {
      const id = await openNewTask(page, title);
      await toggleTagsOfOpen(page, 'Errands');
      await closeTask(page);
      await untilOnServer(contentChanges, id);
      await setTaskFields(page, id, { deadline: day });
      if (title === 'Buy paint') await page.goto('/presets/inbox/list');
    }
    await addTask(page, 'Sweep floor');
    await page.goto('/presets/all/list');
    await quickFilters(page).getByRole('button', { name: 'Add filter' }).click();
    await page
      .getByRole('dialog', { name: 'Add filter' })
      .getByRole('button', { name: 'Tags' })
      .click();
    await page
      .getByRole('dialog', { name: 'Tags filter' })
      .getByRole('checkbox', { name: 'Errands' })
      .click();
    await page.keyboard.press('Escape');
    await page.getByRole('banner').getByRole('button', { name: /^Sort/ }).click();
    const sorts = page.getByRole('dialog', { name: 'Sort', exact: true });
    await sorts.getByRole('button', { name: 'Own deadline', exact: true }).click();
    await page.keyboard.press('Escape');
    await expectShown(page, ['Post letter', 'Buy paint']);
  }

  async function toggleTagsOfOpen(page: Page, tag: string): Promise<void> {
    await openTagPicker(page);
    await tagOption(page, tag).click();
    await page.keyboard.press('Escape');
    await expect(tagPicker(page)).toBeHidden();
  }

  async function expectShown(page: Page, titles: string[]): Promise<void> {
    await expect(page.getByRole('main').locator('[data-task-id]').getByRole('link')).toHaveText(
      titles,
    );
  }

  async function saveAs(page: Page, name: string): Promise<void> {
    await quickFilters(page).getByRole('button', { name: 'Save' }).click();
    const dialog = page.getByRole('dialog', { name: 'Save as new filter' });
    await dialog.getByRole('textbox', { name: 'Name' }).fill(name);
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  }

  async function filterHome(page: Page): Promise<void> {
    await quickFilters(page).getByRole('button', { name: 'List filter' }).click();
    await page
      .getByRole('dialog', { name: 'List filter' })
      .getByRole('checkbox', { name: 'Home' })
      .click();
    await page.keyboard.press('Escape');
    await expectShown(page, ['Buy paint']);
  }

  test('Save a preset', async ({ page, signUp, contentChanges }) => {
    test.slow();
    await signUp(page, 'saved-save');
    // Given the user has filtered for the tag @Errands and sorted by deadline
    await errands(page, contentChanges);
    // When the user saves this as "Errands by deadline"
    await saveAs(page, 'Errands by deadline');
    // Then "Errands by deadline" appears among their presets and shows the same tasks in the same order
    await expect(
      page
        .getByRole('navigation', { name: 'Navigation' })
        .getByRole('link', { name: 'Errands by deadline' }),
    ).toBeVisible();
    await expectShown(page, ['Post letter', 'Buy paint']);
  });

  test('Reset a saved preset to what was saved', async ({ page, signUp, contentChanges }) => {
    test.slow();
    await signUp(page, 'saved-reset');
    // Given the user's preset "Errands by deadline" filters for the tag @Errands
    await errands(page, contentChanges);
    await saveAs(page, 'Errands by deadline');
    // When they filter it for the list "Home" too, and reset it
    await filterHome(page);
    await quickFilters(page).getByRole('button', { name: 'Reset' }).click();
    // Then it shows every task tagged @Errands again
    await expectShown(page, ['Post letter', 'Buy paint']);
  });

  test('Save changes to a saved preset', async ({ page, browser, signUp, contentChanges }) => {
    test.slow();
    await signUp(page, 'saved-changes');
    await errands(page, contentChanges);
    await saveAs(page, 'Errands by deadline');
    // Given the user has filtered their preset "Errands by deadline" for the list "Home" too
    await filterHome(page);
    await expect(quickFilters(page).getByText('Changed')).toBeVisible();
    // When they save it
    await quickFilters(page).getByRole('button', { name: 'Save' }).click();
    // Then it no longer says "Changed", and shows the same tasks on their other devices
    await expect(quickFilters(page).getByText('Changed')).toHaveCount(0);
    await expectShown(page, ['Buy paint']);
    const context = await browser.newContext();
    const other = await context.newPage();
    await logIn(other, 'saved-changes');
    await other.goto(new URL(page.url()).pathname);
    await expectShown(other, ['Buy paint']);
    // It is what was saved there too, not only a change that synced.
    await expect(quickFilters(other).getByRole('button', { name: /^List/ })).toBeVisible();
    await expect(quickFilters(other).getByText('Changed')).toHaveCount(0);
    await context.close();
  });

  test('Build a preset with the advanced filter', async ({ page, signUp, contentChanges }) => {
    test.slow();
    await signUp(page, 'saved-build');
    await createTag(page, 'Phone');
    await createList(page, 'Home');
    for (const [title, duration, tagged] of [
      ['Call plumber', 'PT10M', true],
      ['Call the bank', 'PT1H', true],
      ['Paint fence', 'PT10M', false],
    ] as const) {
      const id = await openNewTask(page, title);
      if (tagged) await toggleTagsOfOpen(page, 'Phone');
      await closeTask(page);
      await untilOnServer(contentChanges, id);
      await setTaskFields(page, id, { duration });
    }
    // When the user makes a new preset "Quick calls" with the advanced filter: tagged @Phone, and
    // fits in 15 minutes
    const sidebar = page.getByRole('navigation', { name: 'Navigation' });
    await sidebar.getByRole('button', { name: 'New filter' }).click();
    const dialog = page.getByRole('dialog', { name: 'New filter' });
    await dialog.getByRole('textbox', { name: 'Name' }).fill('Quick calls');
    const pick = async (condition: string, box: string, choice: string): Promise<void> => {
      await dialog
        .getByRole('group', { name: condition, exact: true })
        .getByRole('combobox', { name: box })
        .click();
      await page.getByRole('option', { name: choice, exact: true }).click();
    };
    await dialog.getByRole('button', { name: 'Add condition' }).click();
    await pick('Condition 1 of 1', 'Field', 'Tags');
    await pick('Condition 1 of 1', 'Value', 'Phone');
    await page.keyboard.press('Escape');
    await dialog.getByRole('button', { name: 'Add condition' }).click();
    await pick('Condition 2 of 2', 'Field', 'Duration');
    await dialog.getByRole('textbox', { name: 'Length' }).fill('15m');
    await dialog.getByRole('button', { name: 'Create' }).click();
    // Then "Quick calls" appears among their presets, and shows only the tasks that match
    await expect(sidebar.getByRole('link', { name: 'Quick calls' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Quick calls', level: 1 })).toBeVisible();
    await expectShown(page, ['Call plumber']);
  });
});
