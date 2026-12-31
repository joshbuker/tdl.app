import type { Page } from '@playwright/test';
import {
  activity,
  activityEntries,
  addTask,
  closeTask,
  createList,
  createTag,
  expect,
  expectTitle,
  openTagPicker,
  openTask,
  rowTags,
  shareTask,
  showChanges,
  tagOption,
  tagPicker,
  tagSearch,
  taskDialog,
  test,
  toggleTags,
  undoNotice,
  waitForApplied,
} from './fixtures.ts';

const sidebarOf = (page: Page) => page.getByRole('navigation', { name: 'Navigation' });
const tagsOf = (page: Page) => sidebarOf(page).locator('[data-tag-id]').getByRole('link');

/** Chooses an item of a tag's ⋮ menu in the sidebar. */
async function chooseFor(page: Page, title: string, item: string): Promise<void> {
  await sidebarOf(page)
    .getByRole('button', { name: `More for ${title}` })
    .click();
  await page.getByRole('menuitem', { name: item, exact: true }).click();
}

test.describe('Tags', () => {
  test('Create a tag', async ({ page, signUp }) => {
    await signUp(page, 'tags-create');
    // When the user creates a tag "Phone"
    await createTag(page, 'Phone');

    // Then "Phone" appears among their tags, with a color
    await expect(tagsOf(page)).toHaveText(['Phone']);
    const color = await tagsOf(page)
      .locator('.q-icon')
      .evaluate((icon) => icon.style.color);
    expect(color).toMatch(/^rgb\(/);
  });

  test('Tag a task', async ({ page, signUp }) => {
    await signUp(page, 'tags-tag');
    // Given a tag @Errands, and the task "Buy milk"
    await createTag(page, 'Errands');
    await page.goto('/presets/inbox/list');
    await addTask(page, 'Buy milk');

    // When the user ticks @Errands in the picker on "Buy milk" and closes it
    await openTask(page, 'Buy milk');
    await openTagPicker(page);
    await tagOption(page, 'Errands').click();
    await expect(tagOption(page, 'Errands')).toBeChecked();
    await page.keyboard.press('Escape');
    await expect(tagPicker(page)).toBeHidden();

    // Then "Buy milk" is tagged @Errands
    await expect(taskDialog(page).getByRole('button', { name: 'Tags: Errands' })).toBeVisible();
    await expect(undoNotice(page)).toContainText('Changed the tags of “Buy milk”');
    await closeTask(page);
    await expect(rowTags(page, 'Buy milk')).toHaveText('Errands');
    await page.reload();
    await expect(rowTags(page, 'Buy milk')).toHaveText('Errands');
  });

  test('Create a tag while tagging a task', async ({ page, signUp }) => {
    await signUp(page, 'tags-create-tagging');
    // Given no tag is called "garden"
    await expect(tagsOf(page)).toHaveCount(0);
    await addTask(page, 'Mow lawn');

    // When the user types "garden" in the picker on "Mow lawn", chooses to create it and closes
    // the picker
    await openTask(page, 'Mow lawn');
    await openTagPicker(page);
    await tagSearch(page).fill('garden');
    await tagPicker(page).getByRole('button', { name: 'Create “garden”' }).click();
    await expect(tagOption(page, 'garden')).toBeChecked();
    await page.keyboard.press('Escape');
    await expect(tagPicker(page)).toBeHidden();

    // Then there is a tag @garden, and "Mow lawn" is tagged with it
    await expect(taskDialog(page).getByRole('button', { name: 'Tags: garden' })).toBeVisible();
    await closeTask(page);
    await expect(tagsOf(page)).toHaveAccessibleName('garden 1 next up');
    await tagsOf(page).click();
    await expect(page.getByRole('main').getByRole('link', { name: 'Mow lawn' })).toBeVisible();
  });

  test("A tag's page shows its tasks", async ({ page, signUp }) => {
    await signUp(page, 'tags-page');
    // Given "Buy milk" in "Groceries" and "Post letter" in "Inbox" are tagged @Errands, and
    // "Paint fence" is not
    await createTag(page, 'Errands');
    await page.goto('/presets/inbox/list');
    await addTask(page, 'Post letter');
    await toggleTags(page, 'Post letter', ['Errands']);
    await addTask(page, 'Paint fence');
    await createList(page, 'Groceries');
    await addTask(page, 'Buy milk');
    await toggleTags(page, 'Buy milk', ['Errands']);

    // When the user opens @Errands
    await tagsOf(page).filter({ hasText: 'Errands' }).click();

    // Then "Buy milk" and "Post letter" are shown, and "Paint fence" is not
    const main = page.getByRole('main');
    await expect(main.getByRole('link', { name: 'Buy milk', exact: true })).toBeVisible();
    await expect(main.getByRole('link', { name: 'Post letter', exact: true })).toBeVisible();
    await expect(main.getByRole('link')).toHaveCount(2);
    // Each names its list, as they span two, and the sidebar's count agrees.
    await expect(main.getByText('Groceries', { exact: true })).toBeVisible();
    await expect(tagsOf(page)).toHaveAccessibleName('Errands 2 next up');
  });

  test('Reorder tags', async ({ page, signUp }) => {
    // Given tags @Home then @Phone
    await signUp(page, 'tags-reorder');
    await createTag(page, 'Home');
    await createTag(page, 'Phone');
    await expect(tagsOf(page)).toHaveText(['Home', 'Phone']);

    // When the user moves @Phone above @Home (Move up: the way that doesn't need dragging)
    await chooseFor(page, 'Phone', 'Move up');

    // Then @Phone is shown first, and stays first once the change is applied
    await expect(tagsOf(page)).toHaveText(['Phone', 'Home']);
    await waitForApplied(page);
    await page.reload();
    await expect(tagsOf(page)).toHaveText(['Phone', 'Home']);
  });

  test('Undo deleting an unused tag', async ({ page, signUp }) => {
    // Given a tag @Someday that no task has
    await signUp(page, 'tags-undo-delete');
    await createTag(page, 'Someday');
    await waitForApplied(page);

    // When the user deletes it and chooses Undo
    await chooseFor(page, 'Someday', 'Delete');
    await expect(tagsOf(page)).toHaveCount(0);
    // It was open, so the app went to Today.
    await expect(page).toHaveURL('/presets/today/list');
    await expect(undoNotice(page)).toContainText('Deleted the tag “Someday”');
    await undoNotice(page).getByRole('button', { name: 'Undo' }).click();

    // Then @Someday is still among their tags
    await expect(tagsOf(page)).toHaveText(['Someday']);
    await page.reload();
    await expect(tagsOf(page)).toHaveText(['Someday']);
  });

  test('Deleting a tag that tasks use asks first', async ({ page, signUp }) => {
    await signUp(page, 'tags-delete-used');
    // Given "Buy milk" and "Post letter" are tagged @Errands
    const errands = await createTag(page, 'Errands');
    await page.goto('/presets/inbox/list');
    for (const title of ['Buy milk', 'Post letter']) {
      await addTask(page, title);
      await toggleTags(page, title, ['Errands']);
      await expect(rowTags(page, title)).toHaveText('Errands');
    }
    await expect(tagsOf(page)).toHaveAccessibleName('Errands 2 next up');

    // When the user deletes @Errands, on its own page
    await tagsOf(page).click();
    await expect(page).toHaveURL(`/presets/tag-${errands}/list`);
    await chooseFor(page, 'Errands', 'Delete');

    // Then they are told 2 tasks have it, and asked to confirm
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(
      "2 tasks have “Errands”. Deleting it removes it from all of them. This can't be undone.",
    );
    const cancel = dialog.getByRole('button', { name: 'Cancel' });
    await expect(cancel).toBeFocused();
    await cancel.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(tagsOf(page)).toHaveCount(1);

    // And once they confirm, the tag is gone and neither task is tagged with it
    await chooseFor(page, 'Errands', 'Delete');
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await expect(tagsOf(page)).toHaveCount(0);
    await expect(page).toHaveURL('/presets/today/list');
    await expect(undoNotice(page)).toHaveCount(0);
    await page.goto(`/presets/tag-${errands}/list`);
    await expect(page.getByRole('main')).toContainText("This doesn't exist, or you can't see it.");
    // The tasks themselves stay, with no tag left on either.
    await page.goto('/presets/inbox/list');
    for (const title of ['Buy milk', 'Post letter']) {
      await expect(page.getByRole('main').getByRole('link', { name: title })).toBeVisible();
      await expect(rowTags(page, title)).toHaveCount(0);
    }
    await expect(page.getByRole('main')).not.toContainText('Errands');
  });

  test('A deleted tag stays in history', async ({ page, signUp }) => {
    await signUp(page, 'tags-history');
    // Given "Buy milk" was tagged @Errands, and the user then deleted @Errands
    await createTag(page, 'Errands');
    await page.goto('/presets/inbox/list');
    await addTask(page, 'Buy milk');
    await toggleTags(page, 'Buy milk', ['Errands']);
    await expect(rowTags(page, 'Buy milk')).toHaveText('Errands');
    await chooseFor(page, 'Errands', 'Delete');
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await expect(tagsOf(page)).toHaveCount(0);

    // When the user looks at the history of "Buy milk"
    await openTask(page, 'Buy milk');
    await showChanges(page);

    // Then it shows that "Errands" was added, and removed because the tag was deleted
    await expect(activityEntries(page)).toHaveText([
      /Removed the tag “Errands”: the tag was deleted.*You/,
      /Added the tag “Errands”.*You/,
      /Created the task.*You/,
    ]);
  });

  test("Others don't see your tags on a shared task", async ({ browser, page, signUp }) => {
    // Given "alice" shared "Paint fence" with "bob"
    const { bob } = await shareTask(browser, page, signUp, 'picks-shared');

    // When "alice" tags it with her tag @Waiting-Bob
    await openTagPicker(page);
    await tagSearch(page).fill('Waiting-Bob');
    await tagSearch(page).press('Enter');
    await page.keyboard.press('Escape');
    await expect(taskDialog(page).getByRole('button', { name: 'Tags: Waiting-Bob' })).toBeVisible();
    await waitForApplied(page);
    // A later change that bob does get, so the tag would have reached him by then.
    const title = taskDialog(page).getByRole('textbox', { name: 'Title' });
    await title.fill('Paint the fence');
    await title.press('Enter');
    await waitForApplied(page);
    await expectTitle(taskDialog(bob).getByRole('textbox', { name: 'Title' }), 'Paint the fence', {
      timeout: 10_000,
    });

    // Then "bob" sees no tag on "Paint fence", and nothing about it in its history
    await expect(taskDialog(bob).getByRole('button', { name: 'Tags: not set' })).toBeVisible();
    await showChanges(bob);
    await expect(activityEntries(bob).first()).toContainText('Paint the fence');
    await expect(activity(bob)).not.toContainText(/Waiting-Bob|tag/i);
    await openTagPicker(bob);
    await expect(tagPicker(bob).getByRole('checkbox')).toHaveCount(0);
    await bob.keyboard.press('Escape');
    await expect(tagPicker(bob)).toBeHidden();
    await closeTask(bob);
    await expect(
      bob.getByRole('main').getByRole('link', { name: 'Paint the fence' }),
    ).toBeVisible();
    await expect(rowTags(bob, 'Paint the fence')).toHaveCount(0);
    await expect(tagsOf(bob)).toHaveCount(0);
    await expect(bob.locator('body')).not.toContainText('Waiting-Bob');
    // Alice does see it there.
    await closeTask(page);
    await expect(rowTags(page, 'Paint the fence')).toHaveText('Waiting-Bob');
    await bob.context().close();
  });
});
