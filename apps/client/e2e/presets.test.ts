import { acceptInvitation, addTask, createList, expect, invite, test } from './fixtures.ts';

// Preset pages beyond the scenarios (see presets.acceptance.test.ts).
test.describe('preset pages', () => {
  test('a preset remembers its page', async ({ page, signUp }) => {
    await signUp(page, 'presets-remember');
    await page
      .getByRole('navigation', { name: 'Page' })
      .getByRole('link', { name: 'Calendar' })
      .click();
    await expect(page).toHaveURL('/presets/inbox/calendar');

    // A preset opens on the page it last used.
    const inbox = page
      .getByRole('navigation', { name: 'Navigation' })
      .getByRole('link', { name: 'Inbox' });
    // The page is remembered a moment after the address changes.
    await expect(inbox).toHaveAttribute('href', '/presets/inbox/calendar');
    await page.goto('/presets/today/list');
    await inbox.click();
    await expect(page).toHaveURL('/presets/inbox/calendar');
    await expect(page.getByText("Calendar isn't built yet. Plan 14 builds it.")).toBeVisible();
  });

  test("an address that names no preset or page isn't found", async ({ page, signUp }) => {
    await signUp(page, 'presets-unknown');
    for (const path of ['/presets/someday/list', '/presets/inbox/board']) {
      await page.goto(path);
      await expect(page.getByRole('alert')).toHaveText("This doesn't exist, or you can't see it.");
    }
  });

  test("a shared list's header says who shares it", async ({ browser, page, signUp }) => {
    const bobContext = await browser.newContext();
    const bob = await bobContext.newPage();
    await signUp(bob, 'presets-shared-bob');
    await signUp(page, 'presets-shared-alice', { givenName: 'Alice', familyName: 'Smith' });
    await createList(page, 'House');
    await expect(page.getByText('Shared by')).toHaveCount(0);
    await invite(page, 'presets-shared-bob', 'Viewer');
    await acceptInvitation(bob, 'presets-shared-alice');

    await expect(bob.getByRole('heading', { name: 'House', level: 1 })).toBeVisible();
    // The short label: no username in the header.
    await expect(bob.getByText('Shared by Alice Smith', { exact: true })).toBeVisible();
    await bobContext.close();
  });

  test('an empty Inbox says what belongs there, ready for a new task', async ({ page, signUp }) => {
    await signUp(page, 'presets-empty');
    await expect(
      page.getByText('Your Inbox is empty. New tasks land here until you sort them into lists.'),
    ).toBeVisible();
    const addButton = page.getByRole('main').getByRole('button', { name: 'Add task', exact: true });
    await expect(addButton).toBeFocused();

    // Moving to another empty preset focuses it again.
    await createList(page, 'House');
    await expect(page.getByText('This list has no tasks yet.')).toBeVisible();
    await expect(addButton).toBeFocused();

    // It opens the create dialog for that list (its chip shows once a title is typed).
    await addButton.click();
    const dialog = page.getByRole('dialog', { name: 'New task' });
    await dialog.getByRole('textbox', { name: 'Task name' }).fill('Fix gate');
    await expect(dialog.getByRole('button', { name: 'List: House' })).toBeVisible();
  });

  test('completed tasks are hidden, saying how many, and Show them does', async ({
    page,
    signUp,
  }) => {
    await signUp(page, 'presets-filtered');
    await addTask(page, 'Buy milk');
    await page.getByRole('checkbox', { name: 'Complete Buy milk' }).click();

    await expect(page.getByRole('link', { name: 'Buy milk', exact: true })).toHaveCount(0);
    await expect(
      page.getByRole('status').filter({ hasText: '1 task here is hidden.' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'More', exact: true }).click();
    const showCompleted = page.getByRole('menuitemcheckbox', { name: 'Show completed tasks' });
    await expect(showCompleted).toHaveAttribute('aria-checked', 'false');
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Show them' }).click();
    await expect(page.getByRole('checkbox', { name: 'Complete Buy milk' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect(showCompleted).toHaveAttribute('aria-checked', 'true');
    // Hiding them again hides "Buy milk" again.
    await showCompleted.click();
    await expect(showCompleted).toHaveAttribute('aria-checked', 'false');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('link', { name: 'Buy milk', exact: true })).toHaveCount(0);
  });
});
