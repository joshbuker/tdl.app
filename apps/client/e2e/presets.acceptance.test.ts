import { addTask, createList, expect, test } from './fixtures.ts';

test.describe('Filtering and sorting', () => {
  test('Tasks show their list across lists', async ({ page, signUp }) => {
    // Given "Buy milk" is in "Groceries" and "Paint fence" is in "House"
    await signUp(page, 'across-lists');
    await createList(page, 'Groceries');
    await addTask(page, 'Buy milk');
    await createList(page, 'House');
    await addTask(page, 'Paint fence');

    // When the user selects All Tasks
    await page
      .getByRole('navigation', { name: 'Navigation' })
      .getByRole('link', { name: 'All tasks' })
      .click();
    await expect(page.getByRole('heading', { name: 'All tasks', level: 1 })).toBeVisible();

    // Then each task shows its list's icon and name
    const rows = page.getByRole('main').getByRole('listitem');
    await expect(rows).toHaveCount(2);
    for (const [title, list] of [
      ['Buy milk', 'Groceries'],
      ['Paint fence', 'House'],
    ] as const) {
      // The list's chip: one icon for every list until lists get their own (plan 1b).
      const chip = rows.filter({ hasText: title }).locator('.q-chip');
      await expect(chip).toContainText(list);
      await expect(chip.locator('.q-icon')).toHaveText('list');
    }
  });
});
