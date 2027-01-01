import {
  addLink,
  addTask,
  closeTask,
  expect,
  openTask,
  shareTask,
  taskDialog,
  test,
  waitForApplied,
} from './fixtures.ts';

test.describe('Link tasks', () => {
  test('Removing a link while it is merged keeps the existing one', async ({
    browser,
    page,
    signUp,
  }) => {
    test.setTimeout(60_000);
    const { bob } = await shareTask(browser, page, signUp, 'merged-link');
    for (const of of [page, bob]) await closeTask(of);
    await addTask(page, 'Buy paint');
    await waitForApplied(page);
    await openTask(page, 'Paint fence');
    await expect(bob.getByRole('link', { name: 'Buy paint', exact: true })).toBeVisible();
    await openTask(bob, 'Paint fence');
    const linked = (of: typeof page) =>
      taskDialog(of).getByRole('link', { name: 'Buy paint', exact: true });

    // Given "alice" and "bob" both make "Buy paint" a prerequisite of "Paint fence" while offline,
    for (const of of [page, bob]) await of.context().setOffline(true);
    for (const of of [page, bob]) {
      await addLink(of, 'Buy paint');
      await waitForApplied(of);
    }

    // and bob's link has synced (his next edit, now online, sends both)
    await bob.context().setOffline(false);
    await taskDialog(bob).getByRole('button', { name: 'More for Buy paint' }).click();
    await bob.getByRole('menuitem', { name: 'Edit reason' }).click();
    const editing = bob.getByRole('dialog', { name: 'Edit reason' });
    await editing.getByRole('textbox', { name: 'Reason' }).fill('For the colour');
    await editing.getByRole('button', { name: 'Save' }).click();
    await waitForApplied(bob);
    await expect(bob.getByRole('status', { name: 'Sync status' })).toContainText('Synced');

    // When "alice" removes their link while it is being merged into bob's: it syncs, and so is
    // merged, only once the removal is applied
    await taskDialog(page).getByRole('button', { name: 'More for Buy paint' }).click();
    await page.getByRole('menuitem', { name: 'Unlink' }).click();
    await page.context().setOffline(false);
    await waitForApplied(page);

    // Then "alice" sees a notice that the link already existed and wasn't removed
    await expect(
      page.getByRole('alert').filter({ hasText: 'That link already existed' }),
    ).toBeVisible({ timeout: 10_000 });
    // And bob's link stays, with its reason
    for (const of of [page, bob]) {
      await expect(linked(of)).toBeVisible();
      await expect(taskDialog(of).getByText('For the colour')).toBeVisible();
    }
    await bob.context().close();
  });
});
