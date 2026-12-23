import type { Page } from '@playwright/test';
import {
  addLink,
  addTask,
  closeTask,
  expect,
  openNewTask,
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
    await closeTask(page);
    await expect(checkbox(page, 'A')).toHaveAttribute('aria-checked', 'true');
    await expect(checkbox(page, 'B')).toHaveAttribute('aria-checked', 'true');
    await expect(checkbox(page, 'C')).toHaveAttribute('aria-checked', 'false');

    await undoNotice(page).getByRole('button', { name: 'Undo' }).click();
    await expect(checkbox(page, 'A')).toHaveAttribute('aria-checked', 'false');
    await expect(checkbox(page, 'B')).toHaveAttribute('aria-checked', 'false');
  });

  test('"Unlink them" removes the links and completes the task', async ({ page, signUp }) => {
    await signUp(page, 'complete-unlink');
    await blockedB(page);
    await closeTask(page);

    await checkbox(page, 'B').click();
    const warning = page.getByRole('dialog', { name: '“B” has 2 open prerequisites' });
    await warning.getByRole('button', { name: 'Unlink them' }).click();
    await expect(warning).toBeHidden();
    await expect(undoNotice(page)).toContainText('Completed “B” and unlinked 2 prerequisites');
    await expect(checkbox(page, 'B')).toHaveAttribute('aria-checked', 'true');
    await expect(checkbox(page, 'A')).toHaveAttribute('aria-checked', 'false');

    await page.getByRole('main').getByRole('link', { name: 'B', exact: true }).click();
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
    await expect(checkbox(page, 'B')).toHaveAttribute('aria-checked', 'true');

    await checkbox(page, 'B').click();
    await expect(checkbox(page, 'B')).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});
