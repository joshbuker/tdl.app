import type { Page } from '@playwright/test';
import { PROTOCOL_VERSION } from '@tdl/sync';
import {
  activity,
  activityEntries,
  addLink,
  addTask,
  chooseForLink,
  createTag,
  expect,
  expectTitle,
  notesView,
  openNewTask,
  openTask,
  setTaskFields,
  shareTask,
  showChanges,
  taskDialog,
  test,
  toggleTags,
  untilOnServer,
  waitForApplied,
} from './fixtures.ts';

// The Activity section beyond the scenarios (see task-history.acceptance.test.ts). Its words and
// flags have unit tests in src/display/activity/, and edit-base.test.ts covers edits made after
// seeing someone's change, which have no flag.

/** Renames a task `count` times straight on the server, as another device would, oldest first. */
async function renameOnServer(page: Page, taskId: string, count: number): Promise<void> {
  const start = Date.now() + 60_000;
  let replaces: string | null = null;
  const ops = Array.from({ length: count }, (_, n) => {
    const op = {
      id: crypto.randomUUID(),
      action: crypto.randomUUID(),
      hlc: `${String(start + n).padStart(15, '0')}:000000:e2e-device`,
      record: { type: 'task', id: taskId },
      meta: null,
      content: { field: 'title', value: `Name ${String(n + 1)}`, replaces },
    };
    replaces = op.id;
    return op;
  });
  const reply = await page.request.post('/api/sync/push', {
    data: { ops },
    headers: { origin: new URL(page.url()).origin, 'tdl-protocol': PROTOCOL_VERSION },
  });
  expect(reply.ok()).toBe(true);
  // All of them, before the list is counted: it grows by each change that arrives while it shows.
  await expectTitle(
    taskDialog(page).getByRole('textbox', { name: 'Title' }),
    `Name ${String(count)}`,
  );
}

/** Waits until the server has a save of the task's notes. `contentChanges` is the fixture of that name. */
async function untilNotes(
  contentChanges: (recordId: string) => Promise<unknown[]>,
  taskId: string,
  text: string,
): Promise<void> {
  await expect
    .poll(() => contentChanges(taskId), { timeout: 15_000 })
    .toContainEqual(expect.objectContaining({ field: 'notes', value: text }));
}

test.describe('Activity', () => {
  test('changes are hidden until asked for, and stay shown after a reload', async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'activity-toggle');
    await openNewTask(page, 'Paint fence');
    await expect(activity(page).getByRole('heading', { name: 'Activity', level: 2 })).toBeVisible();
    await expect(activityEntries(page)).toHaveCount(0);

    await showChanges(page);
    await expect(activity(page).getByRole('heading', { name: 'Today', level: 3 })).toBeVisible();
    await expect(activityEntries(page)).toHaveText([/Created the task.*You/]);

    await page.reload();
    await expect(activityEntries(page)).toHaveText([/Created the task.*You/]);
    const toggle = activity(page).getByRole('checkbox', { name: 'Show changes' });
    await expect(toggle).toBeChecked();
    await toggle.click();
    await expect(activityEntries(page)).toHaveCount(0);
  });

  test('the newest 30 changes show, and Show older adds the next', async ({
    page,
    signUpByRequest,
    contentChanges,
  }) => {
    await signUpByRequest(page, 'activity-older');
    const taskId = await openNewTask(page, 'Paint fence');
    await untilOnServer(contentChanges, taskId);
    await renameOnServer(page, taskId, 64);
    await showChanges(page);
    const entries = activityEntries(page);
    await expect(entries.first()).toContainText('Name 64');
    await expect(entries).toHaveCount(30);

    const older = activity(page).getByRole('button', { name: 'Show older' });
    await older.click();
    await expect(entries).toHaveCount(60);
    // Focus goes on to the first change it added.
    await expect(entries.nth(30)).toBeFocused();
    await older.click();
    await expect(entries).toHaveCount(65);
    await expect(entries.nth(60)).toBeFocused();
    await expect(entries.last()).toContainText('Created the task');
    await expect(older).toHaveCount(0);
  });

  test('a notes entry opens with the keyboard, and stays open while its author types on', async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'activity-keys');
    await openNewTask(page, 'Paint fence');
    const notes = taskDialog(page).getByRole('textbox', { name: 'Notes' });
    // Text is shown as text, never as HTML.
    await notes.fill('<b>Two</b> coats');
    await showChanges(page);
    const entry = activityEntries(page).filter({ hasText: 'Edited the notes' });
    const button = entry.getByRole('button', { name: /^Edited the notes/ });
    await expect(button).toHaveAttribute('aria-expanded', 'false');

    await button.focus();
    await page.keyboard.press('Enter');
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await expect(button).toBeFocused();
    await expect(entry.getByRole('insertion')).toHaveText('added <b>Two</b> coats');
    // There was no text before, so there is none to copy.
    await expect(entry.getByRole('button')).toHaveCount(1);

    if (!(await notes.isVisible())) {
      await notesView(page).getByRole('button', { name: 'Edit notes' }).click();
    }
    await notes.fill('<b>Two</b> coats, white');
    await expect(entry.getByRole('insertion')).toHaveText('added <b>Two</b> coats, white');
    await expect(entry).toHaveCount(1);

    await button.focus();
    await page.keyboard.press('Space');
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(entry.getByRole('insertion')).toHaveCount(0);
  });

  test('a long history scrolls in the dialog, not past its end', async ({
    page,
    signUpByRequest,
    contentChanges,
  }) => {
    await signUpByRequest(page, 'activity-long');
    const taskId = await openNewTask(page, 'Paint fence');
    await taskDialog(page).getByRole('textbox', { name: 'Notes' }).fill('Two coats');
    await untilNotes(contentChanges, taskId, 'Two coats');
    await renameOnServer(page, taskId, 29);
    await showChanges(page);
    await expect(activityEntries(page)).toHaveCount(30);
    await activityEntries(page)
      .getByRole('button', { name: /^Edited the notes/ })
      .click();
    await expect(activityEntries(page).getByRole('insertion')).toBeVisible();

    const card = page.locator('.task-detail');
    for (const size of [
      { width: 1280, height: 720 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(size);
      await expect.poll(() => card.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
    }
  });

  test('a change that arrives leaves the open entry, its focus and the entries shown', async ({
    page,
    signUpByRequest,
    contentChanges,
  }) => {
    await signUpByRequest(page, 'activity-arrives');
    const taskId = await openNewTask(page, 'Paint fence');
    await taskDialog(page).getByRole('textbox', { name: 'Notes' }).fill('Two coats');
    await untilNotes(contentChanges, taskId, 'Two coats');
    await renameOnServer(page, taskId, 29);
    await showChanges(page);
    const entries = activityEntries(page);
    await expect(entries.first()).toContainText('Name 29');
    await expect(entries).toHaveCount(30);
    // The oldest one shown, with only the task's creation before it.
    const button = entries.last().getByRole('button', { name: /^Edited the notes/ });
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(button).toHaveAttribute('aria-expanded', 'true');

    await renameOnServer(page, taskId, 1);

    await expect(entries.first()).toContainText('Name 1');
    await expect(entries).toHaveCount(31);
    await expect(button).toBeFocused();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    // Its author hadn't seen the others. The flag is words in the entry, not announced on its own.
    await expect(activity(page).getByText('Overridden')).toBeVisible();
    await expect(activity(page).getByRole('status')).toHaveCount(0);
  });

  test('notes written and removed again open to say there is no text', async ({
    page,
    signUpByRequest,
    contentChanges,
  }) => {
    await signUpByRequest(page, 'activity-no-text');
    const taskId = await openNewTask(page, 'Paint fence');
    const notes = taskDialog(page).getByRole('textbox', { name: 'Notes' });
    await notes.fill('Two coats');
    await untilNotes(contentChanges, taskId, 'Two coats');
    await notes.fill('');
    await untilNotes(contentChanges, taskId, '');
    await showChanges(page);
    const entry = activityEntries(page).filter({ hasText: 'Edited the notes' });
    await entry.getByRole('button').click();
    await expect(entry).toContainText('No text');
  });

  test('a copy the browser refuses says so', async ({ page, signUpByRequest, contentChanges }) => {
    await signUpByRequest(page, 'activity-refused');
    const taskId = await openNewTask(page, 'Paint fence');
    await untilOnServer(contentChanges, taskId);
    await setTaskFields(page, taskId, { notes: 'One coat' });
    await expect(notesView(page)).toContainText('One coat');
    // Replaces nothing, so the first is overridden, and is there to recover.
    await setTaskFields(page, taskId, { notes: 'Two coats' });
    await showChanges(page);
    const lost = activityEntries(page).filter({ hasText: 'Overridden' });
    await lost.getByRole('button', { name: /^Edited the notes/ }).click();
    await page.evaluate(() => {
      navigator.clipboard.writeText = () => Promise.reject(new Error('refused'));
    });

    const refused = page.getByRole('alert').filter({ hasText: 'It couldn’t be copied.' });
    await lost.getByRole('button', { name: 'Copy this version' }).click();
    await expect(refused).toBeVisible();
    await expect(page.getByText('Text copied')).toHaveCount(0);
    await refused.getByRole('button').click();
    await expect(refused).toHaveCount(0);

    // Copy link too.
    await taskDialog(page).getByRole('button', { name: 'Copy link' }).click();
    await expect(refused).toBeVisible();
    await expect(page.getByText('Link copied')).toHaveCount(0);
  });

  test('tags changed in one picker are one entry, and a switched link says what it became', async ({
    page,
    signUpByRequest,
  }) => {
    test.slow();
    await signUpByRequest(page, 'activity-tags');
    for (const tag of ['Phone', 'Errands', 'Home']) await createTag(page, tag);
    await page.goto('/presets/inbox/list');
    await addTask(page, 'Buy paint');
    await addTask(page, 'Paint fence');
    await toggleTags(page, 'Paint fence', ['Phone', 'Errands']);
    await waitForApplied(page);
    await toggleTags(page, 'Paint fence', ['Errands', 'Home']);
    await waitForApplied(page);
    await openTask(page, 'Paint fence');
    await addLink(page, 'Buy paint');
    await chooseForLink(page, 'Buy paint', 'Make preferred');
    await waitForApplied(page);

    await showChanges(page);
    await expect(activityEntries(page)).toHaveText([
      /Made “Buy paint” a preferred prerequisite/,
      /Added the prerequisite “Buy paint”/,
      /Changed the tags: added “Home”, removed “Errands”/,
      /Added the tags “Phone” and “Errands”/,
      /Created the task/,
    ]);
  });

  test('a viewer sees the same changes', async ({ browser, page, signUpByRequest }) => {
    test.slow();
    const { bob, taskId } = await shareTask(browser, page, signUpByRequest, 'activity-viewer', {
      role: 'Viewer',
    });
    await setTaskFields(page, taskId, { deadline: '2026-12-14' });
    await showChanges(page);
    await showChanges(bob);
    for (const of of [page, bob]) {
      await expect(activityEntries(of)).toHaveText([/Set the deadline: .*14/, /Created the task/]);
    }
    await expect(activityEntries(bob).first()).toContainText('activity-viewer-alice Tester');
    await bob.context().close();
  });
});
