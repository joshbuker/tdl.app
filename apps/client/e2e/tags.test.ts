import {
  createDialog,
  createList,
  createTag,
  expect,
  searchDialog,
  searchField,
  searchResults,
  test,
  undoNotice,
  waitForApplied,
} from './fixtures.ts';

// Tags in the sidebar and Browse beyond the spec's scenarios: they share the lists' section, so
// these check that it works on tags, and leaves lists alone.

test('Drag a tag to a new place, among the tags only', async ({ page, signUp }) => {
  await signUp(page, 'tags-drag');
  await createList(page, 'Groceries');
  for (const title of ['Errands', 'Phone']) await createTag(page, title);
  const sidebar = page.getByRole('navigation', { name: 'Navigation' });
  const tags = sidebar.locator('[data-tag-id]').getByRole('link');
  const lists = sidebar.locator('[data-list-id]').getByRole('link');
  await expect(tags).toHaveText(['Errands', 'Phone']);

  await tags.filter({ hasText: 'Phone' }).dragTo(tags.filter({ hasText: 'Errands' }));
  await expect(tags).toHaveText(['Phone', 'Errands']);
  await expect(undoNotice(page)).toContainText('Moved “Phone”');
  await undoNotice(page).getByRole('button', { name: 'Undo' }).click();
  await expect(tags).toHaveText(['Errands', 'Phone']);

  // A list has no place among the tags. The order is right before the drop too, so give a wrong
  // move time to show its notice.
  await expect(undoNotice(page)).toHaveCount(0);
  await lists.dragTo(tags.filter({ hasText: 'Errands' }));
  await page.waitForTimeout(1000);
  await expect(undoNotice(page)).toHaveCount(0);
  await expect(tags).toHaveText(['Errands', 'Phone']);
  await expect(lists).toHaveText(['Groceries']);
});

test("A deleted tag's address offers no way to add a task", async ({ page, signUp }) => {
  await signUp(page, 'tags-deleted-add');
  const tag = await createTag(page, 'Phone');
  const sidebar = page.getByRole('navigation', { name: 'Navigation' });
  // Every one on the page: the sidebar's, an empty page's own, and the phone's +.
  const add = page.getByRole('button', { name: 'Add task' });

  await sidebar.getByRole('button', { name: 'More for Phone' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(page).toHaveURL('/presets/today/list');
  await waitForApplied(page);
  await expect(add.first()).toBeVisible();
  // The shortcut works here, so its silence below means something.
  await page.keyboard.press('q');
  await expect(createDialog(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.goto(`/presets/tag-${tag}/list`);
  await expect(page.getByRole('main')).toContainText("This doesn't exist, or you can't see it.");
  await expect(add).toHaveCount(0);
  await page.keyboard.press('q');
  await page.waitForTimeout(500);
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Nor does the phone's +.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('navigation', { name: 'Tabs' })).toBeVisible();
  await expect(add).toHaveCount(0);
  await page.goto('/presets/today/list');
  await expect(add.first()).toBeVisible();
});

test("A tag's menu renames it and changes its look, and has no Share", async ({ page, signUp }) => {
  await signUp(page, 'tags-menu');
  await createTag(page, 'Phone');
  const sidebar = page.getByRole('navigation', { name: 'Navigation' });

  await sidebar.getByRole('button', { name: 'More for Phone' }).click();
  await expect(page.getByRole('menuitem')).toHaveText([
    /Rename$/,
    /Color and icon$/,
    /Move up$/,
    /Move down$/,
    /Delete$/,
  ]);
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  const field = sidebar.getByRole('textbox', { name: 'Rename Phone' });
  await field.fill('Calls');
  await field.press('Enter');
  await expect(page.getByRole('heading', { name: 'Calls', level: 1 })).toBeVisible();
  await expect(undoNotice(page)).toContainText('Renamed the tag to “Calls”');
  await expect(sidebar.getByRole('button', { name: 'More for Calls' })).toBeFocused();

  await sidebar.getByRole('button', { name: 'More for Calls' }).click();
  await page.getByRole('menuitem', { name: 'Color and icon' }).click();
  const dialog = page.getByRole('dialog', { name: 'Color and icon of “Calls”' });
  // With none chosen, it has the tag icon.
  await expect(dialog.getByRole('button', { name: 'Icon tag', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await dialog.getByRole('button', { name: 'Color #42a5f5' }).click();
  await dialog.getByRole('button', { name: 'Icon bell' }).click();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(undoNotice(page)).toContainText('Changed how “Calls” looks');
  // In the sidebar, and beside its name in the header.
  const icon = sidebar.locator('[data-tag-id]').getByRole('link').locator('.q-icon');
  await expect(icon).toHaveCSS('color', 'rgb(66, 165, 245)');
  const headerIcon = page.getByRole('banner').locator('.header-start > .q-icon');
  await expect(headerIcon).toHaveCSS('color', 'rgb(66, 165, 245)');
});

test('Two tags with the same title are separate entries', async ({ page, signUp }) => {
  await signUp(page, 'tags-same-title');
  const first = await createTag(page, 'Errands');
  await page.goto('/presets/inbox/list');
  const second = await createTag(page, 'errands');
  expect(second).not.toBe(first);
  const tags = page.locator('[data-tag-id]').getByRole('link');
  await expect(tags).toHaveCount(2);
  const paths = await tags.evaluateAll((links) => links.map((link) => link.getAttribute('href')));
  expect(new Set(paths)).toEqual(
    new Set([`/presets/tag-${first}/list`, `/presets/tag-${second}/list`]),
  );
});

test('Search offers a tag, and the palette creates one', async ({ page, signUp }) => {
  await signUp(page, 'tags-search');
  await page.keyboard.press('Control+k');
  await searchField(page).fill('new tag');
  await searchResults(page).getByRole('option', { name: 'New tag', exact: true }).click();
  const field = page.getByRole('textbox', { name: 'New tag' });
  await expect(field).toBeFocused();
  await field.fill('Weekend');
  await field.press('Enter');
  await expect(page.getByRole('heading', { name: 'Weekend', level: 1 })).toBeVisible();

  await page.getByRole('link', { name: 'Inbox' }).click();
  await expect(page.getByRole('heading', { name: 'Inbox', level: 1 })).toBeVisible();
  await page.keyboard.press('Control+k');
  await searchField(page).fill('weekend');
  await expect(searchResults(page).getByRole('option', { name: /Weekend/ })).toHaveCount(1);
  await searchResults(page).getByRole('option', { name: 'Weekend', exact: true }).click();
  await expect(searchDialog(page)).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Weekend', level: 1 })).toBeVisible();
});

test('On a phone, tags are created and reordered from Browse', async ({ page, signUp }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signUp(page, 'tags-browse');
  await createTag(page, 'Errands');
  await createTag(page, 'Phone');
  await page.getByRole('navigation', { name: 'Tabs' }).getByRole('tab', { name: 'Browse' }).click();
  const browse = page.getByRole('navigation', { name: 'Navigation' });
  const tags = browse.locator('[data-tag-id]').getByRole('link');
  await expect(tags).toHaveText(['Errands', 'Phone']);

  await browse.getByRole('button', { name: 'More for Phone' }).click();
  await expect(page.getByRole('menuitem', { name: 'Move down' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await page.getByRole('menuitem', { name: 'Move up' }).click();
  await expect(tags).toHaveText(['Phone', 'Errands']);
});
