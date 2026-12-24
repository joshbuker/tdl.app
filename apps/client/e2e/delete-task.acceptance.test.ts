import {
  addTask,
  deleteOpenTask,
  expect,
  openNewTask,
  searchField,
  searchResults,
  taskDialog,
  test,
  undoNotice,
  useFastNotices,
  waitForApplied,
} from './fixtures.ts';

test.describe('Delete a task', () => {
  test('Delete a task', async ({ page, signUp, trashed }) => {
    await signUp(page, 'delete-task');
    await useFastNotices(page);
    // Given a task "Buy milk"
    const taskId = await openNewTask(page, 'Buy milk');

    // When the user deletes it
    await deleteOpenTask(page);

    // Then no confirmation is asked: the task detail dialog closes, and the Undo notice shows
    await expect(taskDialog(page)).toBeHidden();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(undoNotice(page)).toContainText('Moved “Buy milk” to the Trash');
    // And "Buy milk" is no longer shown in any view
    const row = page.getByRole('main').getByRole('link', { name: 'Buy milk', exact: true });
    await expect(row).toHaveCount(0);
    await page.goto('/presets/all/list');
    await expect(page.getByRole('heading', { name: 'All tasks', level: 1 })).toBeVisible();
    await expect(row).toHaveCount(0);
    // And it is in the Trash
    await expect.poll(() => trashed('task', taskId), { timeout: 10_000 }).toBe(true);
  });

  test('Undo a delete', async ({ page, signUp, trashed }) => {
    // The default notification duration (4.5 s), so Undo is still offered when it's clicked.
    await signUp(page, 'delete-task-undo');
    const taskId = await openNewTask(page, 'Buy milk');

    // When the user deletes "Buy milk" and chooses Undo
    await deleteOpenTask(page);
    await expect(undoNotice(page)).toContainText('Moved “Buy milk” to the Trash');
    await undoNotice(page).getByRole('button', { name: 'Undo' }).click();

    // Then "Buy milk" is back where it was, and not in the Trash
    await expect(
      page.getByRole('main').getByRole('link', { name: 'Buy milk', exact: true }),
    ).toBeVisible();
    await expect(undoNotice(page)).toHaveCount(0);
    await page.reload();
    await expect(
      page.getByRole('main').getByRole('link', { name: 'Buy milk', exact: true }),
    ).toBeVisible();
    expect(await trashed('task', taskId)).toBe(false);
  });

  test("Trashed tasks don't appear in search", async ({ page, signUp }) => {
    await signUp(page, 'delete-task-search');
    await useFastNotices(page);
    // Given "Buy milk" is in the Trash ("Milk the cow" stays, to show search works)
    await addTask(page, 'Milk the cow');
    await openNewTask(page, 'Buy milk');
    await deleteOpenTask(page);
    await waitForApplied(page);

    // When the user searches for "milk"
    await page.keyboard.press('/');
    await searchField(page).fill('milk');

    // Then "Buy milk" is not found
    await expect(searchResults(page).getByRole('option', { name: /^Milk the cow/ })).toBeVisible();
    await expect(searchResults(page).getByRole('option', { name: /^Buy milk/ })).toHaveCount(0);
  });
});
