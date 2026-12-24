import {
  addTask,
  createDialog,
  expect,
  openTask,
  searchDialog,
  searchField,
  searchResults,
  taskDialog,
  test,
  undoNotice,
} from './fixtures.ts';

const PHONE = { width: 390, height: 844 };

test('choosing a task opens it, and Back returns to the search with its text', async ({
  page,
  signUp,
}) => {
  await signUp(page, 'search-back');
  await addTask(page, 'Paint fence');
  await addTask(page, 'Buy milk');
  await page.keyboard.press('/');
  await searchField(page).fill('paint');
  // The arrow keys move through the options; Enter chooses.
  const first = searchResults(page).getByRole('option', { name: /^Paint fence/ });
  await expect(first).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowDown');
  await expect(first).toHaveAttribute('aria-selected', 'false');
  await page.keyboard.press('ArrowUp');
  await expect(first).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');

  await expect(searchDialog(page)).toBeHidden();
  await expect(taskDialog(page).getByRole('textbox', { name: 'Title' })).toHaveValue('Paint fence');
  await taskDialog(page).getByRole('button', { name: 'Back' }).click();
  await expect(taskDialog(page)).toBeHidden();
  await expect(searchField(page)).toHaveValue('paint');
  await expect(page).toHaveURL(/\/presets\/inbox\/list\?search=paint$/);

  // The browser's Back too, and Escape closes search, back to the page.
  await first.click();
  await expect(taskDialog(page)).toBeVisible();
  await page.goBack();
  await expect(searchField(page)).toHaveValue('paint');
  await page.keyboard.press('Escape');
  await expect(searchDialog(page)).toBeHidden();
  await expect(page).toHaveURL(/\/presets\/inbox\/list$/);
});

test('reloading with search open reopens the same search over the same page, and Back closes it', async ({
  page,
  signUp,
}) => {
  await signUp(page, 'search-reload');
  await addTask(page, 'Paint fence');
  await page.keyboard.press('/');
  await searchField(page).fill('fence');
  await expect(page).toHaveURL(/\/presets\/inbox\/list\?search=fence$/);

  await page.reload();
  await expect(searchField(page)).toHaveValue('fence');
  await expect(searchResults(page).getByRole('option', { name: /^Paint fence/ })).toBeVisible();
  await page.goBack();
  await expect(searchDialog(page)).toBeHidden();
  await expect(page).toHaveURL(/\/presets\/inbox\/list$/);
});

test('a notes match shows the part of the notes that matched', async ({ page, signUp }) => {
  await signUp(page, 'search-notes');
  await addTask(page, 'Sell old brushes');
  await openTask(page, 'Sell old brushes');
  await taskDialog(page)
    .getByRole('textbox', { name: 'Notes' })
    .fill('Also the **old** paint tins');
  await taskDialog(page).getByRole('button', { name: 'Close' }).click();
  await expect(taskDialog(page)).toBeHidden();

  await page.keyboard.press('/');
  await searchField(page).fill('tins');
  const option = searchResults(page).getByRole('option', { name: /^Sell old brushes/ });
  await expect(option).toContainText('Also the old paint tins');
  await expect(option.locator('mark')).toHaveText(['tins']);
});

test('"Add task ‹text›" opens the create dialog with the text, and done tasks can be included', async ({
  page,
  signUp,
}) => {
  await signUp(page, 'search-add');
  await page.keyboard.press('/');
  await searchField(page).fill('Call plumber');
  await expect(searchResults(page).getByRole('group', { name: 'Tasks' })).toContainText(
    'No matching tasks',
  );
  await searchResults(page)
    .getByRole('option', { name: /^Add task “Call plumber”/ })
    .click();
  const name = createDialog(page).getByRole('textbox', { name: 'Task name' });
  await expect(name).toHaveValue('Call plumber');
  await name.press('Enter');
  await expect(name).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(createDialog(page)).toBeHidden();

  // Completed, it's left out until Include done is on.
  await page
    .getByRole('main')
    .getByRole('checkbox', { name: /Call plumber/ })
    .click();
  await expect(undoNotice(page)).toBeVisible();
  await page.keyboard.press('/');
  await searchField(page).fill('plumber');
  const option = searchResults(page).getByRole('option', { name: /^Call plumber/ });
  await expect(option).toHaveCount(0);
  await searchDialog(page).getByRole('checkbox', { name: 'Include done' }).click();
  await expect(option).toBeVisible();
});

test('the palette over task detail completes the open task', async ({ page, signUp }) => {
  await signUp(page, 'search-complete');
  await addTask(page, 'Paint fence');
  await openTask(page, 'Paint fence');
  await page.keyboard.press('Control+k');
  await searchField(page).fill('complete');
  await searchResults(page).getByRole('option', { name: 'Complete task', exact: true }).click();
  await expect(searchDialog(page)).toBeHidden();
  await expect(taskDialog(page)).toBeVisible();
  await expect(undoNotice(page)).toContainText('Paint fence');
  // Without a task open, there's no Complete.
  await taskDialog(page).getByRole('button', { name: 'Close' }).click();
  await page.keyboard.press('Control+k');
  await searchField(page).fill('complete');
  await expect(searchResults(page).getByRole('option', { name: 'Complete task' })).toHaveCount(0);
});

test.describe('on a phone', () => {
  test.use({ viewport: PHONE });

  test('the Search tab opens search full screen, recent tasks only, no shortcuts', async ({
    page,
    signUp,
  }) => {
    await signUp(page, 'search-phone');
    await addTask(page, 'Paint fence');
    await openTask(page, 'Paint fence');
    await taskDialog(page).getByRole('button', { name: 'Close' }).click();
    await expect(taskDialog(page)).toBeHidden();

    await page
      .getByRole('navigation', { name: 'Tabs' })
      .getByRole('tab', { name: 'Search' })
      .click();
    await expect(searchField(page)).toBeFocused();
    await expect(page).toHaveURL(/\?search=$/);
    const box = await searchDialog(page).boundingBox();
    expect(box?.width).toBe(PHONE.width);
    expect(box?.height).toBe(PHONE.height);
    await expect(searchResults(page).getByRole('group', { name: 'Recent' })).toBeVisible();
    await expect(searchResults(page).getByRole('group', { name: 'Recent commands' })).toHaveCount(
      0,
    );

    await searchField(page).fill('search');
    const option = searchResults(page).getByRole('option', { name: /^Search tasks/ });
    await expect(option).toBeVisible();
    await expect(option.locator('kbd')).toHaveCount(0);

    await searchDialog(page).getByRole('button', { name: 'Close search' }).click();
    await expect(searchDialog(page)).toBeHidden();
    await expect(page).toHaveURL(/\/presets\/inbox\/list$/);
  });
});
