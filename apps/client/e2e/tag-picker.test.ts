import type { Page } from '@playwright/test';
import {
  addLink,
  addTask,
  closeTask,
  createDialog,
  createTag,
  deleteTagOnServer,
  expect,
  expectTitle,
  hidePage,
  openCreateDialog,
  openNewTask,
  openTagPicker,
  openTask,
  PASSWORD,
  rowTags,
  searchField,
  searchResults,
  shareTask,
  tagOption,
  tagPicker,
  tagSearch,
  tagTask,
  taskDialog,
  test,
  toggleTags,
  trashOnServer,
  undoNotice,
  untilOnServer,
} from './fixtures.ts';

// The tag picker in task detail and the create dialog, beyond the Tags spec's scenarios: the ways
// a tag could get lost, the keyboard, and phones.

const tagsButton = (page: Page) => taskDialog(page).getByRole('button', { name: /^Tags: / });

/** The titles of the tags chosen in the create dialog. */
const chosenTags = (page: Page) => createDialog(page).locator('[data-chosen-tag] .ellipsis');

/** Tags made on the page, then Inbox. Returns their IDs, once the server has them. */
async function withTags(
  page: Page,
  contentChanges: (id: string) => Promise<unknown[]>,
  ...titles: string[]
): Promise<string[]> {
  const ids: string[] = [];
  for (const title of titles) ids.push(await createTag(page, title));
  await page.goto('/presets/inbox/list');
  for (const id of ids) await untilOnServer(contentChanges, id);
  return ids;
}

test('only what was ticked is saved: a tag added elsewhere meanwhile stays, and one Undo reverts the ticks', async ({
  page,
  signUpByRequest,
  contentChanges,
}) => {
  await signUpByRequest(page, 'picker-elsewhere');
  const [, phone, weekend] = await withTags(page, contentChanges, 'Errands', 'Phone', 'Weekend');
  const task = await openNewTask(page, 'Buy milk');
  await untilOnServer(contentChanges, task);
  await tagTask(page, task, weekend as string);
  await expect(tagsButton(page)).toHaveAccessibleName('Tags: Weekend');

  await openTagPicker(page);
  await tagOption(page, 'Errands').click();
  await tagOption(page, 'Weekend').click();
  await tagTask(page, task, phone as string);
  await expect(tagsButton(page)).toHaveText(/Phone/);
  // Clicking outside closes it too.
  await taskDialog(page).getByRole('heading', { name: 'Activity' }).click();
  await expect(tagPicker(page)).toBeHidden();

  await expect(tagsButton(page)).toHaveAccessibleName('Tags: Errands, Phone');
  await undoNotice(page).getByRole('button', { name: 'Undo' }).click();
  await expect(tagsButton(page)).toHaveAccessibleName('Tags: Phone, Weekend');
});

test('a tag put on a task twice shows once, and one untick takes it off', async ({
  page,
  signUpByRequest,
  contentChanges,
}) => {
  await signUpByRequest(page, 'picker-twice');
  const [errands] = await withTags(page, contentChanges, 'Errands');
  const task = await openNewTask(page, 'Buy milk');
  await untilOnServer(contentChanges, task);
  await tagTask(page, task, errands as string);
  await tagTask(page, task, errands as string);
  await closeTask(page);
  await expect(rowTags(page, 'Buy milk')).toHaveText('Errands');
  // Both have arrived, not only the first.
  await page.reload();
  await expect(rowTags(page, 'Buy milk')).toHaveText('Errands');

  await toggleTags(page, 'Buy milk', ['Errands']);
  await expect(rowTags(page, 'Buy milk')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('main').getByRole('link', { name: 'Buy milk' })).toBeVisible();
  await expect(rowTags(page, 'Buy milk')).toHaveCount(0);
});

test('a tag deleted elsewhere while it is chosen is left out, and the task is still added', async ({
  page,
  signUpByRequest,
  contentChanges,
}) => {
  await signUpByRequest(page, 'picker-deleted');
  const [, phone] = await withTags(page, contentChanges, 'Errands', 'Phone');
  await openCreateDialog(page);
  const dialog = createDialog(page);
  await dialog.getByRole('textbox', { name: 'Task name' }).fill('Buy milk');
  await dialog.getByRole('button', { name: 'Tags', exact: true }).click();
  await tagOption(page, 'Errands').click();
  await tagOption(page, 'Phone').click();
  await page.keyboard.press('Escape');
  await expect(chosenTags(page)).toHaveText(['Errands', 'Phone']);

  await deleteTagOnServer(page, phone as string);
  await expect(chosenTags(page)).toHaveText(['Errands']);
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(rowTags(page, 'Buy milk')).toHaveText('Errands');

  // A deleted tag's own page: the palette and search still add a task, without it.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.goto(`/presets/tag-${phone}/list`);
  await expect(page.getByRole('main')).toContainText("This doesn't exist, or you can't see it.");
  await page.keyboard.press('Control+k');
  await searchField(page).fill('Call plumber');
  await searchResults(page)
    .getByRole('option', { name: /Add task/ })
    .click();
  await expectTitle(dialog.getByRole('textbox', { name: 'Task name' }), 'Call plumber');
  await expect(chosenTags(page)).toHaveCount(0);
  await dialog.getByRole('textbox', { name: 'Task name' }).press('Enter');
  await page.goto('/presets/inbox/list');
  await expect(page.getByRole('main').getByRole('link', { name: 'Call plumber' })).toBeVisible();
  await expect(rowTags(page, 'Call plumber')).toHaveCount(0);
});

test('tags typed in the title are ticked in the picker, and unticking one leaves its words there', async ({
  page,
  signUpByRequest,
  contentChanges,
}) => {
  await signUpByRequest(page, 'picker-typed');
  await withTags(page, contentChanges, 'Errands', 'Phone');
  await openCreateDialog(page);
  const dialog = createDialog(page);
  const name = dialog.getByRole('textbox', { name: 'Task name' });
  const opener = dialog.getByRole('button', { name: 'Tags', exact: true });
  await page.keyboard.type('Call @phone Bob @errands ');
  await expect(chosenTags(page)).toHaveText(['Errands', 'Phone']);
  await opener.click();
  await expect(tagOption(page, 'Errands')).toBeChecked();
  await expect(tagOption(page, 'Phone')).toBeChecked();

  // Closed without a change, both still count as typed.
  await page.keyboard.press('Escape');
  await expect(tagPicker(page)).toBeHidden();
  await expect(name.locator('mark')).toHaveText(['@phone', '@errands']);

  await opener.click();
  await tagOption(page, 'Phone').click();
  await expect(tagOption(page, 'Phone')).not.toBeChecked();
  await page.keyboard.press('Escape');
  await expect(chosenTags(page)).toHaveText(['Errands']);
  await expect(name.locator('mark')).toHaveText(['@errands']);
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(rowTags(page, 'Call @phone Bob')).toHaveText('Errands');
});

test("tasks added from a tag's page have the tag, whichever way, and only the first has the others chosen", async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'picker-page');
  await createTag(page, 'Phone');
  const dialog = createDialog(page);
  const name = dialog.getByRole('textbox', { name: 'Task name' });
  const chosen = chosenTags(page);

  await openCreateDialog(page);
  await name.fill('Call plumber');
  await dialog.getByRole('button', { name: 'Tags', exact: true }).click();
  await tagSearch(page).fill('Weekend');
  await tagSearch(page).press('Enter');
  await page.keyboard.press('Escape');
  await expect(tagPicker(page)).toBeHidden();
  await expect(dialog).toBeVisible();
  await expect(chosen).toHaveText(['Phone', 'Weekend']);
  await name.press('Enter');
  await name.fill('Call bank');
  await expect(chosen).toHaveText(['Phone']);
  await name.press('Enter');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  // Its own page leaves the tag off the rows.
  await expect(rowTags(page, 'Call plumber')).toHaveText('Weekend');
  await expect(page.getByRole('main').getByRole('link', { name: 'Call bank' })).toBeVisible();
  await expect(rowTags(page, 'Call bank')).toHaveCount(0);

  // From the palette, and with search's text.
  await page.keyboard.press('Control+k');
  await searchField(page).fill('add task');
  await searchResults(page).getByRole('option', { name: 'Add task q', exact: true }).click();
  await name.fill('Call mum');
  await expect(chosen).toHaveText(['Phone']);
  // Its ✕ takes it off, and focus stays in the dialog.
  await dialog.getByRole('button', { name: 'Remove the tag “Phone”' }).click();
  await expect(chosen).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Tags', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.keyboard.press('Control+k');
  await searchField(page).fill('Call dentist');
  await searchResults(page)
    .getByRole('option', { name: /Add task/ })
    .click();
  await expect(chosen).toHaveText(['Phone']);
  await name.press('Enter');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('main').getByRole('link', { name: 'Call dentist' })).toBeVisible();
});

test('two tags with the same title are numbered for a screen reader', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'picker-twins');
  await createTag(page, 'Errands');
  await createTag(page, 'Phone');
  await createTag(page, 'Errands');
  await page.goto('/presets/inbox/list');
  await openNewTask(page, 'Buy milk');
  await openTagPicker(page);
  const picker = tagPicker(page);
  await expect(
    picker.getByRole('checkbox', { name: 'Errands, 1 of 2', exact: true }),
  ).toBeVisible();
  await expect(picker.getByRole('checkbox', { name: 'Phone', exact: true })).toBeVisible();
  await picker.getByRole('checkbox', { name: 'Errands, 2 of 2', exact: true }).click();
  await expect(picker.getByText('Ticked “Errands, 2 of 2”')).toBeAttached();
});

test('ticks not saved yet are saved when the page goes away or is hidden', async ({
  page,
  signUpByRequest,
  contentChanges,
}) => {
  await signUpByRequest(page, 'picker-hidden');
  await withTags(page, contentChanges, 'Errands', 'Phone');
  await openNewTask(page, 'Buy milk');
  await openTagPicker(page);
  await tagOption(page, 'Errands').click();
  await tagOption(page, 'Phone').click();
  await tagSearch(page).fill('garden');
  await tagSearch(page).press('Enter');
  await expect(tagOption(page, 'garden')).toBeChecked();

  await page.reload();
  await expect(tagsButton(page)).toHaveAccessibleName('Tags: Errands, garden, Phone');

  // Hidden, as when switching to another app: headless pages never are, so say so.
  await openTagPicker(page);
  await tagOption(page, 'Phone').click();
  await hidePage(page);
  await expect(tagsButton(page)).toHaveAccessibleName('Tags: Errands, garden');
  await expect(tagPicker(page)).toBeHidden();
});

test('a second click on what opened the picker closes it and saves the ticks', async ({
  page,
  signUpByRequest,
  contentChanges,
}) => {
  await signUpByRequest(page, 'picker-second');
  await withTags(page, contentChanges, 'Errands', 'Phone');
  await openNewTask(page, 'Buy milk');
  await openTagPicker(page);
  await tagOption(page, 'Errands').click();
  await tagsButton(page).click();
  await expect(tagPicker(page)).toBeHidden();
  await expect(tagsButton(page)).toHaveAccessibleName('Tags: Errands');
  // The next one opens it again.
  await openTagPicker(page);
  await expect(tagOption(page, 'Errands')).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(tagPicker(page)).toBeHidden();
  await closeTask(page);

  await openCreateDialog(page);
  const dialog = createDialog(page);
  await dialog.getByRole('textbox', { name: 'Task name' }).fill('Call plumber');
  const opener = dialog.getByRole('button', { name: 'Tags', exact: true });
  await opener.click();
  await tagOption(page, 'Phone').click();
  await opener.click();
  await expect(tagPicker(page)).toBeHidden();
  await expect(chosenTags(page)).toHaveText(['Phone']);
});

test('ticks go to the task they were made on when task detail moves to another', async ({
  page,
  signUpByRequest,
  contentChanges,
}) => {
  await signUpByRequest(page, 'picker-moves');
  await withTags(page, contentChanges, 'Errands', 'Phone');
  await addTask(page, 'Buy paint');
  await openNewTask(page, 'Paint fence');
  await addLink(page, 'Buy paint');
  await taskDialog(page).getByRole('link', { name: 'Buy paint' }).click();
  await expectTitle(taskDialog(page).getByRole('textbox', { name: 'Title' }), 'Buy paint');
  await openTagPicker(page);
  await tagOption(page, 'Errands').click();

  await page.goBack();
  await expectTitle(taskDialog(page).getByRole('textbox', { name: 'Title' }), 'Paint fence');
  await expect(tagPicker(page)).toBeHidden();
  await expect(tagsButton(page)).toHaveAccessibleName('Tags: not set');
  await openTagPicker(page);
  await tagOption(page, 'Phone').click();
  await page.keyboard.press('Escape');
  await expect(tagsButton(page)).toHaveAccessibleName('Tags: Phone');
  await closeTask(page);
  await expect(rowTags(page, 'Paint fence')).toHaveText('Phone');
  await expect(rowTags(page, 'Buy paint')).toHaveText('Errands');
});

/** The notice that a task's ticks weren't saved, as it can't be changed any more. */
const notSaved = (on: Page, title: string) =>
  on
    .getByRole('alert')
    .filter({ hasText: `“${title}” can't be changed any more, so its tags stay as they were.` });
const closeButton = (on: Page) =>
  taskDialog(on).getByRole('button', { name: 'Close', exact: true });

test('the picker closes, saying why, when its task is unshared', async ({
  browser,
  page,
  signUpByRequest,
}) => {
  const { bob } = await shareTask(browser, page, signUpByRequest, 'picker-unshared');
  await openTagPicker(bob);
  await tagSearch(bob).fill('garden');
  await tagSearch(bob).press('Enter');
  await closeTask(page);
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Share' })
    .getByRole('button', { name: 'Remove the Editor' })
    .click();
  await expect(tagPicker(bob)).toBeHidden({ timeout: 15_000 });
  await expect(notSaved(bob, 'Paint fence')).toBeVisible();
  await expect(closeButton(bob)).toBeFocused();
});

test('the picker closes, saying why, when its task is trashed elsewhere, which still shows read-only', async ({
  page,
  signUpByRequest,
  contentChanges,
}) => {
  await signUpByRequest(page, 'picker-trashed');
  await withTags(page, contentChanges, 'Errands');
  const task = await openNewTask(page, 'Buy milk');
  await untilOnServer(contentChanges, task);
  await openTagPicker(page);
  await tagOption(page, 'Errands').click();
  await trashOnServer(page, task);
  await expect(tagPicker(page)).toBeHidden();
  await expect(notSaved(page, 'Buy milk')).toBeVisible();
  await expect(closeButton(page)).toBeFocused();
  await expect(taskDialog(page).getByRole('group', { name: 'Tags' })).toHaveCount(0);
});

test('a title too long for a tag says so', async ({ page, signUpByRequest }) => {
  await signUpByRequest(page, 'picker-long');
  await page.goto('/presets/inbox/list');
  await openNewTask(page, 'Buy milk');
  await openTagPicker(page);
  await tagSearch(page).fill('a'.repeat(501));
  await expect(tagPicker(page).getByRole('alert')).toHaveText('This is too long.');
  await tagSearch(page).fill('a');
  await expect(tagPicker(page).getByRole('alert')).toHaveCount(0);
});

test('ticks not saved yet count as unsynced when logging out', async ({
  page,
  signUpByRequest,
  expireSession,
  contentChanges,
}) => {
  await signUpByRequest(page, 'picker-logout');
  await withTags(page, contentChanges, 'Errands');
  const task = await openNewTask(page, 'Buy milk');
  await untilOnServer(contentChanges, task);
  // The server can hold the task before this device knows, and until then it counts as unsynced.
  await expect(page.getByRole('status', { name: 'Sync status' })).toHaveText(/Synced$/);
  // With the session ended, nothing more syncs. The page stays usable.
  await expireSession('picker-logout');
  await page.reload();
  const session = page.getByRole('dialog', { name: 'Log in again' });
  await expect(session).toBeVisible();
  await openTagPicker(page);
  await tagOption(page, 'Errands').click();

  // Without a mouse press, which would close the picker first.
  await session.getByRole('button', { name: 'Log out' }).dispatchEvent('click');
  const warning = page.getByRole('dialog', { name: 'Unsynced changes' });
  await expect(warning).toContainText("1 change hasn't synced yet");
  await warning.getByRole('button', { name: 'Log in again' }).click();
  await session.getByRole('textbox', { name: 'Username or email' }).fill('picker-logout');
  await session.getByLabel('Password').fill(PASSWORD);
  await session.getByRole('button', { name: 'Log in' }).click();
  await expect(session).toBeHidden();
  await expect(tagsButton(page)).toHaveAccessibleName('Tags: Errands');
});

test('the picker works by keyboard alone', async ({ page, signUpByRequest, contentChanges }) => {
  await signUpByRequest(page, 'picker-keys');
  await withTags(page, contentChanges, 'Errands', 'Phone', 'Weekend');
  await openNewTask(page, 'Buy milk');
  await tagsButton(page).focus();
  await page.keyboard.press('Enter');
  await expect(tagSearch(page)).toBeFocused();
  const status = tagPicker(page).locator('[aria-live]');

  await page.keyboard.press('ArrowDown');
  await expect(tagOption(page, 'Errands')).toBeFocused();
  await page.keyboard.press('Space');
  await expect(tagOption(page, 'Errands')).toBeChecked();
  await page.keyboard.press('End');
  await expect(tagOption(page, 'Weekend')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(tagOption(page, 'Weekend')).toBeChecked();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowUp');
  await expect(tagSearch(page)).toBeFocused();
  // Tab goes to the rows too, to the one focus was on last.
  await page.keyboard.press('Tab');
  await expect(tagOption(page, 'Errands')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(tagSearch(page)).toBeFocused();

  // Enter in the box picks the first match, saying so.
  await page.keyboard.type('WEEK');
  await expect(tagPicker(page).getByRole('checkbox')).toHaveCount(1);
  await expect(status).toHaveText('1 tag matches');
  await page.keyboard.press('Enter');
  await expect(tagOption(page, 'Weekend')).not.toBeChecked();
  await expect(status).toHaveText('Unticked “Weekend”');
  // Create, from its row; focus goes back to the box, as the row has gone.
  await tagSearch(page).fill('garden');
  await expect(status).toHaveText('No tag matches. Creating it also adds it to this task.');
  await page.keyboard.press('ArrowDown');
  await expect(tagPicker(page).getByRole('button', { name: 'Create “garden”' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(tagSearch(page)).toBeFocused();
  await expect(tagOption(page, 'garden')).toBeChecked();
  await expect(status).toHaveText('Ticked “garden”');

  await page.keyboard.press('Escape');
  await expect(tagPicker(page)).toBeHidden();
  await expect(tagsButton(page)).toBeFocused();
  await expect(tagsButton(page)).toHaveAccessibleName('Tags: Errands, garden');
});

test('someone who can only view the task, or finds it in the Trash, sees tags without the picker', async ({
  browser,
  page,
  signUpByRequest,
  contentChanges,
}) => {
  const { bob } = await shareTask(browser, page, signUpByRequest, 'picker-viewer', {
    role: 'Viewer',
  });
  await expect(tagsButton(bob)).toHaveCount(0);
  await expect(taskDialog(bob).getByText('Tags', { exact: true })).toBeVisible();
  await bob.context().close();

  await closeTask(page);
  await withTags(page, contentChanges, 'Errands');
  const task = await openNewTask(page, 'Buy milk');
  await untilOnServer(contentChanges, task);
  await openTagPicker(page);
  await tagOption(page, 'Errands').click();
  await page.keyboard.press('Escape');
  await expect(tagPicker(page)).toBeHidden();
  await expect(tagsButton(page)).toHaveAccessibleName('Tags: Errands');
  await trashOnServer(page, task);
  await expect(tagsButton(page)).toHaveCount(0);
  await expect(taskDialog(page).getByRole('group', { name: 'Tags' })).toHaveText('Errands');
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('rows show two tags and "+N", and the picker is a sheet from a chip', async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'picker-phone');
    for (const title of ['Errands', 'House', 'Phone', 'Weekend']) await createTag(page, title);
    await page.goto('/presets/inbox/list');
    await addTask(page, 'Order paint');
    await openTask(page, 'Order paint');

    await taskDialog(page).getByRole('button', { name: 'Tags', exact: true }).click();
    await expect(tagSearch(page)).toBeFocused();
    for (const title of ['Errands', 'House', 'Phone', 'Weekend']) {
      await tagOption(page, title).click();
    }
    // Tapping rows leaves focus in the box, so the keyboard stays.
    await expect(tagSearch(page)).toBeFocused();
    await tagPicker(page).getByRole('button', { name: 'Done' }).click();
    await expect(tagPicker(page)).toBeHidden();

    // The chip it was opened from: unticked, it goes, and focus moves to another.
    const chips = taskDialog(page).getByRole('button', { name: /^Tags: / });
    await expect(chips).toHaveCount(4);
    await chips.first().click();
    await tagOption(page, 'Errands').click();
    await tagOption(page, 'Errands').click();
    await tagPicker(page).getByRole('button', { name: 'Done' }).click();
    await expect(tagPicker(page)).toBeHidden();
    await expect(chips).toHaveCount(4);
    // The way to add another is still there.
    await expect(taskDialog(page).getByRole('button', { name: 'Tags', exact: true })).toBeVisible();

    await closeTask(page);
    const row = rowTags(page, 'Order paint');
    await expect(row).toHaveText(/Errands\s*House\s*\+2/);
    await expect(row.getByRole('img', { name: 'Phone, Weekend' })).toHaveText('+2');
    await page.setViewportSize({ width: 1000, height: 800 });
    await expect(row).toHaveText(/Errands\s*House\s*Phone\s*Weekend/);
  });

  test('the create dialog shows its Tags chip whole once a tag is chosen', async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'picker-phone-create');
    await createTag(page, 'Errands');
    await page.goto('/presets/inbox/list');
    await openCreateDialog(page);
    const opener = createDialog(page).getByRole('button', { name: 'Tags', exact: true });
    await opener.click();
    await tagOption(page, 'Errands').click();
    await tagPicker(page).getByRole('button', { name: 'Done' }).click();
    await expect(tagPicker(page)).toBeHidden();
    // A tapped button's focus is on an element inside it.
    await expect(opener.or(opener.locator(':focus')).and(page.locator(':focus'))).toHaveCount(1);
    await expect(opener).toBeInViewport({ ratio: 0.99 });
    // By keyboard, the button itself.
    await opener.press('Enter');
    await page.keyboard.press('Escape');
    await expect(opener).toBeFocused();
    await expect(opener).toBeInViewport({ ratio: 0.99 });
  });

  for (const press of ['mouse', 'touch'] as const) {
    test(`the first press on the ✕ of a cut-off tag chip takes the tag off, by ${press}`, async ({
      browser,
      signUpByRequest,
    }) => {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        hasTouch: press === 'touch',
      });
      const page = await context.newPage();
      await signUpByRequest(page, `picker-cut-${press}`);
      const titles = ['Errands', 'Phone', 'Weekend'];
      for (const title of titles) await createTag(page, title);
      await page.goto('/presets/inbox/list');
      await openCreateDialog(page);
      await createDialog(page).getByRole('button', { name: 'Tags', exact: true }).click();
      for (const title of titles) await tagOption(page, title).click();
      await tagPicker(page).getByRole('button', { name: 'Done' }).click();
      await expect(tagPicker(page)).toBeHidden();
      await expect(chosenTags(page)).toHaveText(titles);

      const chip = createDialog(page).locator('[data-chosen-tag]').first();
      const remove = chip.getByRole('button', { name: 'Remove the tag “Errands”' });
      // By keyboard, the chip that has focus shows whole.
      await createDialog(page).getByRole('button', { name: 'Tags', exact: true }).focus();
      for (const title of [...titles].reverse()) {
        await page.keyboard.press('Shift+Tab');
        await expect(
          createDialog(page).getByRole('button', { name: `Remove the tag “${title}”` }),
        ).toBeFocused();
      }
      await expect(chip).toBeInViewport({ ratio: 0.99 });
      await createDialog(page).getByRole('textbox', { name: 'Task name' }).focus();

      // Its left side scrolled off, with the ✕ still showing.
      await chip.evaluate((element) => {
        const row = element.parentElement as HTMLElement;
        row.scrollLeft +=
          element.getBoundingClientRect().left - row.getBoundingClientRect().left + 30;
      });
      await expect(chip).not.toBeInViewport({ ratio: 0.9 });
      await expect(remove).toBeInViewport({ ratio: 0.99 });
      const box = await remove.boundingBox();
      if (box === null) throw new Error('no ✕');
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      if (press === 'mouse') await page.mouse.click(x, y, { delay: 80 });
      else await page.touchscreen.tap(x, y);

      await expect(chosenTags(page)).toHaveText(['Phone', 'Weekend']);
      await context.close();
    });
  }

  test('a cut-off Date chip shows whole once the picker it opened closes', async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'picker-phone-date');
    const titles = ['Errands', 'Phone', 'Weekend'];
    for (const title of titles) await createTag(page, title);
    await page.goto('/presets/inbox/list');
    await openCreateDialog(page);
    await createDialog(page).getByRole('button', { name: 'Tags', exact: true }).click();
    for (const title of titles) await tagOption(page, title).click();
    await tagPicker(page).getByRole('button', { name: 'Done' }).click();
    await expect(tagPicker(page)).toBeHidden();

    const chip = createDialog(page).getByRole('button', { name: /^Date/ });
    // Its left side scrolled off.
    await chip.evaluate((element) => {
      const row = element.closest('.scroll-x') as HTMLElement;
      row.scrollLeft +=
        element.getBoundingClientRect().left - row.getBoundingClientRect().left + 30;
    });
    await expect(chip).not.toBeInViewport({ ratio: 0.9 });
    const box = await chip.boundingBox();
    if (box === null) throw new Error('no chip');
    await page.mouse.click(box.x + box.width - 10, box.y + box.height / 2);
    await expect(page.locator('.date-picker')).toBeVisible();
    await page.keyboard.press('Escape');

    await expect(page.locator('.date-picker')).toBeHidden();
    await expect(chip.or(chip.locator(':focus')).and(page.locator(':focus'))).toHaveCount(1);
    await expect(chip).toBeInViewport({ ratio: 0.99 });
  });

  test("the browser's back button saves the ticks", async ({ page, signUpByRequest }) => {
    await signUpByRequest(page, 'picker-phone-back');
    await createTag(page, 'Errands');
    await page.goto('/presets/inbox/list');
    await addTask(page, 'Buy milk');
    await openTask(page, 'Buy milk');
    await taskDialog(page).getByRole('button', { name: 'Tags', exact: true }).click();
    await tagOption(page, 'Errands').click();

    await page.goBack();

    await expect(tagPicker(page)).toBeHidden();
    await expect(rowTags(page, 'Buy milk')).toHaveText('Errands');
  });

  test('unticking the tag whose chip opened the picker moves focus to the next', async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'picker-phone-focus');
    await createTag(page, 'Errands');
    await createTag(page, 'Phone');
    await page.goto('/presets/inbox/list');
    await addTask(page, 'Buy milk');
    await openTask(page, 'Buy milk');
    const add = taskDialog(page).getByRole('button', { name: 'Tags', exact: true });
    await add.click();
    for (const title of ['Errands', 'Phone']) await tagOption(page, title).click();
    await tagPicker(page).getByRole('button', { name: 'Done' }).click();
    const chip = (title: string) =>
      taskDialog(page).getByRole('button', { name: `Tags: ${title}`, exact: true });

    for (const [title, focused] of [
      ['Errands', chip('Phone')],
      ['Phone', add],
    ] as const) {
      await chip(title).click();
      await tagOption(page, title).click();
      await page.keyboard.press('Escape');
      await expect(tagPicker(page)).toBeHidden();
      await expect(focused).toBeFocused();
    }
  });
});
