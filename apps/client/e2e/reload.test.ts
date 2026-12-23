import { expect, openNewTask, PASSWORD, test, untilOnServer } from './fixtures.ts';

// Reloading keeps unsynced changes: the new page reopens the device's database (once the old
// page's worker has let go of it) and syncs them once, after logging in again.
test('a change made after the session expired survives a reload, and syncs once', async ({
  page,
  signUp,
  expireSession,
  contentChanges,
}) => {
  await signUp(page, 'reload-expired');
  const taskId = await openNewTask(page, 'Paint fence');
  // The new task is held for Undo, then synced, before the session expires.
  await untilOnServer(contentChanges, taskId);

  await expireSession('reload-expired');
  const title = page.getByRole('textbox', { name: 'Title' });
  await title.fill('Paint the fence');
  await title.press('Enter');
  // The rename is pushed, and refused, once its Undo notice has gone.
  const dialog = page.getByRole('dialog', { name: 'Log in again' });
  await expect(dialog).toBeVisible({ timeout: 10_000 });

  await page.reload();
  await expect(title).toHaveValue('Paint the fence');
  const status = page.getByRole('status', { name: 'Sync status' });
  await expect(status).toContainText('1 change waiting');

  await expect(dialog).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Username or email' }).fill('reload-expired');
  await dialog.getByLabel('Password').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Log in' }).click();
  await expect(status).toContainText('Synced');
  await expect(status).not.toContainText('waiting');

  const renames = (await contentChanges(taskId)).filter(
    (change) => (change as { field: string }).field === 'title',
  );
  expect(
    renames.filter((change) => (change as { value: unknown }).value === 'Paint the fence'),
  ).toHaveLength(1);
});

// A task added just before a reload keeps its title, and the theme and background stay as chosen.
test('a new task, the theme and the background survive a reload', async ({ page, signUp }) => {
  // The device is light, so a dark page after the reload comes from the stored setting.
  await page.emulateMedia({ colorScheme: 'light' });
  await signUp(page, 'reload-appearance');
  await page.goto('/settings/appearance');
  for (const [name, value] of [
    ['Theme', 'Dark'],
    ['Background', 'Black'],
  ] as const) {
    const select = page.getByRole('combobox', { name, exact: true });
    await select.click();
    await page.getByRole('option', { name: value, exact: true }).click();
    await expect(select).toHaveValue(value);
  }
  await page.goto('/presets/inbox/list');
  const newTask = page.getByRole('textbox', { name: 'New task' });
  await newTask.fill('Paint fence');
  await newTask.press('Enter');
  await expect(page.getByRole('link', { name: 'Paint fence', exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('link', { name: 'Paint fence', exact: true })).toBeVisible();
  const body = page.locator('body');
  await expect(body).toHaveClass(/\bbody--dark\b/);
  await expect(body).toHaveCSS('background-color', 'rgb(0, 0, 0)');
});
