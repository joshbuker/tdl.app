import type { Page } from '@playwright/test';
import {
  addLink,
  addTask,
  chooseForLink,
  closeTask,
  expect,
  expectTitle,
  linkCandidates,
  linkDialog,
  openNewTask,
  openTask,
  taskDialog,
  taskRow,
  test,
} from './fixtures.ts';

/** The rows of the open task's prerequisites. */
const prerequisites = (page: Page) =>
  taskDialog(page).getByRole('region', { name: 'Prerequisites' }).getByRole('listitem');

/** Types `title` to link it as a prerequisite of the open task, choosing `kind`; returns its match. */
async function matchFor(page: Page, title: string, kind: 'Required' | 'Preferred') {
  await taskDialog(page).getByRole('button', { name: 'Add prerequisite' }).click();
  const dialog = linkDialog(page);
  await dialog.getByRole('radio', { name: kind }).click();
  await dialog.getByRole('textbox', { name: 'Task name' }).fill(title);
  return linkCandidates(dialog).getByRole('button', { name: new RegExp(`^${title}\\b`) });
}

test.describe('Soft dependencies', () => {
  test("Soft prerequisite doesn't block", async ({ page, signUp }) => {
    await signUp(page, 'soft-no-block');
    // Given "Buy paint" is a soft prerequisite of "Paint fence", both incomplete
    await addTask(page, 'Buy paint');
    await openNewTask(page, 'Paint fence');
    await addLink(page, 'Buy paint', 'prerequisite', 'Preferred');
    await expect(prerequisites(page)).toContainText('Preferred');
    await closeTask(page);
    // Then "Paint fence" is next up
    await expect(taskRow(page, 'Paint fence')).toContainText('Next up');
  });

  test("Soft links can't create cycles", async ({ page, signUp }) => {
    await signUp(page, 'soft-cycle');
    // Given "A" is a hard prerequisite of "B"
    await addTask(page, 'A');
    await openNewTask(page, 'B');
    await addLink(page, 'A');
    await closeTask(page);
    // When the user adds "B" as a soft prerequisite of "A"
    await openTask(page, 'A');
    const match = await matchFor(page, 'B', 'Preferred');
    // Then the link is rejected with a message explaining it would create a cycle
    await expect(match).toHaveAccessibleName("B, can't be linked: Would make a loop");
    await expect(match).toBeDisabled();
  });

  test('Redundancy ignores hard and soft', async ({ page, signUp }) => {
    await signUp(page, 'soft-redundant');
    // Given "A" soft before "B", and "B" soft before "C"
    for (const title of ['A', 'B', 'C']) await addTask(page, title);
    await openTask(page, 'B');
    await addLink(page, 'A', 'prerequisite', 'Preferred');
    await addLink(page, 'C', 'postrequisite', 'Preferred');
    await closeTask(page);
    // When the user adds "A" as a hard prerequisite of "C"
    await openTask(page, 'C');
    const match = await matchFor(page, 'A', 'Required');
    // Then the link is rejected as redundant
    await expect(match).toHaveAccessibleName(
      "A, can't be linked: Already comes before it through other tasks",
    );
    await expect(match).toBeDisabled();
    await page.keyboard.press('Escape');
    // And the user can instead remove the soft links or make them hard
    await chooseForLink(page, 'B', 'Make required');
    await expect(prerequisites(page)).not.toContainText('Preferred');
    await chooseForLink(page, 'B', 'Unlink');
    await expect(prerequisites(page)).toHaveCount(0);
    await addLink(page, 'A');
    await expect(prerequisites(page).getByRole('link', { name: 'A', exact: true })).toBeVisible();
  });

  test('Soft prerequisites are hinted', async ({ page, signUp }) => {
    await signUp(page, 'soft-hint');
    // Given "Buy paint" and "Borrow ladder" are soft prerequisites of "Paint fence", all incomplete
    await addTask(page, 'Buy paint');
    await addTask(page, 'Borrow ladder');
    await openNewTask(page, 'Paint fence');
    await addLink(page, 'Buy paint', 'prerequisite', 'Preferred');
    await addLink(page, 'Borrow ladder', 'prerequisite', 'Preferred');
    await closeTask(page);
    // When the user looks at "Paint fence" in a list
    // Then it shows "ideally after" the first of them, and that there is 1 more
    await expect(taskRow(page, 'Paint fence')).toContainText(/Ideally after Borrow ladder\s*\+1/);
  });

  test('Switch a link to soft', async ({ page, signUp }) => {
    await signUp(page, 'soft-switch');
    // Given "Buy paint" is a hard prerequisite of "Paint fence"
    await addTask(page, 'Buy paint');
    await openNewTask(page, 'Paint fence');
    await addLink(page, 'Buy paint');
    await expect(taskDialog(page).getByText('1 open prerequisite')).toBeVisible();
    // When the user makes the link soft
    await chooseForLink(page, 'Buy paint', 'Make preferred');
    await expect(prerequisites(page)).toContainText('Preferred');
    // Then "Paint fence" is next up
    await closeTask(page);
    await expect(taskRow(page, 'Paint fence')).toContainText('Next up');
  });

  test('Choose preferred when adding a link', async ({ page, signUp }) => {
    await signUp(page, 'soft-create');
    // Given the task "Paint fence"
    await openNewTask(page, 'Paint fence');
    // When the user creates a prerequisite "Buy paint" for it and chooses Preferred
    await taskDialog(page).getByRole('button', { name: 'Add prerequisite' }).click();
    const dialog = linkDialog(page);
    await dialog.getByRole('radio', { name: 'Preferred' }).click();
    const name = dialog.getByRole('textbox', { name: 'Task name' });
    await name.fill('Buy paint');
    await name.press('Enter');
    await expectTitle(name, '');
    await page.keyboard.press('Escape');
    // Then "Buy paint" is a soft prerequisite of "Paint fence", and "Paint fence" is next up
    await expect(prerequisites(page)).toContainText('Buy paint');
    await expect(prerequisites(page)).toContainText('Preferred');
    await closeTask(page);
    await expect(taskRow(page, 'Paint fence')).toContainText('Next up');
  });
});
