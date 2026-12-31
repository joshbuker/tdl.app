import {
  acceptInvitation,
  addTask,
  createDialog,
  createList,
  expect,
  invite,
  openCreateDialog,
  openInbox,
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

  test('Pick between lists with the same title', async ({ page, browser, signUp }) => {
    // Given "bob" has a list "Groceries", and "alice" shared her "Groceries" with him
    const bob = await (await browser.newContext()).newPage();
    await signUp(bob, 'lists-pick-bob');
    await signUp(page, 'lists-pick-alice', { givenName: 'Alice', familyName: 'Tester' });
    await createList(page, 'Groceries');
    await invite(page, 'lists-pick-bob', 'Editor');
    await acceptInvitation(bob, 'lists-pick-alice');
    await openInbox(bob);
    await createList(bob, 'Groceries');

    // When he types "#Groceries" in a new task's title
    await openCreateDialog(bob);
    await bob.keyboard.type('Buy milk #Groceries');

    // Then he is offered both lists to choose from, his own first, with "alice" shown next to hers
    const offered = createDialog(bob).getByRole('option');
    await expect(offered).toHaveCount(2);
    await expect(offered.first()).toHaveAccessibleName('Groceries');
    await expect(offered.last()).toHaveAccessibleName('Groceries Alice Tester');
    for (const list of await offered.all()) {
      await expect(list).toHaveAttribute('aria-selected', 'false');
    }
  });
});
