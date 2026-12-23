import { createList, expect, test, waitForApplied } from './fixtures.ts';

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
});
