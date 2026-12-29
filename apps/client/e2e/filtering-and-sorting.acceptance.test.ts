import type { Page } from '@playwright/test';
import {
  addTask,
  closeTask,
  createDialog,
  createList,
  createTag,
  expect,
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
});
