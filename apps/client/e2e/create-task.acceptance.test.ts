import {
  addLink,
  addTask,
  closeTask,
  createDialog,
  createList,
  expect,
  linkCandidates,
  linkDialog,
  openCreateDialog,
  openNewTask,
  openTask,
  taskDialog,
  test,
  undoNotice,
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

// Creating and linking from task detail (Link tasks spec), through the same create dialog.
test.describe('Link tasks', () => {
  test('Invalid candidates are shown disabled', async ({ page, signUp }) => {
    await signUp(page, 'link-disabled');
    // Given "A" before "B"
    await addTask(page, 'A');
    await openNewTask(page, 'B');
    await addLink(page, 'A');
    await closeTask(page);

    // When the user searches for a prerequisite to add to "A"
    await openTask(page, 'A');
    await taskDialog(page).getByRole('button', { name: 'Add prerequisite' }).click();
    const dialog = linkDialog(page);
    await expect(dialog).toHaveAccessibleName('Add prerequisite to “A”');
    await dialog.getByRole('textbox', { name: 'Task name' }).fill('B');

    // Then "B" is shown but can't be chosen, with the reason that it would create a cycle
    const candidate = linkCandidates(dialog).getByRole('button', { name: /^B, / });
    await expect(candidate).toHaveAccessibleName("B, can't be linked: Would make a loop");
    await expect(candidate).toBeDisabled();
    await expect(candidate).toContainText('Would make a loop');
  });

  test('Create and link in one step', async ({ page, signUp }) => {
    await signUp(page, 'link-create');
    // Given a task "Paint fence"
    await openNewTask(page, 'Paint fence');

    // When the user adds a prerequisite by typing a title that matches no existing task, "Buy paint"
    await taskDialog(page).getByRole('button', { name: 'Add prerequisite' }).click();
    const dialog = linkDialog(page);
    const name = dialog.getByRole('textbox', { name: 'Task name' });
    await name.fill('Buy paint');
    await expect(linkCandidates(dialog)).toHaveCount(0);
    await name.press('Enter');
    await expect(name).toHaveValue('');
    await expect(undoNotice(page)).toContainText('Added “Buy paint” as a prerequisite');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    // Then a new task "Buy paint" is created and linked as a prerequisite of "Paint fence"
    const prerequisites = taskDialog(page).getByRole('region', { name: 'Prerequisites' });
    await expect(prerequisites.getByRole('link', { name: 'Buy paint' })).toBeVisible();
    // One action: Undo removes the task and its link together.
    await undoNotice(page).getByRole('button', { name: 'Undo' }).click();
    await expect(prerequisites.getByRole('link')).toHaveCount(0);
    await closeTask(page);
    await expect(page.getByRole('main').getByRole('link')).toHaveText(['Paint fence']);
  });
});
