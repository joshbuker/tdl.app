import type { Page } from '@playwright/test';
import { PROTOCOL_VERSION } from '@tdl/sync';
import {
  activity,
  activityEntries,
  expect,
  notesView,
  openNewTask,
  setTaskFields,
  shareTask,
  showChanges,
  taskDialog,
  test,
  untilOnServer,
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
}

test.describe('Activity', () => {
  test('changes are hidden until asked for, and stay shown after a reload', async ({
    page,
    signUp,
  }) => {
    await signUp(page, 'activity-toggle');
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
    signUp,
    contentChanges,
  }) => {
    await signUp(page, 'activity-older');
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
    signUp,
  }) => {
    await signUp(page, 'activity-keys');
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

  test('a viewer sees the same changes', async ({ browser, page, signUp }) => {
    test.slow();
    const { bob, taskId } = await shareTask(browser, page, signUp, 'activity-viewer', {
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
