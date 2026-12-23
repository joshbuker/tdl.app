import type { Page } from '@playwright/test';
import {
  addLink,
  addTask,
  closeTask,
  expect,
  openNewTask,
  showCompleted,
  test,
  undoNotice,
} from './fixtures.ts';

/** "A" as an incomplete prerequisite of "B", on the page. */
async function aBeforeB(page: Page): Promise<void> {
  await addTask(page, 'A');
  await openNewTask(page, 'B');
  await addLink(page, 'A');
  await closeTask(page);
}

const row = (page: Page, title: string) =>
  page.getByRole('main').getByRole('link', { name: title, exact: true });
const checkbox = (page: Page, title: string) =>
  page.getByRole('main').getByRole('checkbox', { name: `Complete ${title}` });

/** Completes "B" and, when warned, completes "A" too. */
async function completeBWithA(page: Page): Promise<void> {
  await checkbox(page, 'B').click();
  const warning = page.getByRole('dialog', { name: '“B” has 1 open prerequisite' });
  await warning.getByRole('button', { name: 'Complete it too' }).click();
  await expect(warning).toBeHidden();
  await expect(undoNotice(page)).toContainText('Completed “B” and 1 prerequisite');
}

test.describe('Complete a task', () => {
  test('Complete a blocked task', async ({ page, signUp }) => {
    await signUp(page, 'complete-blocked');
    // Given "A" is an incomplete prerequisite of "B"
    await aBeforeB(page);

    // When the user completes "B"
    await checkbox(page, 'B').click();

    // Then the user is warned that "A" is not done
    const warning = page.getByRole('dialog', { name: '“B” has 1 open prerequisite' });
    await expect(warning).toBeVisible();
    await expect(warning.getByRole('checkbox', { name: 'A' })).toHaveAttribute(
      'aria-checked',
      'true',
    );

    // And can choose to complete "B" anyway
    await warning.getByRole('button', { name: 'Complete “B”' }).click();
    await expect(warning).toBeHidden();
    await expect(undoNotice(page)).toContainText('Completed “B”');
    await showCompleted(page);
    await expect(checkbox(page, 'B')).toHaveAttribute('aria-checked', 'true');
    await expect(checkbox(page, 'A')).toHaveAttribute('aria-checked', 'false');
  });

  test('Completed tasks are hidden but kept', async ({ page, signUp }) => {
    await signUp(page, 'complete-hidden');
    // Given the user completed "Buy milk"
    await addTask(page, 'Buy milk');
    await addTask(page, 'Buy eggs');
    await checkbox(page, 'Buy milk').click();

    // Then "Buy milk" is not shown by default
    await expect(row(page, 'Buy milk')).toHaveCount(0);
    await expect(row(page, 'Buy eggs')).toBeVisible();

    // And it is shown, with its completion time, when the user filters for completed tasks
    await showCompleted(page);
    await expect(checkbox(page, 'Buy milk')).toHaveAttribute('aria-checked', 'true');
    // The only completed task, so the only completion time.
    await expect(
      page.getByRole('main').getByText(/^Completed [A-Z][a-z]{2} \d{1,2}, \d{4}, \d{1,2}:\d{2}/),
    ).toHaveCount(1);
  });

  test('Complete prerequisites at the same time', async ({ page, signUp }) => {
    await signUp(page, 'complete-together');
    // Given "A" is an incomplete prerequisite of "B"
    await aBeforeB(page);

    // When the user completes "B" and, when warned, chooses to complete "A" too
    await completeBWithA(page);

    // Then "A" and "B" are both completed
    await showCompleted(page);
    await expect(checkbox(page, 'A')).toHaveAttribute('aria-checked', 'true');
    await expect(checkbox(page, 'B')).toHaveAttribute('aria-checked', 'true');
  });

  test('Undo reverts prerequisites completed with it', async ({ page, signUp }) => {
    await signUp(page, 'complete-together-undo');
    // Given "A" is an incomplete prerequisite of "B"
    await aBeforeB(page);

    // When the user completes "B", chooses to complete "A" too, and then chooses Undo
    await completeBWithA(page);
    await expect(row(page, 'A')).toHaveCount(0);
    await undoNotice(page).getByRole('button', { name: 'Undo' }).click();

    // Then "A" and "B" are both incomplete again
    await expect(checkbox(page, 'A')).toHaveAttribute('aria-checked', 'false');
    await expect(checkbox(page, 'B')).toHaveAttribute('aria-checked', 'false');
  });
});
