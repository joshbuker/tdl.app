import {
  activity,
  addTask,
  closeTask,
  createList,
  deleteOpenTask,
  expect,
  expectTitle,
  homeUrl,
  logIn,
  openNewTask,
  openTask,
  openTrash,
  showChanges,
  taskDialog,
  test,
  trashOnServer,
  trashRow,
  undoNotice,
  untilOnServer,
  waitForApplied,
} from './fixtures.ts';

test('Delete a list from its menu: it and its tasks go to the Trash, and the app goes to Today', async ({
  page,
  signUpByRequest,
  trashed,
}) => {
  await signUpByRequest(page, 'delete-list');
  // Given a list "Groceries" with the tasks "Buy milk" and "Buy eggs", open on its page
  await createList(page, 'Groceries');
  const listId = new URL(page.url()).pathname.split('/')[2]?.replace(/^list-/, '') ?? '';
  await addTask(page, 'Buy milk');
  await addTask(page, 'Buy eggs');

  // When the user deletes "Groceries" from its ⋮ menu
  const sidebar = page.getByRole('navigation', { name: 'Navigation' });
  await sidebar.getByRole('button', { name: 'More for Groceries' }).click();
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();

  // Then, without asking, the app goes to Today, and the list leaves the sidebar
  await expect(page).toHaveURL(homeUrl);
  await expect(undoNotice(page)).toContainText('Moved “Groceries” and its 2 tasks to the Trash');
  await expect(sidebar.getByRole('link', { name: 'Groceries' })).toHaveCount(0);
  await waitForApplied(page);
  // And once the change is applied, the server holds the list as trashed
  await expect.poll(() => trashed('list', listId), { timeout: 10_000 }).toBe(true);
});

test('A task trashed on another device while open switches to read-only, and a title being typed saves to the trashed copy', async ({
  page,
  browser,
  signUpByRequest,
  contentChanges,
  trashed,
}) => {
  await signUpByRequest(page, 'delete-task-elsewhere');
  // This device has "Buy milk" open, and starts renaming it.
  const taskId = await openNewTask(page, 'Buy milk');
  await waitForApplied(page);
  const dialog = taskDialog(page);
  const title = dialog.getByRole('textbox', { name: 'Title' });
  await title.fill('Buy oat milk');

  // Another device deletes it.
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await logIn(otherPage, 'delete-task-elsewhere');
  await openTask(otherPage, 'Buy milk');
  await deleteOpenTask(otherPage);
  await waitForApplied(otherPage);
  // Closing the context before the deletion is sent would lose it.
  await expect.poll(() => trashed('task', taskId)).toBe(true);
  await other.close();

  // Task detail switches to the Trash notice as the change syncs in; the typing is still there.
  const notice = dialog.getByRole('status').filter({ hasText: 'In the Trash' });
  await expect(notice).toContainText('In the Trash · 30 days left', { timeout: 10_000 });
  await expectTitle(title, 'Buy oat milk');
  await expect(title).not.toBeEditable();

  // Leaving the field saves the rename to the trashed copy (edits to a trashed task apply).
  await page.keyboard.press('Tab');
  await waitForApplied(page);
  await expectTitle(title, 'Buy oat milk');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect
    .poll(() => contentChanges(taskId), { timeout: 10_000 })
    .toContainEqual(expect.objectContaining({ field: 'title', value: 'Buy oat milk' }));

  // It's still in the Trash, by its new name.
  await closeTask(page);
  await openTrash(page);
  await expect(trashRow(page, 'Buy oat milk')).toHaveCount(1);
});

test('On a phone, tapping a trashed task opens it read-only, and it can be deleted permanently from there', async ({
  page,
  signUpByRequest,
  exists,
}) => {
  await signUpByRequest(page, 'delete-task-phone-open');
  const taskId = await openNewTask(page, 'Buy milk');
  await deleteOpenTask(page);
  await waitForApplied(page);
  await page.setViewportSize({ width: 390, height: 844 });

  await openTrash(page);
  await trashRow(page, 'Buy milk').getByRole('link', { name: 'Buy milk', exact: true }).click();

  const dialog = taskDialog(page);
  await expect(dialog.getByRole('status').filter({ hasText: 'In the Trash' })).toContainText(
    'In the Trash · 30 days left',
  );
  // Its history says it was moved to the Trash.
  await showChanges(page);
  await expect(activity(page)).toContainText('Moved it to the Trash');

  await dialog.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Delete permanently' }).click();
  const confirm = page.getByRole('dialog').filter({ hasText: 'Permanently delete 1 item?' });
  await confirm.getByRole('button', { name: 'Delete permanently' }).click();

  await expect(dialog).toBeHidden();
  await expect(trashRow(page, 'Buy milk')).toHaveCount(0);
  await expect.poll(() => exists('task', taskId), { timeout: 10_000 }).toBe(false);
});

test('A subtask being added when the task is trashed on another device is refused, saying why', async ({
  page,
  signUpByRequest,
  contentChanges,
}) => {
  await signUpByRequest(page, 'delete-task-subtask-elsewhere');
  // This device has "Pack" open, and is typing a new subtask.
  const taskId = await openNewTask(page, 'Pack');
  await waitForApplied(page);
  const region = taskDialog(page).getByRole('region', { name: 'Subtasks' });
  await region.getByRole('button', { name: 'Add subtask' }).click();
  const line = region.getByRole('textbox', { name: 'New subtask' });
  await line.fill('Charger');

  // Another device deletes the task, which the server must have by now.
  await untilOnServer(contentChanges, taskId);
  await trashOnServer(page, taskId);

  // The line turns read-only, keeping the typing; Enter says why it isn't added.
  await expect(
    taskDialog(page).getByRole('status').filter({ hasText: 'In the Trash' }),
  ).toBeVisible({ timeout: 10_000 });
  await expect(line).not.toBeEditable();
  await line.press('Enter');
  const why = 'It’s in the Trash, so this change wasn’t saved.';
  await expect(region.getByText(why)).toBeVisible();
  await expect(line).toHaveValue('Charger');

  // Leaving it closes the line, and the section still says so.
  await page.keyboard.press('Tab');
  await expect(line).toHaveCount(0);
  await expect(region.getByRole('alert')).toHaveText(why);
  await expect(region.getByRole('checkbox', { name: 'Charger' })).toHaveCount(0);
});
