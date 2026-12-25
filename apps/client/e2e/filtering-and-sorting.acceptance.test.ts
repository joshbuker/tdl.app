import {
  addTask,
  closeTask,
  expect,
  openNewTask,
  openTaskId,
  setTaskFields,
  test,
  untilOnServer,
} from './fixtures.ts';

test.use({ timezoneId: 'Europe/Paris' });

test.describe('Filtering and sorting', () => {
  test('Today shows tasks completed today', async ({ page, signUp, contentChanges }) => {
    // 14:00 Wednesday in Paris
    await page.clock.setFixedTime(new Date('2026-11-18T13:00:00Z'));
    await signUp(page, 'today-completed');
    // Given "Call plumber" was completed today and "Buy milk" was completed yesterday
    const completed = new Map([
      ['Call plumber', '2026-11-18T09:00:00Z'],
      ['Buy milk', '2026-11-17T09:00:00Z'],
    ]);
    for (const [title, completedAt] of completed) {
      await openNewTask(page, title);
      const id = openTaskId(page);
      await untilOnServer(contentChanges, id);
      await setTaskFields(page, id, { completedAt });
      await closeTask(page);
    }

    // When the user selects Today and shows completed tasks
    await page.goto('/presets/today/list');
    await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
    await page.getByRole('banner').getByRole('button', { name: 'More' }).click();
    await page.getByRole('menuitemcheckbox', { name: 'Show completed tasks' }).click();
    await page.keyboard.press('Escape');

    // Then "Call plumber" is shown, crossed out
    const plumber = page.getByRole('link', { name: 'Call plumber', exact: true });
    await expect(plumber).toBeVisible();
    await expect(plumber).toHaveClass(/text-strike/);
    // And "Buy milk" is not shown
    await expect(page.getByRole('link', { name: 'Buy milk', exact: true })).toHaveCount(0);
  });

  test("Today doesn't offer hiding tasks scheduled later", async ({ page, signUp }) => {
    await signUp(page, 'today-no-later');
    await addTask(page, 'Buy milk');

    // When the user selects Today
    await page.goto('/presets/today/list');
    await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();

    // Then the toggle for tasks scheduled later is not offered
    await page.getByRole('banner').getByRole('button', { name: 'More' }).click();
    await expect(
      page.getByRole('menuitemcheckbox', { name: 'Show completed tasks' }),
    ).toBeVisible();
    await expect(page.getByRole('menuitemcheckbox', { name: /scheduled later/i })).toHaveCount(0);
    await page.keyboard.press('Escape');

    // (while another page still offers it)
    await page.goto('/presets/inbox/list');
    await page.getByRole('banner').getByRole('button', { name: 'More' }).click();
    await expect(page.getByRole('menuitemcheckbox', { name: /scheduled later/i })).toBeVisible();
  });
});
