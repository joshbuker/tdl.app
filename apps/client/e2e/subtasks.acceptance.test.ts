import type { Locator, Page } from '@playwright/test';
import {
  closeTask,
  createDialog,
  createList,
  createTag,
  expect,
  expectTitle,
  openNewTask,
  openTagPicker,
  rowTags,
  setTaskFields,
  tagOption,
  taskDialog,
  test,
  undoNotice,
  untilOnServer,
  useFastNotices,
  waitForApplied,
} from './fixtures.ts';

/** Task detail's checklist. */
function checklist(page: Page): Locator {
  return taskDialog(page).getByRole('region', { name: 'Subtasks' });
}

/** The checklist's subtasks: rows with a checkbox, so not the line for adding one. */
function subtaskRows(page: Page): Locator {
  return checklist(page)
    .getByRole('listitem')
    .filter({ has: page.getByRole('checkbox') });
}

/** The row of the subtask called `title` (its checkbox is named by its title). */
function subtaskRow(page: Page, title: string): Locator {
  return subtaskRows(page).filter({
    has: page.getByRole('checkbox', { name: title, exact: true }),
  });
}

/** The checklist's titles, in order. */
async function expectSubtasks(page: Page, titles: string[]): Promise<void> {
  await expect(subtaskRows(page)).toHaveCount(titles.length);
  for (const [index, title] of titles.entries()) {
    await expect(
      subtaskRows(page).nth(index).getByRole('textbox', { name: 'Subtask title' }),
    ).toHaveValue(title);
  }
}

/** Adds subtasks through "+ Add subtask", one line after another, then closes the empty line. */
async function addSubtasks(page: Page, titles: string[]): Promise<void> {
  await checklist(page).getByRole('button', { name: 'Add subtask' }).click();
  const line = checklist(page).getByRole('textbox', { name: 'New subtask' });
  for (const title of titles) {
    await expect(line).toBeFocused();
    await line.fill(title);
    await line.press('Enter');
    await expect(subtaskRow(page, title)).toBeVisible();
  }
  await line.press('Escape');
  await expect(line).toBeHidden();
}

/** Chooses `item` in the ⋮ menu of the subtask called `title`. */
async function fromMenu(page: Page, title: string, item: string): Promise<void> {
  await subtaskRow(page, title)
    .getByRole('button', { name: `More for ${title}` })
    .click();
  await page.getByRole('menuitem', { name: item, exact: true }).click();
}

test.describe('Subtasks', () => {
  test('Check off a subtask', async ({ page, signUp }) => {
    await signUp(page, 'subtasks-check');
    // Given "Pack for trip" has subtasks "Toothbrush" and "Charger"
    await openNewTask(page, 'Pack for trip');
    await addSubtasks(page, ['Toothbrush', 'Charger']);

    // When the user checks "Toothbrush"
    await checklist(page).getByRole('checkbox', { name: 'Toothbrush' }).click();

    // Then "Toothbrush" is checked and "Pack for trip" is still incomplete
    await expect(checklist(page).getByRole('checkbox', { name: 'Toothbrush' })).toBeChecked();
    await expect(checklist(page).getByRole('checkbox', { name: 'Charger' })).not.toBeChecked();
    await expect(undoNotice(page)).toContainText('Checked “Toothbrush”');
    await expect(taskDialog(page).getByRole('checkbox', { name: 'Completed' })).not.toBeChecked();
    await expect(taskDialog(page).getByText('Subtasks · 1 of 2 done')).toBeVisible();
  });

  test('Add subtasks in a row', async ({ page, signUp }) => {
    await signUp(page, 'subtasks-add');
    // Given "Pack for trip" has no subtasks
    await openNewTask(page, 'Pack for trip');
    await expectSubtasks(page, []);

    // When the user chooses "+ Add subtask", types "Toothbrush" and presses Enter, then types
    // "Charger" and presses Enter
    await checklist(page).getByRole('button', { name: 'Add subtask' }).click();
    const line = checklist(page).getByRole('textbox', { name: 'New subtask' });
    await line.fill('Toothbrush');
    await line.press('Enter');
    await expect(line).toHaveValue('');
    await line.fill('Charger');
    await line.press('Enter');

    // Then "Pack for trip" has subtasks "Toothbrush" then "Charger"
    await expectSubtasks(page, ['Toothbrush', 'Charger']);
    // And an empty line waits for the next subtask
    await expect(line).toHaveValue('');
    await expect(line).toBeFocused();
  });

  test('Completing a task leaves its subtasks alone', async ({ page, signUp }) => {
    await signUp(page, 'subtasks-complete');
    await useFastNotices(page);
    // Given "Pack for trip" has subtasks "Toothbrush", checked, and "Charger", unchecked
    await openNewTask(page, 'Pack for trip');
    await addSubtasks(page, ['Toothbrush', 'Charger']);
    await checklist(page).getByRole('checkbox', { name: 'Toothbrush' }).click();

    // When the user completes "Pack for trip"
    await taskDialog(page).getByRole('checkbox', { name: 'Completed' }).click();
    await expect(undoNotice(page)).toContainText('Completed “Pack for trip”');
    await waitForApplied(page);

    // Then "Toothbrush" is still checked and "Charger" still unchecked
    await expect(taskDialog(page).getByRole('checkbox', { name: 'Completed' })).toBeChecked();
    await expect(checklist(page).getByRole('checkbox', { name: 'Toothbrush' })).toBeChecked();
    await expect(checklist(page).getByRole('checkbox', { name: 'Charger' })).not.toBeChecked();
  });

  test('Rows show subtask progress', async ({ page, signUp }) => {
    await signUp(page, 'subtasks-progress');
    // Given "Pack for trip" has three subtasks, one checked
    await openNewTask(page, 'Pack for trip');
    await addSubtasks(page, ['Toothbrush', 'Charger', 'Socks']);
    await checklist(page).getByRole('checkbox', { name: 'Socks' }).click();
    await closeTask(page);
    // And "Buy milk" has none
    await openNewTask(page, 'Buy milk');
    await closeTask(page);

    // Then the row for "Pack for trip" shows "1/3"
    const row = (title: string): Locator =>
      page.getByRole('main').getByRole('listitem').filter({ hasText: title });
    await expect(row('Pack for trip').getByText('1/3', { exact: true })).toBeVisible();
    await expect(
      row('Pack for trip').getByRole('img', { name: '1 of 3 subtasks done' }),
    ).toBeVisible();
    // And the row for "Buy milk" shows no count
    await expect(row('Buy milk').getByRole('img', { name: /subtasks done/ })).toHaveCount(0);
  });

  test('Reorder subtasks', async ({ page, signUp }) => {
    await signUp(page, 'subtasks-drag');
    // Given "Pack for trip" has subtasks "Toothbrush" then "Charger"
    await openNewTask(page, 'Pack for trip');
    await addSubtasks(page, ['Toothbrush', 'Charger']);

    // When the user moves "Charger" above "Toothbrush" (dragging its handle)
    await subtaskRow(page, 'Charger')
      .locator('[data-drag-handle]')
      .dragTo(subtaskRow(page, 'Toothbrush'));

    // Then the subtasks show "Charger" first
    await expectSubtasks(page, ['Charger', 'Toothbrush']);
    await expect(undoNotice(page)).toContainText('Moved “Charger”');
  });

  test('Rename a subtask', async ({ page, signUp }) => {
    await signUp(page, 'subtasks-rename');
    // Given "Pack for trip" has a subtask "Charger"
    await openNewTask(page, 'Pack for trip');
    await addSubtasks(page, ['Charger']);

    // When the user changes its title to "Phone charger" and presses Enter
    const title = subtaskRow(page, 'Charger').getByRole('textbox', { name: 'Subtask title' });
    await title.fill('Phone charger');
    await title.press('Enter');

    // Then the subtask is called "Phone charger"
    await expect(subtaskRow(page, 'Phone charger')).toBeVisible();
    await expectSubtasks(page, ['Phone charger']);
    await expect(undoNotice(page)).toContainText('Renamed the subtask to “Phone charger”');
  });

  test('Delete a subtask', async ({ page, signUp }) => {
    await signUp(page, 'subtasks-delete');
    // Given "Pack for trip" has subtasks "Toothbrush" and "Charger"
    await openNewTask(page, 'Pack for trip');
    await addSubtasks(page, ['Toothbrush', 'Charger']);

    // When the user deletes "Charger"
    await fromMenu(page, 'Charger', 'Delete');

    // Then "Pack for trip" has only "Toothbrush"
    await expectSubtasks(page, ['Toothbrush']);
    // And a notice offers Undo
    await expect(undoNotice(page)).toContainText('Deleted the subtask “Charger”');
    await undoNotice(page).getByRole('button', { name: 'Undo' }).click();
    await expectSubtasks(page, ['Toothbrush', 'Charger']);
  });

  test('Reorder without dragging', async ({ page, signUp }) => {
    await signUp(page, 'subtasks-move');
    // Given "Pack for trip" has subtasks "Toothbrush" then "Charger"
    await openNewTask(page, 'Pack for trip');
    await addSubtasks(page, ['Toothbrush', 'Charger']);

    // When the user chooses Move up on "Charger"
    await fromMenu(page, 'Charger', 'Move up');

    // Then the subtasks show "Charger" first
    await expectSubtasks(page, ['Charger', 'Toothbrush']);
    await expect(undoNotice(page)).toContainText('Moved “Charger”');
  });

  test('Convert a subtask to a task', async ({ page, signUp }) => {
    await signUp(page, 'subtasks-convert');
    // Given "Pack for trip" has a subtask "Buy adapter"
    await openNewTask(page, 'Pack for trip');
    await addSubtasks(page, ['Buy adapter']);

    // When the user converts "Buy adapter" into a task
    await fromMenu(page, 'Buy adapter', 'Convert to task');
    const dialog = createDialog(page);
    await expectTitle(dialog.getByRole('textbox', { name: 'Task name' }), 'Buy adapter');
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(dialog).toBeHidden();

    // Then "Buy adapter" is a task and a prerequisite of "Pack for trip"
    const prerequisites = taskDialog(page).getByRole('region', { name: 'Prerequisites' });
    await expect(prerequisites.getByRole('link', { name: 'Buy adapter' })).toBeVisible();
    // And it is no longer a subtask
    await expectSubtasks(page, []);
    await expect(undoNotice(page)).toContainText('Converted the subtask to the task “Buy adapter”');

    // All one action: Undo brings the subtask back and removes the task and its link.
    await undoNotice(page).getByRole('button', { name: 'Undo' }).click();
    await expectSubtasks(page, ['Buy adapter']);
    await expect(prerequisites.getByRole('link')).toHaveCount(0);
  });

  test('Converted subtask is prefilled', async ({ page, signUp, contentChanges }) => {
    await signUp(page, 'subtasks-prefill');
    // Given "Pack for trip" is in "Travel", tagged @Errands, with a deadline, and has a subtask
    // "Buy adapter"
    await createTag(page, 'Errands');
    await createList(page, 'Travel');
    const id = await openNewTask(page, 'Pack for trip');
    // The task must be on the server before fields are set there.
    await untilOnServer(contentChanges, id);
    await setTaskFields(page, id, { deadline: '2026-12-30' });
    await expect(
      taskDialog(page)
        .getByRole('button', { name: /^Deadline: (?!not set)/ })
        .first(),
    ).toBeVisible();
    await openTagPicker(page);
    await tagOption(page, 'Errands').click();
    await page.keyboard.press('Escape');
    await expect(taskDialog(page).getByRole('button', { name: 'Tags: Errands' })).toBeVisible();
    await addSubtasks(page, ['Buy adapter']);

    // When the user converts "Buy adapter" into a task
    await fromMenu(page, 'Buy adapter', 'Convert to task');

    // Then the new task's form shows the title, the list "Travel", the tag @Errands and the deadline,
    const dialog = createDialog(page);
    await expectTitle(dialog.getByRole('textbox', { name: 'Task name' }), 'Buy adapter');
    await expect(dialog.getByRole('button', { name: 'List: Travel' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: /^Deadline: (?!not set)/ })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Remove the tag “Errands”' })).toBeVisible();
    // and can be edited before saving
    await dialog.getByRole('textbox', { name: 'Task name' }).fill('Buy a travel adapter');
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(
      taskDialog(page)
        .getByRole('region', { name: 'Prerequisites' })
        .getByRole('link', { name: 'Buy a travel adapter' }),
    ).toBeVisible();
    await closeTask(page);
    await expect(rowTags(page, 'Buy a travel adapter')).toHaveText('Errands');
  });
});
