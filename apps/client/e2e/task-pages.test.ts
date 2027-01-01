import type { Locator } from '@playwright/test';
import {
  addLink,
  addTask,
  chooseForLink,
  closeTask,
  expect,
  expectTitle,
  linkCandidates,
  linkDialog,
  notesText,
  notesView,
  openNewTask,
  openTask,
  openTaskId,
  shareTask,
  taskDialog,
  test,
  undoNotice,
} from './fixtures.ts';

// The list page and task detail, beyond the spec's scenarios.

test('a refused link shows why, and next up follows the links', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'pages-links');
  await addTask(page, 'A');
  await addTask(page, 'B');
  const list = page.getByRole('main');
  await expect(list.getByRole('status')).toHaveCount(2);

  await openTask(page, 'B');
  await addLink(page, 'A');
  await taskDialog(page)
    .getByRole('region', { name: 'Prerequisites' })
    .getByRole('link', { name: 'A' })
    .click();
  await taskDialog(page).getByRole('button', { name: 'Add prerequisite' }).click();
  const adding = linkDialog(page);
  await adding.getByRole('textbox', { name: 'Task name' }).fill('B');
  await expect(
    linkCandidates(adding).getByRole('button', { name: "B, can't be linked: Would make a loop" }),
  ).toBeDisabled();
  await adding.getByRole('button', { name: 'Cancel' }).click();
  await expect(adding).toBeHidden();

  await taskDialog(page).getByRole('button', { name: 'Close' }).click();
  await expect(taskDialog(page)).toBeHidden();
  const rowOf = (title: string) =>
    list
      .getByRole('listitem')
      .filter({ has: page.getByRole('link', { name: title, exact: true }) });
  await expect(rowOf('A').getByRole('status')).toHaveText('Next up');
  await expect(rowOf('B').getByRole('status')).toHaveCount(0);
});

test("switching a link's kind, from either end, with one Undo even after a double click", async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'pages-link-kind');
  await addTask(page, 'Buy paint');
  await openNewTask(page, 'Paint fence');
  await addLink(page, 'Buy paint');
  const dialog = taskDialog(page);
  const badge = dialog.getByText('Preferred', { exact: true });
  await expect(dialog.getByText('1 open prerequisite')).toBeVisible();

  const more = dialog.getByRole('button', { name: 'More for Buy paint' });
  await more.click();
  await expect(page.getByRole('menuitem')).toHaveText([
    'Open',
    'Make preferred',
    'Edit reason',
    'Unlink',
  ]);
  await page.getByRole('menuitem', { name: 'Make preferred' }).dblclick();
  await expect(page.getByRole('menuitem')).toHaveCount(0);
  // Focus is back on it: Quasar puts it on an element inside.
  await expect(more.locator(':focus')).toHaveCount(1);
  await expect(badge).toBeVisible();
  await expect(dialog.getByText('Ideally after Buy paint')).toBeVisible();
  await expect(dialog.getByText('1 open prerequisite')).toHaveCount(0);
  await expect(undoNotice(page)).toContainText('Made the link preferred');
  await undoNotice(page).getByRole('button', { name: 'Undo' }).click();
  await expect(badge).toHaveCount(0);
  await expect(dialog.getByText('1 open prerequisite')).toBeVisible();

  // From the other end.
  await dialog.getByRole('link', { name: 'Buy paint', exact: true }).click();
  await chooseForLink(page, 'Paint fence', 'Make preferred');
  await expect(badge).toBeVisible();
  await expect(dialog.getByText(/^Ideally after/)).toHaveCount(0);
  await chooseForLink(page, 'Paint fence', 'Make required');
  await expect(badge).toHaveCount(0);
  await expect(undoNotice(page)).toContainText('Made the link required');
});

test("a viewer sees a link is preferred, but can't switch it", async ({
  browser,
  page,
  signUpByRequest,
}) => {
  test.setTimeout(60_000);
  const { bob } = await shareTask(browser, page, signUpByRequest, 'pages-kind-viewer', {
    role: 'Viewer',
  });
  await closeTask(page);
  await addTask(page, 'Buy paint');
  await openTask(page, 'Paint fence');
  await addLink(page, 'Buy paint', 'prerequisite', 'Preferred');

  const seen = taskDialog(bob);
  await expect(seen.getByText('Preferred', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(seen.getByText('Ideally after Buy paint')).toBeVisible();
  await seen.getByRole('button', { name: 'More for Buy paint' }).click();
  await expect(bob.getByRole('menuitem')).toHaveText(['Open']);
  await bob.context().close();
});

test("a linked task's menu: its reason, Edit reason, Unlink and Open", async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'pages-link-menu');
  await addTask(page, 'Buy paint');
  await openNewTask(page, 'Paint fence');
  await addLink(page, 'Buy paint');
  const dialog = taskDialog(page);
  const prerequisites = dialog.getByRole('region', { name: 'Prerequisites' });
  await expect(dialog.getByText('1 open prerequisite', { exact: true })).toBeVisible();
  await expect(dialog.getByText('0 of 1 done · 1 next up')).toBeVisible();
  await expect(prerequisites.getByText('Next up', { exact: true })).toBeVisible();

  const menu = (action: string) => async (): Promise<void> => {
    await prerequisites.getByRole('button', { name: 'More for Buy paint' }).click();
    await page.getByRole('menuitem', { name: action }).click();
  };
  const editReason = async (reason: string): Promise<void> => {
    await menu('Edit reason')();
    const editing = page.getByRole('dialog', { name: 'Edit reason' });
    await editing.getByRole('textbox', { name: 'Reason' }).fill(reason);
    await editing.getByRole('button', { name: 'Save' }).click();
    await expect(editing).toBeHidden();
  };

  // A held edit: shown at once, with Undo.
  await editReason('Need the right color first\nThe grey from last time');
  const reason = prerequisites.getByText('Need the right color first');
  await expect(reason).toBeVisible();
  // The typed line break shows as one (breaks: true).
  await expect(reason).toHaveText('Need the right color firstThe grey from last time');
  await expect(reason.locator('br')).toHaveCount(1);
  await expect(undoNotice(page)).toContainText('Changed the link’s reason');
  await undoNotice(page).getByRole('button', { name: 'Undo' }).click();
  await expect(reason).toHaveCount(0);

  await editReason('Need the right color first');
  await expect(reason).toBeVisible();

  await menu('Unlink')();
  await expect(prerequisites.getByRole('link', { name: 'Buy paint' })).toHaveCount(0);
  await expect(undoNotice(page)).toContainText('Removed the link');
  await undoNotice(page).getByRole('button', { name: 'Undo' }).click();
  await expect(prerequisites.getByRole('link', { name: 'Buy paint' })).toBeVisible();

  await menu('Open')();
  await expectTitle(dialog.getByRole('textbox', { name: 'Title' }), 'Buy paint');
  await expect(dialog.getByRole('button', { name: 'Back to Paint fence' })).toBeVisible();
});

test('a postrequisite added from task detail', async ({ page, signUpByRequest }) => {
  await signUpByRequest(page, 'pages-postrequisite');
  await addTask(page, 'B');
  await openNewTask(page, 'A');
  await addLink(page, 'B', 'postrequisite');
  await expect(
    taskDialog(page)
      .getByRole('region', { name: 'Postrequisites' })
      .getByRole('link', { name: 'B', exact: true }),
  ).toBeVisible();
});

test('edits made just before leaving the task are saved', async ({ page, signUpByRequest }) => {
  await signUpByRequest(page, 'pages-notes');
  await addTask(page, 'A');
  await openNewTask(page, 'B');
  await addLink(page, 'A');

  const dialog = taskDialog(page);
  const notes = dialog.getByRole('textbox', { name: 'Notes' });
  const title = dialog.getByRole('textbox', { name: 'Title' });
  // Switching to another task, well within the pause that saves notes.
  await notes.pressSequentially('Notes of B');
  await dialog
    .getByRole('region', { name: 'Prerequisites' })
    .getByRole('link', { name: 'A' })
    .click();
  await expectTitle(title, 'A');
  await expect(notes).toHaveValue('');

  // Going back to the task before.
  await notes.pressSequentially('Notes of A');
  await dialog.getByRole('button', { name: 'Back to B' }).click();
  await expectTitle(title, 'B');
  await expect(notesText(page)).toHaveText('Notes of B');

  // Closing the dialog.
  await dialog.getByRole('button', { name: 'Close' }).click();
  await openTask(page, 'A');
  await expect(notesText(page)).toHaveText('Notes of A');

  // A title edited and closed without leaving the field.
  await title.fill('A renamed');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('link', { name: 'A renamed', exact: true })).toBeVisible();
});

test('tasks not opened since the app loaded open offline', async ({
  context,
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'pages-offline');
  await addTask(page, 'Paint fence');

  await context.setOffline(true);
  await openTask(page, 'Paint fence');
  await closeTask(page);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Devices' }).click();
  await expect(page).toHaveURL('/settings/account');
  await expect(page.getByRole('heading', { name: 'Devices' })).toBeVisible();
});

// Neither field is left, and the reload comes well within the pause that saves the notes: the
// page going away saves both. The new task is still held for Undo, so this also covers edits made
// while a change is held being stored at once, not queued behind it.
test('a title and notes typed just before a reload are kept', async ({ page, signUpByRequest }) => {
  await signUpByRequest(page, 'pages-reload');
  await openNewTask(page, 'Paint fence');
  await expect(undoNotice(page)).toBeVisible();
  const title = taskDialog(page).getByRole('textbox', { name: 'Title' });
  const notes = taskDialog(page).getByRole('textbox', { name: 'Notes' });

  await notes.fill('Use oil paint');
  await title.fill('Paint the fence');
  await page.reload();

  await expectTitle(title, 'Paint the fence');
  await expect(notesText(page)).toHaveText('Use oil paint');
});

// Review Focus 4.
test('reloading two links deep opens the same task over the same page, and Back works', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'pages-reload-deep');
  await addTask(page, 'A');
  await addTask(page, 'B');
  await openNewTask(page, 'C');
  await addLink(page, 'B');
  const dialog = taskDialog(page);
  const title = dialog.getByRole('textbox', { name: 'Title' });
  const choose = async (name: string): Promise<void> => {
    await dialog
      .getByRole('region', { name: 'Prerequisites' })
      .getByRole('link', { name, exact: true })
      .click();
    await expectTitle(title, name);
  };
  await choose('B');
  await addLink(page, 'A');
  await choose('A');
  const deep = page.url();

  await page.reload();

  await expect(page).toHaveURL(deep);
  await expectTitle(title, 'A');
  await expect(page.getByRole('heading', { name: 'Inbox' })).toBeAttached();
  await dialog.getByRole('button', { name: 'Back to B' }).click();
  await expectTitle(title, 'B');
  await dialog.getByRole('button', { name: 'Back to C' }).click();
  await expectTitle(title, 'C');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/presets\/inbox\/list$/);
});

test("a task's link opens it over the page the app starts on", async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'pages-task-link');
  const taskId = await openNewTask(page, 'Paint fence');
  await taskDialog(page).getByRole('button', { name: 'Close' }).click();
  await page.getByRole('link', { name: 'All tasks' }).click();
  await expect(page).toHaveURL(/\/presets\/all\/list$/);

  await page.goto(`/tasks/${taskId}`);

  await expect(page).toHaveURL(`/presets/today/list?task=${taskId}`);
  await expectTitle(taskDialog(page).getByRole('textbox', { name: 'Title' }), 'Paint fence');
  expect(openTaskId(page)).toBe(taskId);
  await taskDialog(page).getByRole('button', { name: 'Close' }).click();
  await expect(taskDialog(page)).toBeHidden();
  await expect(page).toHaveURL('/presets/today/list');
});

test("Copy link copies the task's link", async ({ context, page, signUpByRequest }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await signUpByRequest(page, 'pages-copy-link');
  const taskId = await openNewTask(page, 'Paint fence');
  await taskDialog(page).getByRole('button', { name: 'Copy link' }).click();
  await expect(page.getByText('Link copied')).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(new URL(copied).pathname + new URL(copied).search).toBe(
    `/presets/today/list?task=${taskId}`,
  );
});

test('moving a task to another list from task detail', async ({ page, signUpByRequest }) => {
  await signUpByRequest(page, 'pages-move');
  await page.getByRole('button', { name: 'New list' }).click();
  const newList = page.getByRole('textbox', { name: 'New list' });
  await newList.fill('Work');
  await newList.press('Enter');
  await page.getByRole('link', { name: 'Inbox' }).click();
  await expect(page).toHaveURL(/\/presets\/inbox\/list$/);
  await openNewTask(page, 'Send invoice');

  await taskDialog(page).getByRole('button', { name: 'List: Inbox' }).click();
  await page.getByRole('menuitem', { name: 'Work' }).click();

  await expect(taskDialog(page).getByRole('button', { name: 'List: Work' })).toBeVisible();
  await expect(undoNotice(page)).toContainText('Moved “Send invoice” to Work');
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 800 } });

  test("task detail fills the screen, and the browser's back closes it from the first task", async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'pages-phone');
    await openNewTask(page, 'Paint fence');
    // Once its opening transition is over.
    await expect
      .poll(() => page.locator('.task-detail').boundingBox())
      .toMatchObject({ x: 0, y: 0, width: 390, height: 800 });
    await expect(taskDialog(page).getByRole('button', { name: /^Back/ })).toHaveCount(0);

    await page.goBack();

    await expect(taskDialog(page)).toBeHidden();
    await expect(page).toHaveURL(/\/presets\/inbox\/list$/);
  });

  test('the list is a chip, and picked from a sheet', async ({ page, signUpByRequest }) => {
    await signUpByRequest(page, 'pages-phone-list');
    await page
      .getByRole('navigation', { name: 'Tabs' })
      .getByRole('tab', { name: 'Browse' })
      .click();
    await page.getByRole('button', { name: 'New list' }).click();
    const newList = page.getByRole('textbox', { name: 'New list' });
    await newList.fill('Work');
    await newList.press('Enter');
    await expect(page.getByRole('heading', { name: 'Work' })).toBeVisible();
    await openNewTask(page, 'Send invoice');

    await taskDialog(page).getByRole('button', { name: 'List: Work' }).click();
    const sheet = page.getByRole('dialog', { name: 'Move to a list' });
    await sheet.getByRole('button', { name: 'Inbox' }).click();

    await expect(taskDialog(page).getByRole('button', { name: 'List: Inbox' })).toBeVisible();
  });
});

test('notes show formatted, with only safe links', async ({ page, signUpByRequest }) => {
  await signUpByRequest(page, 'pages-markdown');
  await openNewTask(page, 'Paint fence');
  const notes = taskDialog(page).getByRole('textbox', { name: 'Notes' });
  await notes.fill(
    '**Two coats**\n\n- sand\n- paint\n\n[site](https://example.com)\n\n[x](javascript:alert(1))',
  );
  await notes.blur();

  const view = notesView(page);
  await expect(notes).toHaveCount(0);
  await expect(view.locator('strong')).toHaveText('Two coats');
  await expect(view.getByRole('listitem')).toHaveText(['sand', 'paint']);
  const site = view.getByRole('link', { name: 'site' });
  await expect(site).toHaveAttribute('href', 'https://example.com/');
  await expect(site).toHaveAttribute('target', '_blank');
  await expect(site).toHaveAttribute('rel', 'noopener noreferrer nofollow ugc');
  // The javascript: link stays as its text, not a link.
  await expect(view.getByRole('link')).toHaveCount(1);
  await expect(view).toContainText('[x](javascript:alert(1))');
});

test('a link in notes opens the site, not the editor', async ({
  context,
  page,
  signUpByRequest,
}) => {
  await context.route('https://example.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>Example</title>' }),
  );
  await signUpByRequest(page, 'pages-markdown-link');
  await openNewTask(page, 'Paint fence');
  const notes = taskDialog(page).getByRole('textbox', { name: 'Notes' });
  await notes.fill('See [site](https://example.com)');
  await notes.blur();

  const popup = page.waitForEvent('popup');
  await notesView(page).getByRole('link', { name: 'site' }).click();
  await expect(await popup).toHaveURL('https://example.com/');
  await expect(notes).toHaveCount(0);
});

test('clicking formatted notes edits their text, and typing still saves', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'pages-markdown-edit');
  await openNewTask(page, 'Paint fence');
  const notes = taskDialog(page).getByRole('textbox', { name: 'Notes' });
  await notes.fill('Use **oil** paint');
  await notes.blur();

  await notesView(page).getByText('oil').click();
  await expect(notes).toBeFocused();
  await expect(notes).toHaveValue('Use **oil** paint');
  await notes.press('End');
  await notes.pressSequentially(', two coats');
  await page.reload();
  await expect(notesText(page)).toHaveText('Use oil paint, two coats');

  // From the keyboard, through Edit notes.
  await notesView(page).getByRole('button', { name: 'Edit notes' }).focus();
  await page.keyboard.press('Enter');
  await expect(notes).toBeFocused();
});

test('long notes show their start, with Show all', async ({ page, signUpByRequest }) => {
  await signUpByRequest(page, 'pages-markdown-long');
  await openNewTask(page, 'Paint fence');
  const notes = taskDialog(page).getByRole('textbox', { name: 'Notes' });
  await notes.fill(`${'a'.repeat(20_000)}END`);
  await notes.blur();

  const view = notesView(page);
  await expect(view).not.toContainText('END');
  await view.getByRole('button', { name: 'Show all' }).click();
  await expect(view).toContainText('END');
  await expect(view.getByRole('button', { name: 'Show all' })).toHaveCount(0);
  await expect(notes).toHaveCount(0);
});

test("a link's reason shows formatted, inline", async ({ page, signUpByRequest }) => {
  await signUpByRequest(page, 'pages-markdown-reason');
  await addTask(page, 'Buy paint');
  await openNewTask(page, 'Paint fence');
  await addLink(page, 'Buy paint');
  const prerequisites = taskDialog(page).getByRole('region', { name: 'Prerequisites' });
  await prerequisites.getByRole('button', { name: 'More for Buy paint' }).click();
  await page.getByRole('menuitem', { name: 'Edit reason' }).click();
  const editing = page.getByRole('dialog', { name: 'Edit reason' });
  await editing.getByRole('textbox', { name: 'Reason' }).fill('Need the *right* color first');
  await editing.getByRole('button', { name: 'Save' }).click();
  await expect(editing).toBeHidden();

  const reason = prerequisites.locator('.note-text');
  await expect(reason).toHaveText('Need the right color first');
  await expect(reason.locator('em')).toHaveText('right');
  await expect(reason.locator('p')).toHaveCount(0);
});

// Leaving the notes box shows them formatted, which is shorter: the click that left it still lands.
// Pressed and held like a person's click, so the page has time to change between down and up.
test('a click below the notes, while editing them, still lands', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'pages-notes-click');
  await addTask(page, 'Buy paint');
  await openNewTask(page, 'Paint fence');
  await addLink(page, 'Buy paint');
  const dialog = taskDialog(page);
  const notes = dialog.getByRole('textbox', { name: 'Notes' });
  const slowClick = async (target: Locator): Promise<void> => {
    const box = await target.boundingBox();
    if (box === null) throw new Error('not visible');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(150);
    await page.mouse.up();
  };
  // Reference definitions show nothing formatted, so the formatted notes are much shorter.
  const longNotes = `Two coats\n\n${Array.from({ length: 8 }, (_, n) => `[r${String(n)}]: https://example.com/${String(n)}`).join('\n')}`;

  await notes.fill(longNotes);
  await slowClick(dialog.getByRole('button', { name: 'Add prerequisite' }));
  const adding = linkDialog(page);
  await expect(adding).toBeVisible();
  await adding.getByRole('button', { name: 'Cancel' }).click();
  await expect(adding).toBeHidden();
  await expect(notes).toHaveCount(0);

  await notesView(page).getByRole('button', { name: 'Edit notes' }).click();
  await expect(notes).toBeFocused();
  await slowClick(
    dialog
      .getByRole('region', { name: 'Prerequisites' })
      .getByRole('button', { name: 'More for Buy paint' }),
  );
  await expect(page.getByRole('menuitem', { name: 'Edit reason' })).toBeVisible();
  await expect(notes).toHaveCount(0);
});
