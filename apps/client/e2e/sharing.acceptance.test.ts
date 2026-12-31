import {
  acceptInvitation,
  addTask,
  createList,
  homeUrl,
  expect,
  expectTitle,
  invite,
  notesView,
  taskDialog,
  test,
  undoNotice,
  waitForApplied,
} from './fixtures.ts';

test.describe('Sharing', () => {
  test("Viewer can't edit", async ({ browser, page, signUp }) => {
    // Given "bob" is a viewer of "House"
    const bobContext = await browser.newContext();
    const bob = await bobContext.newPage();
    await signUp(bob, 'viewer-bob');
    await signUp(page, 'viewer-alice');
    await createList(page, 'House');
    await addTask(page, 'Paint fence');
    await invite(page, 'viewer-bob', 'Viewer');

    // The count is asked for when a page opens.
    await bob.reload();
    await expect(bob.getByRole('link', { name: 'Invitations' })).toContainText('1');
    await acceptInvitation(bob, 'viewer-alice');
    await expect(bob.getByRole('heading', { name: 'House' })).toBeVisible();
    await expect(bob.getByRole('link', { name: 'Paint fence', exact: true })).toBeVisible();

    // When he tries to complete a task in "House", then he can't: nothing offers it
    await expect(bob.getByRole('checkbox', { name: 'Complete Paint fence' })).toHaveCount(0);
    await expect(bob.getByRole('button', { name: 'Add task', exact: true })).toHaveCount(0);
    await bob.getByRole('link', { name: 'Paint fence', exact: true }).click();
    await expectTitle(bob.getByRole('textbox', { name: 'Title' }), 'Paint fence');
    await expect(bob.getByRole('textbox', { name: 'Title' })).toHaveAttribute('aria-readonly');
    // Notes show only formatted, with no way to edit them.
    await expect(notesView(bob)).toBeVisible();
    await expect(bob.getByRole('textbox', { name: 'Notes' })).toHaveCount(0);
    await expect(bob.getByRole('button', { name: 'Edit notes' })).toHaveCount(0);
    await expect(bob.getByRole('checkbox', { name: 'Completed' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await expect(bob.getByRole('button', { name: 'Add prerequisite' })).toHaveCount(0);

    // And alice still can
    await page.getByRole('checkbox', { name: 'Complete Paint fence' }).click();
    // Completed, so hidden, as completed tasks are by default.
    await expect(page.getByRole('link', { name: 'Paint fence', exact: true })).toHaveCount(0);
    await expect(undoNotice(page)).toContainText('Completed “Paint fence”');
    await bobContext.close();
  });

  test('Remove a collaborator', async ({ browser, page, signUp }) => {
    // Two users in two browsers, and two Undo notices to wait out: close to the default 30 s in a full run.
    test.slow();
    // Given "bob" is an editor of "House"
    const bobContext = await browser.newContext();
    const bob = await bobContext.newPage();
    await signUp(bob, 'remove-bob');
    await signUp(page, 'remove-alice');
    await createList(page, 'House');
    await addTask(page, 'Paint fence');
    await invite(page, 'remove-bob', 'Editor');
    await acceptInvitation(bob, 'remove-alice');
    await bob.getByRole('link', { name: 'Paint fence', exact: true }).click();
    const taskUrl = bob.url();
    await expect(bob.getByRole('textbox', { name: 'Title' })).not.toHaveAttribute('aria-readonly');

    // When "alice" removes him from "House"
    await page.getByRole('button', { name: 'Share' }).click();
    const dialog = page.getByRole('dialog', { name: 'Share' });
    const people = dialog.getByRole('region', { name: 'People with access' });
    await expect(people).toContainText('Editor');
    await people.getByRole('button', { name: 'Remove the Editor' }).click();
    await expect(people).toContainText('Nobody else has access.');
    // The removal is made once its Undo notice has gone.
    await waitForApplied(page);

    // Then he no longer sees "House" or its tasks
    await expect(taskDialog(bob).getByRole('alert')).toHaveText(
      "This doesn't exist, or you can't see it.",
    );
    await expect(bob.getByRole('link', { name: 'House' })).toHaveCount(0);
    await bob.goto('/');
    await expect(bob).toHaveURL(homeUrl);
    await expect(bob.getByRole('heading', { name: 'Today' })).toBeVisible();
    await expect(bob.getByRole('link', { name: 'Paint fence', exact: true })).toHaveCount(0);

    // And edits he makes to its tasks afterwards are refused: there is nothing left to edit
    await bob.goto(taskUrl);
    await expect(taskDialog(bob).getByRole('alert')).toHaveText(
      "This doesn't exist, or you can't see it.",
    );
    await expect(bob.getByRole('textbox', { name: 'Title' })).toHaveCount(0);
    await bobContext.close();
  });

  test('Collaborators shown by name', async ({ browser, page, signUp }) => {
    // Given "bob", named "Bob Jones", has access to the list "Home"
    const bobContext = await browser.newContext();
    const bob = await bobContext.newPage();
    await signUp(bob, 'names-bob', { givenName: 'Bob', familyName: 'Jones' });
    await signUp(page, 'names-alice');
    await createList(page, 'Home');
    await invite(page, 'names-bob', 'Viewer');
    await acceptInvitation(bob, 'names-alice');

    // When "alice" opens the sharing for "Home"
    await page.getByRole('button', { name: 'Share' }).click();
    const people = page
      .getByRole('dialog', { name: 'Share' })
      .getByRole('region', { name: 'People with access' });

    // Then "Bob Jones (@bob)" is listed
    await expect(people).toContainText('Bob Jones (@names-bob)');
    await bobContext.close();
  });
});
