import {
  closeTask,
  defaultListUrl,
  expect,
  openNewTask,
  setTaskFields,
  test,
  untilOnServer,
} from './fixtures.ts';

// Devices without a built-in Temporal get the polyfill at boot (Temporal-with-polyfill decision).
test('The app runs without a built-in Temporal', async ({
  page,
  signUpByRequest,
  contentChanges,
}) => {
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  await page.addInitScript(() => {
    delete (globalThis as { Temporal?: unknown }).Temporal;
  });

  await signUpByRequest(page, 'polyfill');

  await expect(page).toHaveURL(defaultListUrl);
  await expect(page.getByRole('heading', { name: 'Inbox', level: 1 })).toBeVisible();

  // Dated tasks, read and shown on Today and Upcoming with the polyfill.
  const late = await openNewTask(page, 'File taxes');
  await closeTask(page);
  const later = await openNewTask(page, 'Book holiday');
  await closeTask(page);
  await untilOnServer(contentChanges, late);
  await untilOnServer(contentChanges, later);
  await setTaskFields(page, late, { deadline: '2020-03-01' });
  await setTaskFields(page, later, { schedule: '2099-06-01T15:00+00:00[UTC]', duration: 'PT2H' });

  await page.goto('/presets/today/list');
  const today = page.getByRole('main');
  await expect(today.getByRole('link', { name: 'File taxes' })).toBeVisible();
  await expect(today.getByText('Overdue')).toBeVisible();

  await page.goto('/presets/upcoming/list');
  const upcoming = page.getByRole('main');
  await expect(upcoming.getByRole('link', { name: 'Book holiday' })).toBeVisible();
  await expect(upcoming.getByRole('heading', { level: 2 })).toBeVisible();

  expect(errors).toEqual([]);
});
