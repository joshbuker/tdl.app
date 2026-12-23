import { expect, openNewTask, test, waitForApplied } from './fixtures.ts';

// The list and task pages, beyond the spec's scenarios.

test('a refused link shows why, and next up follows the links', async ({ page, signUp }) => {
  await signUp(page, 'pages-links');
  const newTask = page.getByRole('textbox', { name: 'New task' });
  for (const title of ['A', 'B']) {
    await newTask.fill(title);
    await newTask.press('Enter');
    await expect(newTask).toHaveValue('');
  }
  const list = page.getByRole('main');
  await expect(list.getByRole('status')).toHaveCount(2);

  const addPrerequisite = async (title: string): Promise<void> => {
    await page.getByRole('button', { name: 'Add prerequisite' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('combobox', { name: 'Task' }).fill(title);
    await page.getByRole('option', { name: title, exact: true }).click();
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  };

  await page.getByRole('link', { name: 'B', exact: true }).click();
  await addPrerequisite('A');
  await expect(page.getByRole('dialog')).toBeHidden();

  await page
    .getByRole('region', { name: 'Prerequisites' })
    .getByRole('link', { name: 'A' })
    .click();
  await addPrerequisite('B');
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveText(
    'That link would make a loop.',
  );

  await page.goBack();
  await page.goBack();
  const rowOf = (title: string) =>
    list
      .getByRole('listitem')
      .filter({ has: page.getByRole('link', { name: title, exact: true }) });
  await expect(rowOf('A').getByRole('status')).toHaveText('Next up');
  await expect(rowOf('B').getByRole('status')).toHaveCount(0);
});

test('edits made just before leaving the task are saved', async ({ page, signUp }) => {
  await signUp(page, 'pages-notes');
  const newTask = page.getByRole('textbox', { name: 'New task' });
  for (const title of ['A', 'B']) {
    await newTask.fill(title);
    await newTask.press('Enter');
    await expect(newTask).toHaveValue('');
  }
  await page.getByRole('link', { name: 'B', exact: true }).click();
  await page.getByRole('button', { name: 'Add prerequisite' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', { name: 'Task' }).fill('A');
  await page.getByRole('option', { name: 'A', exact: true }).click();
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dialog).toBeHidden();

  const notes = page.getByRole('textbox', { name: 'Notes' });
  const title = page.getByRole('textbox', { name: 'Title' });
  // Switching to another task, well within the pause that saves notes.
  await notes.pressSequentially('Notes of B');
  await page
    .getByRole('region', { name: 'Prerequisites' })
    .getByRole('link', { name: 'A' })
    .click();
  await expect(title).toHaveValue('A');
  await expect(notes).toHaveValue('');

  // Leaving the task page.
  await notes.pressSequentially('Notes of A');
  await page.goBack();
  await expect(title).toHaveValue('B');
  await expect(notes).toHaveValue('Notes of B');
  await page.goBack();
  await page.getByRole('link', { name: 'A', exact: true }).click();
  await expect(notes).toHaveValue('Notes of A');

  // A title edited and left without leaving the field.
  await title.fill('A renamed');
  await page.goBack();
  await expect(page.getByRole('link', { name: 'A renamed', exact: true })).toBeVisible();
});

test('pages not opened since the app loaded open offline', async ({ context, page, signUp }) => {
  await signUp(page, 'pages-offline');
  await page.getByRole('textbox', { name: 'New task' }).fill('Paint fence');
  await page.getByRole('textbox', { name: 'New task' }).press('Enter');

  await context.setOffline(true);
  await page.getByRole('link', { name: 'Paint fence', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Paint fence');
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Devices' }).click();
  await expect(page).toHaveURL('/settings/account');
  await expect(page.getByRole('heading', { name: 'Devices' })).toBeVisible();
});

// A title saves only on Enter or leaving the field (a rename is one change, held for Undo), so a
// title still being typed at a reload is lost, as after a crash; notes save as they're typed.
test('notes typed just before a reload are kept', async ({ page, signUp }) => {
  await signUp(page, 'pages-reload');
  await openNewTask(page, 'Paint fence');
  // Nothing held: while a change is held, an edit is queued behind it, and one made just before a
  // reload doesn't reach storage in time (a known gap, reported with plan 1b's Task 3).
  await waitForApplied(page);
  const notes = page.getByRole('textbox', { name: 'Notes' });

  // The field isn't left, and the reload comes well within the pause that saves it.
  await notes.fill('Use oil paint');
  await page.reload();

  await expect(notes).toHaveValue('Use oil paint');
});
