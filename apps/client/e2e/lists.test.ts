import {
  addTaskOnServer,
  createListOnServer,
  defaultListUrl,
  deleteByKeyboard,
  expect,
  test,
  undoNotice,
} from './fixtures.ts';

// Lists in the sidebar and Browse beyond the spec's scenarios: dragging, renaming in place, and
// the color-and-icon dialog, and each list's next-up count.

test('Drag a list to a new place in the sidebar', async ({ page, signUpByRequest }) => {
  await signUpByRequest(page, 'lists-drag');
  for (const title of ['Groceries', 'Home', 'Work']) await createListOnServer(page, title);
  const sidebar = page.getByRole('navigation', { name: 'Navigation' });
  const lists = sidebar.locator('[data-list-id]').getByRole('link');
  await expect(lists).toHaveText(['Groceries', 'Home', 'Work']);

  await lists.filter({ hasText: 'Work' }).dragTo(lists.filter({ hasText: 'Groceries' }));

  await expect(lists).toHaveText(['Work', 'Groceries', 'Home']);
  await expect(undoNotice(page)).toContainText('Moved “Work”');
  // Undo puts it back.
  await undoNotice(page).getByRole('button', { name: 'Undo' }).click();
  await expect(lists).toHaveText(['Groceries', 'Home', 'Work']);
});

test('Rename a list in place from its menu', async ({ page, signUpByRequest }) => {
  await signUpByRequest(page, 'lists-rename');
  await createListOnServer(page, 'Groceries');
  const sidebar = page.getByRole('navigation', { name: 'Navigation' });

  await sidebar.getByRole('button', { name: 'More for Groceries' }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  const field = sidebar.getByRole('textbox', { name: 'Rename Groceries' });
  await expect(field).toBeFocused();
  await field.fill('Shopping');
  await field.press('Enter');

  await expect(sidebar.getByRole('link', { name: 'Shopping' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Shopping', level: 1 })).toBeVisible();
  await expect(undoNotice(page)).toContainText('Renamed the list to “Shopping”');
  await expect(sidebar.getByRole('button', { name: 'More for Shopping' })).toBeFocused();

  // Escape leaves the title as it was.
  await sidebar.getByRole('button', { name: 'More for Shopping' }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await sidebar.getByRole('textbox', { name: 'Rename Shopping' }).fill('Errands');
  await sidebar.getByRole('textbox', { name: 'Rename Shopping' }).press('Escape');
  await expect(sidebar.getByRole('link', { name: 'Shopping' })).toBeVisible();
});

test('Choose a list color and icon', async ({ page, signUpByRequest }) => {
  await signUpByRequest(page, 'lists-style');
  await createListOnServer(page, 'Groceries');
  const sidebar = page.getByRole('navigation', { name: 'Navigation' });

  await sidebar.getByRole('button', { name: 'More for Groceries' }).click();
  await page.getByRole('menuitem', { name: 'Color and icon' }).click();
  const dialog = page.getByRole('dialog', { name: 'Color and icon of “Groceries”' });

  // A color that isn't a hex code can't be saved.
  const hex = dialog.getByRole('textbox', { name: 'Hex code' });
  await hex.fill('red');
  await expect(dialog).toContainText('Colors are hex codes');
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();

  await dialog.getByRole('button', { name: 'Color #42a5f5' }).click();
  await expect(hex).toHaveValue('#42a5f5');
  await dialog.getByRole('button', { name: 'Icon cart' }).click();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();

  await expect(undoNotice(page)).toContainText('Changed how “Groceries” looks');
  const icon = sidebar.locator('[data-list-id]').getByRole('link').locator('.q-icon');
  await expect(icon).toHaveCSS('color', 'rgb(66, 165, 245)');
});

test('Lists have the same menu in Browse on phones', async ({ page, signUpByRequest }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signUpByRequest(page, 'lists-browse');
  await createListOnServer(page, 'Groceries');
  await createListOnServer(page, 'Home');
  await page.getByRole('navigation', { name: 'Tabs' }).getByRole('tab', { name: 'Browse' }).click();
  const browse = page.getByRole('navigation', { name: 'Navigation' });
  const lists = browse.locator('[data-list-id]').getByRole('link');
  await expect(lists).toHaveText(['Groceries', 'Home']);

  await browse.getByRole('button', { name: 'More for Groceries' }).click();
  await expect(page.getByRole('menuitem', { name: 'Move up' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await page.getByRole('menuitem', { name: 'Move down' }).click();
  await expect(lists).toHaveText(['Home', 'Groceries']);
});

test('Each list shows its count of next-up tasks in the sidebar', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'lists-count');
  await createListOnServer(page, 'Home');
  const sidebar = page.getByRole('navigation', { name: 'Navigation' });
  const home = sidebar.locator('[data-list-id]').getByRole('link');
  // No count while the list has no next-up tasks.
  await expect(home).toHaveText('Home');

  await addTaskOnServer(page, 'Buy paint');
  await addTaskOnServer(page, 'Paint fence');
  await expect(home).toHaveAccessibleName('Home 2 next up');
  // Shown as a plain number.
  await expect(home.locator('.next-up-count [aria-hidden="true"]')).toHaveText('2');

  await page.getByRole('checkbox', { name: 'Complete Buy paint' }).click();
  await expect(home).toHaveAccessibleName('Home 1 next up');
});

for (const start of ['inbox', 'today']) {
  test(`choosing Inbox while a list is being created, from ${start}, stays there`, async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, `lists-elsewhere-${start}`);
    await page.goto(`/presets/${start}/list`);
    await page.getByRole('button', { name: 'New list' }).click();
    const newList = page.getByRole('textbox', { name: 'New list' });
    await newList.fill('Work');
    const inbox = await page.getByRole('link', { name: 'Inbox' }).elementHandle();
    // Inbox is chosen as the next event, before the list is stored, as can happen on a slow device.
    await newList.evaluate((field, link) => {
      field.closest('form')?.requestSubmit();
      setTimeout(() => {
        (link as HTMLElement).click();
      });
    }, inbox);

    await expect(page.getByRole('link', { name: 'Work' })).toBeVisible();
    await expect(undoNotice(page)).toContainText('Work');
    // The list opens, if it does, just after its notice shows.
    await page.waitForTimeout(500);
    await expect(page).toHaveURL(defaultListUrl);
  });
}

test('Deleting a list from its menu moves focus on', async ({ page, signUpByRequest }) => {
  await signUpByRequest(page, 'lists-delete-focus');
  for (const title of ['Groceries', 'Home', 'Work']) await createListOnServer(page, title);
  await page.goto('/presets/inbox/list');
  const sidebar = page.getByRole('navigation', { name: 'Navigation' });

  // To the next, then to the one before, then to the section's +.
  await deleteByKeyboard(page, 'Home');
  await expect(sidebar.getByRole('link', { name: 'Work' })).toBeFocused();
  await deleteByKeyboard(page, 'Work');
  await expect(sidebar.getByRole('link', { name: 'Groceries' })).toBeFocused();
  await deleteByKeyboard(page, 'Groceries');
  await expect(sidebar.getByRole('button', { name: 'New list' })).toBeFocused();
});

test("Deleting the open list moves focus to Today's entry, where the app goes", async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'lists-delete-open');
  await createListOnServer(page, 'Groceries');
  await createListOnServer(page, 'Home');

  await deleteByKeyboard(page, 'Home');

  await expect(page).toHaveURL('/presets/today/list');
  const sidebar = page.getByRole('navigation', { name: 'Navigation' });
  await expect(sidebar.getByRole('link', { name: 'Today' })).toBeFocused();
});
