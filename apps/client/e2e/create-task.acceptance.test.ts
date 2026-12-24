import {
  addTask,
  createDialog,
  createList,
  expect,
  openCreateDialog,
  taskDialog,
  test,
} from './fixtures.ts';

test.describe('Create a task', () => {
  test('Create a task in the selected list', async ({ page, signUp }) => {
    await signUp(page, 'create-in-list');
    // Given the user is viewing the list "Groceries"
    await createList(page, 'Groceries');

    // When the user creates a task titled "Buy milk"
    await openCreateDialog(page);
    const dialog = createDialog(page);
    const name = dialog.getByRole('textbox', { name: 'Task name' });
    await name.fill('Buy milk');
    await expect(dialog.getByRole('button', { name: 'List: Groceries' })).toBeVisible();
    await name.press('Enter');
    await expect(name).toHaveValue('');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    // Then "Buy milk" is in "Groceries"
    await expect(page.getByRole('link', { name: 'Buy milk', exact: true })).toBeVisible();
    await page.goto('/presets/inbox/list');
    await expect(page.getByText('Your Inbox is empty.', { exact: false })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Buy milk', exact: true })).toHaveCount(0);
  });

  test('Open a possible duplicate instead', async ({ page, signUp }) => {
    await signUp(page, 'create-duplicate');
    // Given a task "Buy milk" exists
    await addTask(page, 'Buy milk');

    // When the user starts creating a task and types "milk"
    await openCreateDialog(page);
    const dialog = createDialog(page);
    await dialog.getByRole('textbox', { name: 'Task name' }).fill('milk');

    // Then "Buy milk" is suggested
    const matches = dialog.getByRole('list', { name: 'Existing tasks' });
    const suggestion = matches.getByRole('button', { name: 'Buy milk' });
    await expect(suggestion).toBeVisible();

    // And choosing it opens "Buy milk" without creating a new task
    await suggestion.click();
    await expect(dialog).toBeHidden();
    await expect(taskDialog(page).getByRole('textbox', { name: 'Title' })).toHaveValue('Buy milk');
    await taskDialog(page).getByRole('button', { name: 'Close' }).click();
    await expect(taskDialog(page)).toBeHidden();
    await expect(page.getByRole('main').getByRole('link')).toHaveText(['Buy milk']);
  });

  test('Rapid entry', async ({ page, signUp }) => {
    await signUp(page, 'create-rapid');
    // Given the setting to keep the create dialog open is on (the default)
    await openCreateDialog(page);
    const dialog = createDialog(page);
    const name = dialog.getByRole('textbox', { name: 'Task name' });

    // When the user creates "Buy milk", and four more after it
    const titles = ['Buy milk', 'Buy eggs', 'Buy bread', 'Buy butter', 'Buy jam'];
    for (const title of titles) {
      await name.fill(title);
      await name.press('Enter');

      // Then the dialog stays open with an empty title, ready for the next task
      await expect(name).toHaveValue('');
      await expect(name).toBeFocused();
    }
    await expect(dialog).toBeVisible();

    // And every one of them was created
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    for (const title of titles) {
      await expect(page.getByRole('link', { name: title, exact: true })).toBeVisible();
    }
  });

  test('Close after creating', async ({ page, signUp }) => {
    await signUp(page, 'create-close');
    // Given the setting to keep the create dialog open is off
    await page.goto('/settings/tasks');
    const keepOpen = page.getByRole('switch', { name: 'Keep the create dialog open' });
    await expect(keepOpen).toHaveAttribute('aria-checked', 'true');
    await keepOpen.click();
    await expect(keepOpen).toHaveAttribute('aria-checked', 'false');
    await page.goto('/presets/inbox/list');

    // When the user creates "Buy milk"
    await openCreateDialog(page);
    const name = createDialog(page).getByRole('textbox', { name: 'Task name' });
    await name.fill('Buy milk');
    await name.press('Enter');

    // Then the dialog closes
    await expect(createDialog(page)).toBeHidden();
    await expect(page.getByRole('link', { name: 'Buy milk', exact: true })).toBeVisible();
  });
});
