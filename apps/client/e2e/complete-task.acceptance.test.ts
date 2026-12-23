import { addLink, addTask, closeTask, expect, openNewTask, test, undoNotice } from './fixtures.ts';

test.describe('Complete a task', () => {
  test('Complete a blocked task', async ({ page, signUp }) => {
    await signUp(page, 'complete-blocked');
    // Given "A" is an incomplete prerequisite of "B"
    await addTask(page, 'A');
    await openNewTask(page, 'B');
    await addLink(page, 'A');
    await closeTask(page);

    // When the user completes "B"
    await page.getByRole('checkbox', { name: 'Complete B' }).click();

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
    await expect(page.getByRole('checkbox', { name: 'Complete B' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(page.getByRole('checkbox', { name: 'Complete A' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    await expect(undoNotice(page)).toContainText('Completed “B”');
  });
});
