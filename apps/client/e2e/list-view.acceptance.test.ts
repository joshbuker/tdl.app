import type { Page } from '@playwright/test';
import {
  activity,
  addLink,
  addTask,
  chooseInRow,
  closeTask,
  createList,
  createTag,
  expect,
  holdRow,
  openNewTask,
  openTask,
  openTrash,
  rowTags,
  setTaskFields,
  showChanges,
  showCompleted,
  tagTask,
  taskDialog,
  taskRow,
  test,
  trashRow,
  undoNotice,
  untilOnServer,
} from './fixtures.ts';

// Thursday 24 December 2026, noon in the account's zone (the browser's, set at sign-up).
const THURSDAY = new Date('2026-12-24T12:00:00Z');

test.use({ timezoneId: 'Europe/London' });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(THURSDAY);
});

const checkbox = (page: Page, title: string) =>
  taskRow(page, title).getByRole('checkbox', { name: `Complete ${title}` });

test.describe('List view', () => {
  test('Complete from the list', async ({ page, signUp }) => {
    await signUp(page, 'list-complete');
    // Given "Buy milk" is shown in the list
    await addTask(page, 'Buy milk');

    // When the user checks it
    await checkbox(page, 'Buy milk').click();

    // Then "Buy milk" is completed
    await expect(undoNotice(page)).toContainText('Completed “Buy milk”');
    await showCompleted(page);
    await expect(checkbox(page, 'Buy milk')).toBeChecked();
  });

  test("Delete from a row's menu", async ({ page, signUp }) => {
    await signUp(page, 'list-delete');
    // Given "Buy milk" is shown in the list
    await addTask(page, 'Buy milk');

    // When the user opens its menu and chooses Delete
    await chooseInRow(page, 'Buy milk', 'Delete');

    // Then "Buy milk" is in the Trash, and a notice offers Undo
    await expect(undoNotice(page)).toContainText('Moved “Buy milk” to the Trash');
    await expect(taskRow(page, 'Buy milk')).toHaveCount(0);
    await openTrash(page);
    await expect(trashRow(page, 'Buy milk')).toHaveCount(1);
  });

  test("Skip from a row's menu", async ({ page, signUp, contentChanges }) => {
    await signUp(page, 'list-skip');
    // Given "Water plants" repeats every day and is scheduled for today
    const plants = await openNewTask(page, 'Water plants');
    await closeTask(page);
    await untilOnServer(contentChanges, plants);
    await setTaskFields(page, plants, {
      schedule: '2026-12-24',
      recurrence: { kind: 'fixed', unit: 'day', every: 1, anchor: '2026-12-24' },
    });
    await expect(taskRow(page, 'Water plants')).toContainText('Today');

    // When the user opens its menu and chooses Skip
    await chooseInRow(page, 'Water plants', 'Skip this occurrence');

    // Then "Water plants" is scheduled for tomorrow, and isn't counted as completed
    await expect(taskRow(page, 'Water plants')).toContainText('Tomorrow');
    await expect(checkbox(page, 'Water plants')).not.toBeChecked();
    await openTask(page, 'Water plants');
    await showChanges(page);
    await expect(activity(page)).toContainText('Skipped');
    await expect(activity(page)).not.toContainText('Completed');
  });

  test('A long press opens the menu on phones', async ({ browser, signUp }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();
    await signUp(page, 'list-hold');
    // Given "Buy milk" is shown in the list on a phone
    await addTask(page, 'Buy milk');

    // When the user presses and holds it
    await holdRow(page, 'Buy milk');

    // Then its menu opens, and the task doesn't
    const menu = page.getByRole('dialog', { name: 'Buy milk', exact: true });
    await expect(menu.getByRole('menuitem')).toHaveText(['Open', 'Delete']);
    await expect(taskDialog(page)).toHaveCount(0);
    await context.close();
  });

  test('Empty state', async ({ page, signUp }) => {
    await signUp(page, 'list-empty');
    // Given no tasks match the current filter
    await addTask(page, 'Buy milk');
    await page.goto('/presets/today/list');

    // Then an empty message is shown
    await expect(page.getByRole('main')).toContainText('Nothing is planned or due today.');
    await expect(page.getByRole('main').locator('[data-task-id]')).toHaveCount(0);
  });

  test('Row details', async ({ page, signUp, contentChanges }) => {
    await signUp(page, 'list-details');
    // A list's name shows where the tasks span lists.
    await addTask(page, 'Buy milk');
    const weekend = await createTag(page, 'Weekend');
    // Given "Paint fence" has notes, is in "House", is tagged @Weekend, is scheduled for Saturday
    // with a deadline on Sunday, and blocks 2 tasks in total
    await createList(page, 'House');
    const fence = await openNewTask(page, 'Paint fence');
    await closeTask(page);
    await openNewTask(page, 'Hang gate');
    await addLink(page, 'Paint fence');
    await closeTask(page);
    await openNewTask(page, 'Sell house');
    await addLink(page, 'Hang gate');
    await closeTask(page);
    await untilOnServer(contentChanges, fence);
    await untilOnServer(contentChanges, weekend);
    await setTaskFields(page, fence, {
      notes: 'Two coats',
      schedule: '2026-12-26',
      deadline: '2026-12-27',
    });
    await tagTask(page, fence, weekend);
    await page.goto('/presets/all/list');

    // Then its row shows that it has notes, "House", @Weekend, Saturday, Sunday and 2
    const row = taskRow(page, 'Paint fence');
    await expect(row.getByRole('img', { name: 'Has notes' })).toBeVisible();
    await expect(row.getByText('House', { exact: true })).toBeVisible();
    await expect(rowTags(page, 'Paint fence')).toHaveText('Weekend');
    await expect(row).toContainText('Saturday');
    await expect(row).toContainText('Deadline Sunday');
    await expect(
      row.getByRole('img', { name: 'Blocks 2 tasks' }).getByText('2', { exact: true }),
    ).toBeVisible();

    // And a task with neither notes nor tasks waiting on it shows neither
    await expect(taskRow(page, 'Buy milk').getByRole('img')).toHaveCount(0);
  });
});
