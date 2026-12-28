import type { Locator, Page } from '@playwright/test';
import {
  activityEntries,
  expect,
  notesView,
  openNewTask,
  shareTask,
  showChanges,
  taskDialog,
  test,
  waitForApplied,
} from './fixtures.ts';

test.use({ timezoneId: 'Europe/London', permissions: ['clipboard-read', 'clipboard-write'] });

/** Reconnecting backs off up to 30 s between attempts. */
const RECONNECTED = { timeout: 40_000 };

/**
 * Moves the device's clock to a time on Monday 1 January 2035, in London. A change's time is the
 * device's clock or that of the latest change it knows, whichever is later, so tests can only move
 * it ahead. The page reloads, as the app keeps the clock it started with.
 */
async function moveClock(page: Page, time: string): Promise<void> {
  await page.clock.setFixedTime(new Date(`2035-01-01T${time}:00Z`));
  await page.reload();
  await expect(taskDialog(page).getByRole('textbox', { name: 'Title' })).toBeVisible();
}

/** The open task's changes whose text matches. */
function changes(page: Page, text: string | RegExp): Locator {
  return activityEntries(page).filter({ hasText: text });
}

/** Sets the open task's deadline by typing it in the picker. */
async function setDeadline(page: Page, typed: string): Promise<void> {
  await taskDialog(page)
    .getByRole('button', { name: /^Deadline/ })
    .click();
  const picker = page.getByRole('dialog', { name: 'Deadline', exact: true });
  await picker.getByRole('textbox', { name: 'Type a date' }).fill(typed);
  await picker.getByRole('textbox', { name: 'Type a date' }).press('Enter');
  await expect(picker).toBeHidden();
  await waitForApplied(page);
}

async function rename(page: Page, title: string): Promise<void> {
  const field = taskDialog(page).getByRole('textbox', { name: 'Title' });
  await field.fill(title);
  await field.press('Enter');
  await waitForApplied(page);
}

/** Writes the open task's notes. They save after a pause of a second: wait for it (`savedOffline`, or the server). */
async function writeNotes(page: Page, text: string): Promise<void> {
  const box = taskDialog(page).getByRole('textbox', { name: 'Notes' });
  const edit = notesView(page).getByRole('button', { name: 'Edit notes' });
  await expect(box.or(edit)).toBeVisible();
  if (await edit.isVisible()) await edit.click();
  await box.fill(text);
}

/** Waits until the one change made offline is saved on the device. */
async function savedOffline(page: Page): Promise<void> {
  const status = page.getByRole('status', { name: 'Sync status', includeHidden: true });
  await expect(status).toContainText('1 change waiting', { timeout: 15_000 });
}

test.describe('Task history', () => {
  test('See who changed a task', async ({ browser, page, signUp }) => {
    test.slow();
    const { bob } = await shareTask(browser, page, signUp, 'who');
    await setDeadline(page, 'Jan 5 2035');
    await expect(
      taskDialog(bob).getByRole('button', { name: /^Deadline: / }),
    ).not.toHaveAccessibleName(/not set/);

    // Given "bob" changes the deadline of "Paint fence" from Friday to Monday
    await moveClock(bob, '14:30');
    await setDeadline(bob, 'Jan 8 2035');

    // When "alice" opens the history of "Paint fence"
    await showChanges(page);

    // Then they see the change, that "bob" made it, and when
    const change = changes(page, 'Changed the deadline');
    await expect(change).toHaveCount(1);
    await expect(change).toContainText(/Fri, Jan 5.*Mon, Jan 8/);
    await expect(change).toContainText('who-bob Tester');
    await expect(change).toContainText(/2:30\sPM/);
    await bob.context().close();
  });

  test('Double completion', async ({ browser, page, signUp }) => {
    test.setTimeout(120_000);
    const { bob } = await shareTask(browser, page, signUp, 'double', { title: 'Buy milk' });
    // Given "alice" and "bob" both complete "Buy milk" while offline
    for (const of of [page, bob]) {
      await of.context().setOffline(true);
      await taskDialog(of).getByRole('checkbox', { name: 'Completed' }).click();
      await waitForApplied(of);
    }

    // When both devices sync
    for (const of of [page, bob]) await of.context().setOffline(false);

    // Then the history of "Buy milk" shows both completions, flagged as a double completion
    for (const of of [page, bob]) {
      await showChanges(of);
      const completions = changes(of, 'Completed it');
      await expect(completions).toHaveCount(2, RECONNECTED);
      for (const completion of await completions.all()) {
        await expect(completion).toContainText('Completed twice');
      }
    }
    await expect(changes(page, 'Completed it').first()).toContainText('double-bob Tester');
    await expect(changes(page, 'Completed it').last()).toContainText('You');
    await bob.context().close();
  });

  test('Overridden edit is kept', async ({ browser, page, signUp }) => {
    test.setTimeout(120_000);
    const { bob } = await shareTask(browser, page, signUp, 'lost-title');
    // Given one offline device renames "Paint fence" to "Paint the fence", and later another
    // renames it to "Stain fence"
    for (const of of [page, bob]) await of.context().setOffline(true);
    await rename(page, 'Paint the fence');
    await rename(bob, 'Stain fence');

    // When both devices sync
    for (const of of [page, bob]) await of.context().setOffline(false);

    // Then the history shows both renames, with "Paint the fence" marked as overridden
    await showChanges(page);
    await expect(changes(page, 'Renamed it')).toHaveCount(2, RECONNECTED);
    const [kept, lost] = [changes(page, 'Renamed it').first(), changes(page, 'Renamed it').last()];
    await expect(kept).toContainText(/Paint fence.*Stain fence/);
    await expect(kept).not.toContainText('Overridden');
    await expect(lost).toContainText(/Paint fence.*Paint the fence.*Overridden/);
    await expect(lost).toContainText('lost-title-bob Tester’s “Stain fence” was kept');
    await bob.context().close();
  });

  test('Notes edits are grouped', async ({ page, signUp, contentChanges }) => {
    await signUp(page, 'session');
    const taskId = await openNewTask(page, 'Paint fence');
    const write = async (text: string): Promise<void> => {
      await writeNotes(page, text);
      await expect
        .poll(() => contentChanges(taskId), { timeout: 15_000 })
        .toContainEqual(expect.objectContaining({ field: 'notes', value: text }));
    };
    await write('Two coats. Use the grey.');

    // Given "alice" edits the notes of "Paint fence", pausing several times while writing
    await moveClock(page, '11:00');
    await write('Two coats. Use the green.');
    await moveClock(page, '11:04');
    await write('Two coats. Use the green. Check');
    await moveClock(page, '11:09');
    await write('Two coats. Use the green. Check the forecast.');

    // When "alice" opens the history of "Paint fence"
    await showChanges(page);

    // Then they see one "Edited the notes" entry for that writing session (and the one before)
    const edits = changes(page, 'Edited the notes');
    await expect(edits).toHaveCount(2);
    const session = edits.first();
    await expect(session).toContainText(/11:09\sAM/);

    // And opening it shows what was added and removed, and the full old text
    await session.getByRole('button', { name: 'Edited the notes' }).click();
    await expect(session.getByRole('deletion')).toHaveText('removed grey');
    await expect(session.getByRole('insertion')).toHaveText([
      'added green',
      'added  Check the forecast.',
    ]);
    await session.getByRole('button', { name: 'Copy the old text' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Text copied' })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      'Two coats. Use the grey.',
    );
  });

  test('Overridden notes can be recovered', async ({ browser, page, signUp }) => {
    test.setTimeout(120_000);
    const { bob } = await shareTask(browser, page, signUp, 'lost-notes');
    // Given "alice" and "bob" both edit the notes of "Paint fence" while offline, "bob" last
    for (const of of [page, bob]) await of.context().setOffline(true);
    await writeNotes(page, 'Two coats.\n\nUse the green in the shed.');
    await savedOffline(page);
    await writeNotes(bob, 'One coat is enough');
    await savedOffline(bob);

    // When both devices sync
    for (const of of [page, bob]) await of.context().setOffline(false);

    // Then the history shows the version "alice" wrote as its own entry, marked as overridden
    await showChanges(page);
    const edits = changes(page, 'Edited the notes');
    await expect(edits).toHaveCount(2, RECONNECTED);
    await expect(edits.first()).not.toContainText('Overridden');
    const lost = edits.last();
    await expect(lost).toContainText('Overridden');
    await expect(lost).toContainText('lost-notes-bob Tester’s version was kept');
    await expect(lost).toContainText('You');

    // And its full text can be copied
    await lost.getByRole('button', { name: /^Edited the notes/ }).click();
    await lost.getByRole('button', { name: 'Copy this version' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Text copied' })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      'Two coats.\n\nUse the green in the shed.',
    );
    await bob.context().close();
  });

  test('Devices are shown only to their owner', async ({ browser, signUp }) => {
    test.slow();
    // Given "alice" changes the deadline of "Paint fence" in Firefox on Linux
    const firefox = await browser.newContext({
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0',
    });
    const alice = await firefox.newPage();
    const { bob } = await shareTask(browser, alice, signUp, 'device');
    await setDeadline(alice, 'tomorrow');

    // When "alice" and "bob" open the history of "Paint fence"
    await showChanges(alice);
    await showChanges(bob);

    // Then "alice" sees that the change was made in Firefox on Linux
    await expect(changes(alice, 'Set the deadline')).toContainText('You · Firefox on Linux');

    // And "bob" sees that "alice" made it, but not on which device
    const change = changes(bob, 'Set the deadline');
    await expect(change).toContainText('device-alice Tester');
    await expect(change).not.toContainText(/Firefox|Linux|·/);
    await bob.context().close();
    await firefox.close();
  });
});
