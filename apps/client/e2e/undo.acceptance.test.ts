import type { Page } from '@playwright/test';
import {
  addTask,
  createList,
  expect,
  expectTitle,
  openNewTask,
  shareTask,
  taskDialog,
  test,
  undoNotice,
  useFastNotices,
  waitForApplied,
} from './fixtures.ts';

/** The ID of a task on the page, from its link. */
async function taskIdOf(page: Page, title: string): Promise<string> {
  const href = await page.getByRole('link', { name: title, exact: true }).getAttribute('href');
  // The row's link opens the task's dialog over the page: `?task=<id>`.
  return new URL(href ?? '', page.url()).searchParams.get('task') ?? '';
}

const completedChanges = (changes: unknown[]): unknown[] =>
  changes.filter(
    (change) =>
      (change as { field: string }).field === 'completedAt' &&
      (change as { value: unknown }).value !== null,
  );

test.describe('Undo', () => {
  test('Dismissing the notice applies the change', async ({ browser, page, signUp }) => {
    // Given "alice" and "bob" share the list "Home"
    const { bob } = await shareTask(browser, page, signUp, 'undo-dismiss');

    // And "alice" renamed "Paint fence" to "Stain fence", and her Undo notice is showing
    const field = taskDialog(page).getByRole('textbox', { name: 'Title' });
    await field.fill('Stain fence');
    await field.press('Enter');
    const notice = undoNotice(page);
    await expect(notice).toBeVisible();

    // When she dismisses the notice
    await notice.getByRole('button', { name: 'Dismiss' }).click();

    // Then the notice is gone, and "bob" sees "Stain fence" without waiting for it to run out.
    // Checked side by side, so that both limits count from the press and end before the notice
    // would have (4.5 s).
    await Promise.all([
      expect(notice).toHaveCount(0, { timeout: 3000 }),
      expectTitle(taskDialog(bob).getByRole('textbox', { name: 'Title' }), 'Stain fence', {
        timeout: 3000,
      }),
    ]);
    await bob.context().close();
  });

  test('No Undo for typing', async ({ page, signUp, contentChanges }) => {
    await signUp(page, 'undo-typing');
    const taskId = await openNewTask(page, 'Paint fence');
    await waitForApplied(page);

    // When the user types new notes for "Paint fence"
    await page.getByRole('textbox', { name: 'Notes' }).fill('Use the blue paint');
    await expect
      .poll(async () => (await contentChanges(taskId)).map((c) => (c as { value: unknown }).value))
      .toContain('Use the blue paint');

    // Then no Undo notice is shown
    await expect(undoNotice(page)).toHaveCount(0);
  });

  test('Warned when closing with a held change', async ({ page, signUp }) => {
    // Given the user completed "Buy milk" in the web app and its Undo notice is showing
    await signUp(page, 'undo-close-warning');
    await addTask(page, 'Buy milk');
    await page.getByRole('checkbox', { name: 'Complete Buy milk' }).click();
    await expect(undoNotice(page)).toContainText('Completed “Buy milk”');

    // When they close the tab
    const dialogs: string[] = [];
    page.on('dialog', (dialog) => {
      dialogs.push(dialog.type());
      void dialog.accept();
    });
    await page.close({ runBeforeUnload: true });

    // Then they are warned that a change hasn't been applied yet
    await expect.poll(() => dialogs).toContain('beforeunload');
  });

  test('Undo with a shortcut', async ({ page, signUp }) => {
    // Given the Undo notice for completing "Buy milk" is showing
    await signUp(page, 'undo-shortcut');
    await addTask(page, 'Buy milk');
    const checkbox = page.getByRole('checkbox', { name: 'Complete Buy milk' });
    await checkbox.click();
    // Completed, so hidden, as completed tasks are by default.
    await expect(checkbox).toHaveCount(0);
    await expect(undoNotice(page)).toContainText('Completed “Buy milk”');

    // When the user presses the undo shortcut
    await page.keyboard.press('Control+z');

    // Then "Buy milk" is incomplete again
    await expect(checkbox).toHaveAttribute('aria-checked', 'false');
    await expect(undoNotice(page)).toHaveCount(0);
  });
});

test.describe('Personalization', () => {
  test('Notification duration', async ({ page, signUp, contentChanges }) => {
    // Given "alice" set the notification duration to Fast
    await signUp(page, 'notice-fast');
    await useFastNotices(page);
    await addTask(page, 'Buy milk');
    const taskId = await taskIdOf(page, 'Buy milk');

    // When she completes a task
    await page.getByRole('checkbox', { name: 'Complete Buy milk' }).click();
    const notice = undoNotice(page);
    await expect(notice).toContainText('Completed “Buy milk”');
    const shown = Date.now();

    // Then the Undo notice stays on screen for the Fast duration (1.5 s), and the change is then
    // applied: it reaches the server
    await expect(notice).toHaveCount(0, { timeout: 3000 });
    expect(Date.now() - shown).toBeGreaterThan(1000);
    await expect.poll(async () => completedChanges(await contentChanges(taskId))).toHaveLength(1);
  });

  test('Errors stay until dismissed', async ({ page, signUp }) => {
    // Given "alice" set the notification duration to Fast
    await signUp(page, 'notice-error');
    await useFastNotices(page);
    await createList(page, 'Home');

    // When an error notice is shown: inviting a username with no account fails once it's sent
    await page.getByRole('button', { name: 'Share' }).click();
    const dialog = page.getByRole('dialog', { name: 'Share' });
    await dialog.getByRole('textbox', { name: 'Username' }).fill('notice-error-nobody');
    await dialog.getByRole('button', { name: 'Invite' }).click();
    await dialog.getByRole('button', { name: 'Close' }).click();
    const error = page.getByRole('alert').filter({ hasText: 'No account with that username.' });
    await expect(error).toBeVisible({ timeout: 5000 });

    // Then it stays on screen until she dismisses it
    await page.waitForTimeout(3000);
    await expect(error).toBeVisible();
    await error.getByRole('button', { name: 'Dismiss' }).click();
    await expect(error).toHaveCount(0);
  });
});
