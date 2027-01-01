import {
  acceptInvitation,
  activity,
  activityEntries,
  addTask,
  addTaskOnServer,
  createListOnServer,
  expect,
  homeUrl,
  invite,
  showChanges,
  test,
  waitForNotice,
} from './fixtures.ts';

// The sharing dialog and invitations page beyond the scenarios (see sharing.acceptance.test.ts).
test.describe('sharing pages', () => {
  test('leaving a shared list removes it, and the owner sees nobody left', async ({
    browser,
    page,
    signUpByRequest,
  }) => {
    const bobContext = await browser.newContext();
    const bob = await bobContext.newPage();
    await signUpByRequest(bob, 'leave-bob');
    await signUpByRequest(page, 'leave-alice');
    await createListOnServer(page, 'House');
    await addTaskOnServer(page, 'Paint fence');
    await invite(page, 'leave-bob', 'Editor');
    await acceptInvitation(bob, 'leave-alice');

    await bob.getByRole('button', { name: 'Share' }).click();
    await bob.getByRole('dialog', { name: 'Share' }).getByRole('button', { name: 'Leave' }).click();

    await expect(bob).toHaveURL(homeUrl);
    await expect(bob.getByRole('heading', { name: 'Today' })).toBeVisible();
    await expect(bob.getByRole('link', { name: 'House' })).toHaveCount(0);
    await expect(bob.getByRole('link', { name: 'Paint fence', exact: true })).toHaveCount(0);
    // Leaving is made on the server once its Undo notice has gone by itself.
    await waitForNotice(bob);

    await page.getByRole('button', { name: 'Share' }).click();
    await expect(
      page
        .getByRole('dialog', { name: 'Share' })
        .getByRole('region', { name: 'People with access' }),
    ).toContainText('Nobody else has access.');
    await bobContext.close();
  });

  test("a task's history names who made each change", async ({
    browser,
    page,
    signUpByRequest,
  }) => {
    const bobContext = await browser.newContext();
    const bob = await bobContext.newPage();
    await signUpByRequest(bob, 'history-bob');
    await signUpByRequest(page, 'history-alice', { givenName: 'Alice', familyName: 'Smith' });
    await createListOnServer(page, 'House');
    await addTask(page, 'Paint fence');
    await invite(page, 'history-bob', 'Editor');
    await acceptInvitation(bob, 'history-alice');

    await bob.getByRole('link', { name: 'Paint fence', exact: true }).click();
    const title = bob.getByRole('textbox', { name: 'Title' });
    await title.fill('Paint the fence');
    await title.press('Enter');

    // The short label, without the username.
    await showChanges(bob);
    await expect(activityEntries(bob).filter({ hasText: 'Created the task' })).toContainText(
      'Alice Smith',
    );
    await expect(activity(bob)).not.toContainText('history-alice');
    await expect(activityEntries(bob).filter({ hasText: 'Renamed it' })).toContainText('You · ');
    await bobContext.close();
  });
});
