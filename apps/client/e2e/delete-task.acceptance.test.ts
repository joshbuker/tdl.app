import {
  addLink,
  addTask,
  openTaskId,
  closeTask,
  deleteOpenTask,
  expect,
  expectTitle,
  openNewTask,
  openTask,
  openTrash,
  searchField,
  searchResults,
  taskDialog,
  test,
  trashRow,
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

  test('Restore a task', async ({ page, signUp, trashed }) => {
    await signUp(page, 'delete-task-restore');
    await useFastNotices(page);
    // Given "A" before "B", and "A" is in the Trash
    await addTask(page, 'A');
    const b = await openNewTask(page, 'B');
    await addLink(page, 'A');
    await waitForApplied(page);
    await closeTask(page);
    await openTask(page, 'A');
    const a = new URL(page.url()).searchParams.get('task') ?? '';
    await deleteOpenTask(page);
    await waitForApplied(page);
    await expect.poll(() => trashed('task', a), { timeout: 10_000 }).toBe(true);

    // When the user restores "A" from the Trash
    await openTrash(page);
    await trashRow(page, 'A').getByRole('button', { name: 'Restore A' }).click();

    // Then a plain notice says so, without Undo, and "A" leaves the Trash
    const restored = page.getByRole('alert').filter({ hasText: 'Restored “A”' });
    await expect(restored).toBeVisible();
    await expect(restored.getByRole('button', { name: 'Undo' })).toHaveCount(0);
    await expect(trashRow(page, 'A')).toHaveCount(0);
    await expect(
      page.getByText('Nothing in the Trash. Deleted items stay here for 30 days.'),
    ).toBeVisible();
    await expect.poll(() => trashed('task', a), { timeout: 10_000 }).toBe(false);
    // And "A" is a prerequisite of "B" again
    await page.goto(`/tasks/${b}`);
    await expect(
      taskDialog(page)
        .getByRole('region', { name: 'Prerequisites' })
        .getByRole('link', { name: 'A', exact: true }),
    ).toBeVisible();
  });

  test('Empty the Trash', async ({ page, signUp, exists }) => {
    await signUp(page, 'delete-task-empty');
    await useFastNotices(page);
    // Given "A" before "B" before "C", and "B" is in the Trash
    await addTask(page, 'A');
    const b = await openNewTask(page, 'B');
    await addLink(page, 'A');
    await waitForApplied(page);
    await closeTask(page);
    await openNewTask(page, 'C');
    await addLink(page, 'B');
    await waitForApplied(page);
    await closeTask(page);
    await openTask(page, 'B');
    await deleteOpenTask(page);
    await waitForApplied(page);

    // When the user empties the Trash and confirms
    await openTrash(page);
    await page.getByRole('button', { name: 'Empty Trash' }).click();
    const confirm = page.getByRole('dialog');
    await expect(confirm).toContainText(
      'Empty the Trash? This permanently deletes the item you deleted. Items others deleted stay.',
    );
    await confirm.getByRole('button', { name: 'Empty Trash' }).click();

    // Then "B" no longer exists
    await expect(
      page.getByText('Nothing in the Trash. Deleted items stay here for 30 days.'),
    ).toBeVisible();
    await expect.poll(() => exists('task', b), { timeout: 10_000 }).toBe(false);
    // And "A" and "C" still exist and are not linked to each other
    await page.goto('/presets/inbox/list');
    await expect(page.getByRole('main').getByRole('link', { name: 'B', exact: true })).toHaveCount(
      0,
    );
    await openTask(page, 'C');
    await expect(
      taskDialog(page).getByRole('region', { name: 'Prerequisites' }).getByRole('link'),
    ).toHaveCount(0);
    await closeTask(page);
    await openTask(page, 'A');
    await expect(
      taskDialog(page).getByRole('region', { name: 'Postrequisites' }).getByRole('link'),
    ).toHaveCount(0);
  });

  test('Open a trashed task', async ({ page, signUp, trashed }) => {
    await signUp(page, 'delete-task-open');
    await useFastNotices(page);
    // Given "Buy milk" is in the Trash (with a prerequisite, to show its links are kept)
    await addTask(page, 'Get money');
    const taskId = await openNewTask(page, 'Buy milk');
    await addLink(page, 'Get money');
    await waitForApplied(page);
    await deleteOpenTask(page);
    await waitForApplied(page);

    // When the user opens it from the Trash
    await openTrash(page);
    await trashRow(page, 'Buy milk').getByRole('button', { name: 'More for Buy milk' }).click();
    await page.getByRole('menuitem', { name: 'Open' }).click();

    // Then its details are shown, and can't be edited
    const dialog = taskDialog(page);
    expect(openTaskId(page)).toBe(taskId);
    const notice = dialog.getByRole('status').filter({ hasText: 'In the Trash' });
    await expect(notice).toContainText('In the Trash · 30 days left');
    await expect(notice).toContainText('Deleted by you');
    const title = dialog.getByRole('textbox', { name: 'Title' });
    await expectTitle(title, 'Buy milk');
    await expect(title).not.toBeEditable();
    await expect(
      dialog
        .getByRole('region', { name: 'Prerequisites' })
        .getByRole('link', { name: 'Get money', exact: true }),
    ).toBeVisible();
    await expect(dialog.getByRole('checkbox', { name: 'Completed' })).toHaveCount(0);
    for (const name of [
      'Edit notes',
      'Add subtask',
      'Add prerequisite',
      'Add postrequisite',
      'Add comment',
      'Share',
    ]) {
      await expect(dialog.getByRole('button', { name, exact: true })).toHaveCount(0);
    }

    // And they can restore it from there
    await notice.getByRole('button', { name: 'Restore', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Restored “Buy milk”' })).toBeVisible();
    await expect(notice).toHaveCount(0);
    await expect(title).toBeEditable();
    await expect.poll(() => trashed('task', taskId), { timeout: 10_000 }).toBe(false);
  });

  test('Permanently delete one task', async ({ page, signUp, exists }) => {
    await signUp(page, 'delete-task-forever');
    await useFastNotices(page);
    // Given "Buy milk" is in the Trash
    const taskId = await openNewTask(page, 'Buy milk');
    await deleteOpenTask(page);
    await waitForApplied(page);

    // When the user permanently deletes it from the Trash
    await openTrash(page);
    await trashRow(page, 'Buy milk').getByRole('button', { name: 'More for Buy milk' }).click();
    await page.getByRole('menuitem', { name: 'Delete permanently' }).click();

    // Then they are asked to confirm
    const confirm = page.getByRole('dialog');
    await expect(confirm).toContainText("Permanently delete 1 item? This can't be undone.");
    expect(await exists('task', taskId)).toBe(true);
    // And after confirming, "Buy milk" no longer exists
    await confirm.getByRole('button', { name: 'Delete permanently' }).click();
    await expect(trashRow(page, 'Buy milk')).toHaveCount(0);
    await expect.poll(() => exists('task', taskId), { timeout: 10_000 }).toBe(false);
  });
});
