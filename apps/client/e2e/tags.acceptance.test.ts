import type { Page } from '@playwright/test';
import {
  addTask,
  closeTask,
  createList,
  createTag,
  expect,
  openTask,
  openTaskId,
  tagTask,
  test,
  undoNotice,
  untilOnServer,
  useFastNotices,
  waitForApplied,
} from './fixtures.ts';

const sidebarOf = (page: Page) => page.getByRole('navigation', { name: 'Navigation' });
const tagsOf = (page: Page) => sidebarOf(page).locator('[data-tag-id]').getByRole('link');

/** The ID of a task on the page. */
async function idOf(page: Page, title: string): Promise<string> {
  await openTask(page, title);
  const id = openTaskId(page);
  await closeTask(page);
  return id;
}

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

  test("A tag's page shows its tasks", async ({ page, signUp, contentChanges }) => {
    await signUp(page, 'tags-page');
    await useFastNotices(page);
    // Given "Buy milk" in "Groceries" and "Post letter" in "Inbox" are tagged @Errands, and
    // "Paint fence" is not
    await addTask(page, 'Post letter');
    const letter = await idOf(page, 'Post letter');
    await addTask(page, 'Paint fence');
    await createList(page, 'Groceries');
    await addTask(page, 'Buy milk');
    const milk = await idOf(page, 'Buy milk');
    const errands = await createTag(page, 'Errands');
    await untilOnServer(contentChanges, errands);
    await tagTask(page, letter, errands);
    await tagTask(page, milk, errands);

    // When the user opens @Errands
    await page.goto('/presets/inbox/list');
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

  test('Deleting a tag that tasks use asks first', async ({ page, signUp, contentChanges }) => {
    await signUp(page, 'tags-delete-used');
    await useFastNotices(page);
    // Given "Buy milk" and "Post letter" are tagged @Errands
    await addTask(page, 'Buy milk');
    const milk = await idOf(page, 'Buy milk');
    await addTask(page, 'Post letter');
    const letter = await idOf(page, 'Post letter');
    const errands = await createTag(page, 'Errands');
    await untilOnServer(contentChanges, errands);
    await tagTask(page, milk, errands);
    await tagTask(page, letter, errands);
    await expect(tagsOf(page)).toHaveAccessibleName('Errands 2 next up');

    // When the user deletes @Errands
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
    // The tasks themselves stay.
    await page.goto('/presets/inbox/list');
    for (const title of ['Buy milk', 'Post letter']) {
      await expect(page.getByRole('main').getByRole('link', { name: title })).toBeVisible();
    }
  });
});
