import type { Page } from '@playwright/test';
import {
  addLink,
  addTask,
  closeTask,
  expect,
  openNewTask,
  openTask,
  showCompleted,
  taskDialog,
  test,
  undoNotice,
} from './fixtures.ts';

/** "A" and "C" as open prerequisites of "B", which is left open in task detail. */
async function blockedB(page: Page): Promise<void> {
  await addTask(page, 'A');
  await addTask(page, 'C');
  await openNewTask(page, 'B');
  await addLink(page, 'A');
  await addLink(page, 'C');
}

const checkbox = (page: Page, title: string) =>
  page.getByRole('main').getByRole('checkbox', { name: `Complete ${title}` });
const row = (page: Page, title: string) =>
  page.getByRole('main').getByRole('link', { name: title, exact: true });

test.describe('Completing a blocked task', () => {
  test('from task detail, "Complete them too" completes the ticked ones, and one Undo reverts all', async ({
    page,
    signUp,
  }) => {
    await signUp(page, 'complete-too');
    await blockedB(page);

    await taskDialog(page).getByRole('checkbox', { name: 'Completed' }).click();
    const warning = page.getByRole('dialog', { name: '“B” has 2 open prerequisites' });
    await warning.getByRole('checkbox', { name: 'C' }).click();
    await warning.getByRole('button', { name: 'Complete it too' }).click();
    await expect(warning).toBeHidden();
    await expect(undoNotice(page)).toContainText('Completed “B” and 1 prerequisite');
    await expect(taskDialog(page).getByRole('checkbox', { name: 'Completed' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await closeTask(page);
    // Completed tasks are hidden.
    await expect(row(page, 'A')).toHaveCount(0);
    await expect(row(page, 'B')).toHaveCount(0);
    await expect(checkbox(page, 'C')).toHaveAttribute('aria-checked', 'false');

    await undoNotice(page).getByRole('button', { name: 'Undo' }).click();
    await expect(checkbox(page, 'A')).toHaveAttribute('aria-checked', 'false');
    await expect(checkbox(page, 'B')).toHaveAttribute('aria-checked', 'false');
  });

  test('"Unlink them" removes the links and completes the task', async ({ page, signUp }) => {
    await signUp(page, 'complete-unlink');
    await blockedB(page);
    await closeTask(page);
    await showCompleted(page);

    await checkbox(page, 'B').click();
    const warning = page.getByRole('dialog', { name: '“B” has 2 open prerequisites' });
    await warning.getByRole('button', { name: 'Unlink them' }).click();
    await expect(warning).toBeHidden();
    await expect(undoNotice(page)).toContainText('Completed “B” and unlinked 2 prerequisites');
    await expect(checkbox(page, 'B')).toHaveAttribute('aria-checked', 'true');
    await expect(checkbox(page, 'A')).toHaveAttribute('aria-checked', 'false');

    await openTask(page, 'B');
    await expect(
      taskDialog(page).getByRole('region', { name: 'Prerequisites' }).getByRole('link'),
    ).toHaveCount(0);
  });

  test('Cancel completes nothing, and marking incomplete never warns', async ({ page, signUp }) => {
    await signUp(page, 'complete-cancel');
    await blockedB(page);
    await closeTask(page);

    await checkbox(page, 'B').click();
    const warning = page.getByRole('dialog', { name: '“B” has 2 open prerequisites' });
    await warning.getByRole('button', { name: 'Cancel' }).click();
    await expect(warning).toBeHidden();
    await expect(checkbox(page, 'B')).toHaveAttribute('aria-checked', 'false');
    await expect(undoNotice(page)).toHaveCount(0);

    // Unticking every prerequisite leaves only Cancel and completing the task alone.
    await checkbox(page, 'B').click();
    await warning.getByRole('checkbox', { name: 'A' }).click();
    await warning.getByRole('checkbox', { name: 'C' }).click();
    await expect(warning.getByRole('button', { name: 'Unlink them' })).toBeDisabled();
    await expect(warning.getByRole('button', { name: 'Complete them too' })).toBeDisabled();
    await warning.getByRole('button', { name: 'Complete “B”' }).click();
    await expect(warning).toBeHidden();
    await expect(row(page, 'B')).toHaveCount(0);

    // B is still blocked by A and C, and marking it incomplete doesn't warn.
    await showCompleted(page);
    await expect(checkbox(page, 'B')).toHaveAttribute('aria-checked', 'true');
    await checkbox(page, 'B').click();
    await expect(checkbox(page, 'B')).toHaveAttribute('aria-checked', 'false');
    await expect(undoNotice(page)).toContainText('Marked “B” incomplete');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});

test.describe('Focus when a completed row leaves the list', () => {
  test('moves to the next row, then the one before, then Show them', async ({ page, signUp }) => {
    await signUp(page, 'complete-focus');
    await addTask(page, 'A');
    await addTask(page, 'B');
    await addTask(page, 'C');

    await checkbox(page, 'B').focus();
    await page.keyboard.press('Space');
    await expect(row(page, 'B')).toHaveCount(0);
    await expect(checkbox(page, 'C')).toBeFocused();

    // C was the last row: the one before takes focus.
    await page.keyboard.press('Space');
    await expect(row(page, 'C')).toHaveCount(0);
    await expect(checkbox(page, 'A')).toBeFocused();

    // No row is left: the empty state's Show them takes focus.
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: 'Show them' })).toBeFocused();
  });

  test('moves on once the warning has closed', async ({ page, signUp }) => {
    await signUp(page, 'complete-focus-warning');
    await addTask(page, 'A');
    await openNewTask(page, 'B');
    await addLink(page, 'A');
    await closeTask(page);
    await addTask(page, 'C');

    await checkbox(page, 'B').focus();
    await page.keyboard.press('Space');
    const warning = page.getByRole('dialog', { name: '“B” has 1 open prerequisite' });
    await warning.getByRole('button', { name: 'Complete “B”' }).click();
    await expect(warning).toBeHidden();
    await expect(row(page, 'B')).toHaveCount(0);
    await expect(checkbox(page, 'C')).toBeFocused();
  });
});
