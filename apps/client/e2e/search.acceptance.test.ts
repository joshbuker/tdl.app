import {
  addTask,
  closeTask,
  createDialog,
  createList,
  expect,
  notesText,
  openTask,
  searchDialog,
  searchField,
  searchResults,
  taskDialog,
  test,
} from './fixtures.ts';

test.describe('Keyboard shortcuts', () => {
  test('Open search', async ({ page, signUp }) => {
    await signUp(page, 'keys-open-search');
    // Given no text field is focused
    await page.locator('body').click({ position: { x: 5, y: 300 } });

    // When the user presses "/"
    await page.keyboard.press('/');

    // Then search opens
    await expect(searchDialog(page)).toBeVisible();
    await expect(searchField(page)).toBeFocused();
    await expect(searchField(page)).toHaveValue('');
  });

  test('Typing is not a shortcut', async ({ page, signUp }) => {
    await signUp(page, 'keys-typing');
    await addTask(page, 'Paint fence');
    await openTask(page, 'Paint fence');
    // Given the user is typing in a task's notes
    const notes = taskDialog(page).getByRole('textbox', { name: 'Notes' });
    await notes.click();
    await notes.pressSequentially('Buy ');

    // When they type "q"
    await page.keyboard.type('q');

    // Then "q" is typed and no dialog opens
    await expect(notes).toHaveValue('Buy q');
    await page.keyboard.type('/');
    await expect(notes).toHaveValue('Buy q/');
    await expect(createDialog(page)).toBeHidden();
    await expect(searchDialog(page)).toBeHidden();
  });

  test('Open the command palette while typing', async ({ page, signUp }) => {
    await signUp(page, 'keys-palette-typing');
    await addTask(page, 'Paint fence');
    await openTask(page, 'Paint fence');
    // Given the user is typing in a task's notes
    const notes = taskDialog(page).getByRole('textbox', { name: 'Notes' });
    await notes.click();
    await notes.pressSequentially('Two coats');

    // When they press Ctrl+K
    await page.keyboard.press('Control+k');

    // Then the command palette opens
    await expect(searchDialog(page)).toBeVisible();
    await expect(searchField(page)).toBeFocused();
    // What was typed is kept.
    await page.keyboard.press('Escape');
    await expect(searchDialog(page)).toBeHidden();
    await expect(notesText(page)).toHaveText('Two coats');
  });

  test('Run a command from the palette', async ({ page, signUp }) => {
    await signUp(page, 'keys-run-command');
    // Given the user is viewing the list "Home"
    await createList(page, 'Home');

    // When they open the command palette, type "add task" and choose "Add task"
    await page.keyboard.press('Control+k');
    await searchField(page).fill('add task');
    await searchResults(page).getByRole('option', { name: 'Add task q', exact: true }).click();

    // Then the create-task dialog opens with the list set to "Home"
    await expect(searchDialog(page)).toBeHidden();
    const dialog = createDialog(page);
    await expect(dialog.getByRole('textbox', { name: 'Task name' })).toBeFocused();
    await dialog.getByRole('textbox', { name: 'Task name' }).fill('Fix sink');
    await expect(dialog.getByRole('button', { name: 'List: Home' })).toBeVisible();
  });

  test('The palette shows shortcuts', async ({ page, signUp }) => {
    await signUp(page, 'keys-shortcuts-shown');
    // When the user opens the command palette and types "search"
    await page.keyboard.press('Control+k');
    await searchField(page).fill('search');

    // Then "Search tasks" is listed with its shortcut "/"
    const option = searchResults(page).getByRole('option', { name: /^Search tasks/ });
    await expect(option).toBeVisible();
    await expect(option.locator('kbd')).toHaveText('/');
  });

  test('Jump to a task from the palette', async ({ page, signUp }) => {
    await signUp(page, 'keys-jump');
    // Given a task "Paint fence"
    await addTask(page, 'Paint fence');

    // When the user opens the command palette, types "pant fense" and chooses "Paint fence"
    await page.keyboard.press('Control+k');
    await searchField(page).fill('pant fense');
    await searchResults(page)
      .getByRole('option', { name: /^Paint fence/ })
      .click();

    // Then "Paint fence" opens
    await expect(searchDialog(page)).toBeHidden();
    await expect(taskDialog(page).getByRole('textbox', { name: 'Title' })).toHaveValue(
      'Paint fence',
    );
  });

  test('Recent items when empty', async ({ page, signUp }) => {
    await signUp(page, 'keys-recent');
    await addTask(page, 'Paint fence');
    await addTask(page, 'Call plumber');
    // Given the user recently opened "Paint fence"
    await openTask(page, 'Paint fence');
    await closeTask(page);

    // When they open the command palette without typing
    await page.keyboard.press('Control+k');

    // Then "Paint fence" is listed under recent items
    const recent = searchResults(page).getByRole('group', { name: 'Recent tasks' });
    await expect(recent.getByRole('option', { name: /^Paint fence/ })).toBeVisible();
    await expect(recent.getByRole('option', { name: /^Call plumber/ })).toHaveCount(0);
  });
});
