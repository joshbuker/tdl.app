import {
  addTask,
  createList,
  expect,
  openTrash,
  test,
  trashRow,
  useFastNotices,
  waitForApplied,
} from './fixtures.ts';

test.describe('Lists', () => {
  test('Reorder lists', async ({ page, signUp }) => {
    // Given lists "Groceries" then "Home"
    await signUp(page, 'lists-reorder');
    await createList(page, 'Groceries');
    await createList(page, 'Home');
    const sidebar = page.getByRole('navigation', { name: 'Navigation' });
    const lists = sidebar.locator('[data-list-id]').getByRole('link');
    await expect(lists).toHaveText(['Groceries', 'Home']);

    // When the user moves "Home" above "Groceries" (Move up: the way that doesn't need dragging)
    await sidebar.getByRole('button', { name: 'More for Home' }).click();
    await page.getByRole('menuitem', { name: 'Move up' }).click();

    // Then "Home" is shown first, and stays first once the change is applied
    await expect(lists).toHaveText(['Home', 'Groceries']);
    await waitForApplied(page);
    await page.reload();
    await expect(lists).toHaveText(['Home', 'Groceries']);
  });

  test('Restoring a task restores its list', async ({ page, signUp, trashed }) => {
    await signUp(page, 'lists-restore-task');
    await useFastNotices(page);
    // Given "Groceries" and its task "Buy milk" are in the Trash
    await createList(page, 'Groceries');
    const listId = new URL(page.url()).pathname.split('/')[2]?.replace(/^list-/, '') ?? '';
    await addTask(page, 'Buy milk');
    const sidebar = page.getByRole('navigation', { name: 'Navigation' });
    await sidebar.getByRole('button', { name: 'More for Groceries' }).click();
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
    await waitForApplied(page);
    await expect.poll(() => trashed('list', listId), { timeout: 10_000 }).toBe(true);

    // When the user restores "Buy milk" (under "Groceries" in the Trash)
    await openTrash(page);
    await expect(trashRow(page, 'Groceries')).toContainText('list · 1 task');
    await trashRow(page, 'Groceries').getByRole('button', { name: 'Tasks of Groceries' }).click();
    await expect(trashRow(page, 'Buy milk')).toContainText(
      'Restoring this restores “Groceries” too',
    );
    await trashRow(page, 'Buy milk').getByRole('button', { name: 'Restore Buy milk' }).click();

    // Then "Groceries" is restored with "Buy milk" in it
    await expect(
      page.getByRole('alert').filter({ hasText: 'Restored “Buy milk” and its list “Groceries”' }),
    ).toBeVisible();
    await expect(
      page.getByText('Nothing in the Trash. Deleted items stay here for 30 days.'),
    ).toBeVisible();
    await sidebar.getByRole('link', { name: 'Groceries' }).click();
    await expect(
      page.getByRole('main').getByRole('link', { name: 'Buy milk', exact: true }),
    ).toBeVisible();
    await expect.poll(() => trashed('list', listId), { timeout: 10_000 }).toBe(false);
  });
});
