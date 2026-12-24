import {
  addTask,
  createList,
  expect,
  homeUrl,
  test,
  undoNotice,
  useFastNotices,
} from './fixtures.ts';

test('Delete a list from its menu: it and its tasks go to the Trash, and the app goes to Today', async ({
  page,
  signUp,
  trashed,
}) => {
  await signUp(page, 'delete-list');
  await useFastNotices(page);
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
  // And once the change is applied, the server holds the list as trashed
  await expect.poll(() => trashed('list', listId), { timeout: 10_000 }).toBe(true);
});
