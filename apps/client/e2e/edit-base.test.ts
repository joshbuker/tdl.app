import type { Page } from '@playwright/test';
import { PROTOCOL_VERSION } from '@tdl/sync';
import {
  activityEntries,
  createList,
  expect,
  expectTitle,
  notesText,
  notesView,
  openNewTask,
  openTaskId,
  shareTask,
  showChanges,
  taskDialog,
  test,
} from './fixtures.ts';

// Each edit names the operation whose value its author was looking at (`replaces`), whatever has
// arrived since, through the real editors. Task history tells from it whose change was overridden.

interface Change {
  field: string;
  value: unknown;
  replaces: string | null;
}
/** The flags of changes that lost to another, or were made twice. */
const ANY_FLAG = /Overridden|twice/;

type ContentChanges = (recordId: string) => Promise<unknown[]>;

async function changesTo(
  contentChanges: ContentChanges,
  recordId: string,
  field: string,
): Promise<Change[]> {
  const changes = (await contentChanges(recordId)) as Change[];
  return changes.filter((change) => change.field === field);
}

/** The first change that set `field` to `value`, once the server has it. */
async function changeTo(
  contentChanges: ContentChanges,
  recordId: string,
  field: string,
  value: unknown,
): Promise<Change> {
  const find = async (): Promise<Change | undefined> =>
    (await changesTo(contentChanges, recordId, field)).find((change) => change.value === value);
  await expect.poll(find, { timeout: 15_000 }).toBeDefined();
  return (await find()) as Change;
}

interface EditedRecord {
  type: 'task' | 'list' | 'link' | 'subtask';
  id: string;
}

/** Pushes one operation straight to the server, as another device would. Returns its ID. */
async function push(
  page: Page,
  record: EditedRecord,
  change: { meta: object; content: null } | { meta: null; content: Change },
): Promise<string> {
  const id = crypto.randomUUID();
  // Ahead of what the app made a moment ago.
  const hlc = `${String(Date.now() + 60_000).padStart(15, '0')}:000000:e2e-device`;
  const reply = await page.request.post('/api/sync/push', {
    data: { ops: [{ id, action: crypto.randomUUID(), hlc, record, ...change }] },
    headers: { origin: new URL(page.url()).origin, 'tdl-protocol': PROTOCOL_VERSION },
  });
  expect(reply.ok()).toBe(true);
  expect(await reply.json()).toMatchObject({ results: [{ status: 'accepted' }] });
  return id;
}

/** Pushes another device's edit of one field. Returns its operation's ID. */
function edit(page: Page, record: EditedRecord, field: string, value: unknown): Promise<string> {
  return push(page, record, { meta: null, content: { field, value, replaces: null } });
}

/** Runs `change`, then waits for the open task's history to show it (see `showChanges`), so this page has it. */
async function arriving(page: Page, change: () => Promise<string>): Promise<string> {
  const entries = activityEntries(page);
  const before = await entries.count();
  const id = await change();
  await expect(entries).toHaveCount(before + 1);
  return id;
}

test.describe('Edits name the version the user was looking at', () => {
  test("notes typed after seeing someone's change replace that change", async ({
    browser,
    page,
    signUpByRequest,
    contentChanges,
  }) => {
    test.slow();
    const { bob, taskId } = await shareTask(browser, page, signUpByRequest, 'base-notes');
    // Alice's own notes first, so her editor has started from something else.
    const notes = taskDialog(page).getByRole('textbox', { name: 'Notes' });
    await notes.fill('One coat');
    await changeTo(contentChanges, taskId, 'notes', 'One coat');

    // Alice's box stays open while bob's change arrives in it.
    await expect(notesText(bob)).toHaveText('One coat');
    await notesView(bob).getByRole('button', { name: 'Edit notes' }).click();
    await taskDialog(bob).getByRole('textbox', { name: 'Notes' }).fill('Two coats');
    await expect(notes).toHaveValue('Two coats');
    await notes.fill('Two coats, white');

    // Her change replaces neither nothing nor what bob's replaced: it replaces bob's.
    const hers = await changeTo(contentChanges, taskId, 'notes', 'Two coats, white');
    const all = await changesTo(contentChanges, taskId, 'notes');
    expect(all.map((change) => change.value)).toEqual([
      'One coat',
      'Two coats',
      'Two coats, white',
    ]);
    expect(all[1]?.replaces).not.toBeNull();
    expect(hers.replaces).not.toBeNull();
    expect(hers.replaces).not.toBe(all[1]?.replaces);

    // So nothing was lost: neither of them is told that a change was overridden.
    for (const of of [page, bob]) {
      await showChanges(of);
      await expect(activityEntries(of).filter({ hasText: 'Edited the notes' })).toHaveCount(3);
      await expect(activityEntries(of).filter({ hasText: ANY_FLAG })).toHaveCount(0);
    }
    await bob.context().close();
  });

  test("a date picked after an open picker shows someone's date replaces that date", async ({
    browser,
    page,
    signUpByRequest,
    contentChanges,
  }) => {
    test.slow();
    const { bob, taskId } = await shareTask(browser, page, signUpByRequest, 'base-date');
    const pickDeadline = async (of: Page) => {
      await taskDialog(of)
        .getByRole('button', { name: /^Deadline/ })
        .click();
      return of.getByRole('dialog', { name: 'Deadline', exact: true });
    };
    const picker = await pickDeadline(page);
    await expect(picker.getByRole('button', { name: /^Today/ })).toBeVisible();

    await (await pickDeadline(bob)).getByRole('button', { name: /^Today/ }).click();
    await expect(taskDialog(page).getByRole('button', { name: /^Deadline: Today/ })).toBeVisible({
      timeout: 15_000,
    });
    await picker.getByRole('button', { name: /^Tomorrow/ }).click();

    // Only bob's date was there to replace.
    await expect
      .poll(() => changesTo(contentChanges, taskId, 'deadline'), { timeout: 15_000 })
      .toHaveLength(2);
    const [bobs, hers] = await changesTo(contentChanges, taskId, 'deadline');
    expect(bobs?.replaces).toBeNull();
    expect(hers?.replaces).not.toBeNull();

    // So nothing was lost: neither of them is told that a change was overridden.
    for (const of of [page, bob]) {
      await showChanges(of);
      await expect(activityEntries(of).filter({ hasText: 'the deadline: ' })).toHaveCount(2);
      await expect(activityEntries(of).filter({ hasText: ANY_FLAG })).toHaveCount(0);
    }
    await bob.context().close();
  });

  test('typing over a change that arrives meanwhile replaces the version typed over', async ({
    page,
    signUpByRequest,
    contentChanges,
  }) => {
    test.slow();
    await signUpByRequest(page, 'base-typing');
    await openNewTask(page, 'Buy paint');
    const paint = openTaskId(page);
    await taskDialog(page).getByRole('button', { name: 'Close' }).click();
    const taskId = await openNewTask(page, 'Paint fence');
    await showChanges(page);
    const dialog = taskDialog(page);
    const task: EditedRecord = { type: 'task', id: taskId };

    await test.step('title', async () => {
      await changeTo(contentChanges, taskId, 'title', 'Paint fence');
      const title = dialog.getByRole('textbox', { name: 'Title' });
      const seen = await edit(page, task, 'title', 'Paint gate');
      await expectTitle(title, 'Paint gate');
      await title.fill('Paint the gate');
      await arriving(page, () => edit(page, task, 'title', 'Stain gate'));
      await title.press('Enter');
      const typed = await changeTo(contentChanges, taskId, 'title', 'Paint the gate');
      expect.soft(typed.replaces).toBe(seen);
    });

    await test.step('notes', async () => {
      const seen = await edit(page, task, 'notes', 'One coat');
      await expect(notesText(page)).toHaveText('One coat');
      await notesView(page).getByRole('button', { name: 'Edit notes' }).click();
      const notes = dialog.getByRole('textbox', { name: 'Notes' });
      // Typing doesn't pause for long enough to save until bob's change is here.
      await page.clock.install();
      await page.clock.pauseAt(Date.now() + 1000);
      await notes.fill('Two coats');
      await arriving(page, () => edit(page, task, 'notes', 'Three coats'));
      await page.clock.resume();
      const typed = await changeTo(contentChanges, taskId, 'notes', 'Two coats');
      expect.soft(typed.replaces).toBe(seen);
    });

    await test.step('subtask', async () => {
      await dialog.getByRole('button', { name: 'Add subtask' }).click();
      const line = dialog.getByRole('textbox', { name: 'New subtask' });
      await line.fill('Brush');
      await line.press('Enter');
      await line.press('Escape');
      const id = (await dialog.locator('[data-subtask-id]').getAttribute('data-subtask-id')) ?? '';
      const subtask: EditedRecord = { type: 'subtask', id };
      await changeTo(contentChanges, id, 'title', 'Brush');
      const title = dialog.getByRole('textbox', { name: 'Subtask title' });
      const seen = await edit(page, subtask, 'title', 'Brushes');
      await expect(title).toHaveValue('Brushes');
      await title.fill('Two brushes');
      await arriving(page, () => edit(page, subtask, 'title', 'Roller'));
      await title.press('Enter');
      const typed = await changeTo(contentChanges, id, 'title', 'Two brushes');
      expect.soft(typed.replaces).toBe(seen);
    });

    await test.step("link's reason", async () => {
      const link: EditedRecord = { type: 'link', id: crypto.randomUUID() };
      await push(page, link, {
        meta: { kind: 'createLink', prerequisiteId: paint, postrequisiteId: taskId },
        content: null,
      });
      const seen = await edit(page, link, 'reason', 'Need the color');
      const prerequisites = dialog.getByRole('region', { name: 'Prerequisites' });
      await expect(prerequisites.getByText('Need the color')).toBeVisible();
      await prerequisites.getByRole('button', { name: 'More for Buy paint' }).click();
      await page.getByRole('menuitem', { name: 'Edit reason' }).click();
      const editing = page.getByRole('dialog', { name: 'Edit reason' });
      await editing.getByRole('textbox', { name: 'Reason' }).fill('Need the grey');
      await edit(page, link, 'reason', 'Need the white');
      await expect(
        page.locator('.task-detail').getByText('Need the white', { exact: true }),
      ).toBeVisible();
      await editing.getByRole('button', { name: 'Save' }).click();
      const typed = await changeTo(contentChanges, link.id, 'reason', 'Need the grey');
      expect.soft(typed.replaces).toBe(seen);
    });
  });

  test('a date typed in a title replaces the one there when the typing started', async ({
    page,
    signUpByRequest,
    contentChanges,
  }) => {
    await page.clock.setFixedTime(new Date('2026-12-24T12:00:00Z'));
    await signUpByRequest(page, 'base-title-date');
    const taskId = await openNewTask(page, 'Paint fence');
    await changeTo(contentChanges, taskId, 'title', 'Paint fence');
    const task: EditedRecord = { type: 'task', id: taskId };
    await showChanges(page);
    const seen = await arriving(page, () => edit(page, task, 'schedule', '2026-12-30'));

    const title = taskDialog(page).getByRole('textbox', { name: 'Title' });
    await title.fill('Paint fence 2027-01-05');
    await expect(title.locator('mark')).toHaveText(['2027-01-05']);
    // Another device sets it meanwhile, which the title's box doesn't show.
    await arriving(page, () => edit(page, task, 'schedule', '2026-12-31'));
    await title.press('Enter');

    const typed = await changeTo(contentChanges, taskId, 'schedule', '2027-01-05');
    expect(typed.replaces).toBe(seen);
    // The title itself didn't change.
    expect(await changesTo(contentChanges, taskId, 'title')).toHaveLength(1);
    // So the history says that the other device's date was overridden.
    await expect(activityEntries(page).filter({ hasText: ANY_FLAG })).toHaveCount(1);
  });

  test("notes typed in one task and then in the next each replace their own task's", async ({
    page,
    signUpByRequest,
    contentChanges,
  }) => {
    await signUpByRequest(page, 'base-switch');
    const notes = taskDialog(page).getByRole('textbox', { name: 'Notes' });
    /** Notes from another device, which the open task shows and its editor starts from. */
    const startFrom = async (id: string, value: string): Promise<string> => {
      const seen = await edit(page, { type: 'task', id }, 'notes', value);
      await expect(notesText(page)).toHaveText(value);
      return seen;
    };
    const paint = await openNewTask(page, 'Buy paint');
    await changeTo(contentChanges, paint, 'title', 'Buy paint');
    const paintSeen = await startFrom(paint, 'White');
    await taskDialog(page).getByRole('button', { name: 'Close' }).click();
    const fence = await openNewTask(page, 'Paint fence');
    await changeTo(contentChanges, fence, 'title', 'Paint fence');
    const fenceSeen = await startFrom(fence, 'One coat');
    await push(
      page,
      { type: 'link', id: crypto.randomUUID() },
      {
        meta: { kind: 'createLink', prerequisiteId: paint, postrequisiteId: fence },
        content: null,
      },
    );
    const toPaint = taskDialog(page)
      .getByRole('region', { name: 'Prerequisites' })
      .getByRole('link', { name: 'Buy paint' });
    await expect(toPaint).toBeVisible();

    // The dialog goes from one task to the other, with typing in the first not saved yet.
    await notesView(page).getByRole('button', { name: 'Edit notes' }).click();
    await notes.fill('Two coats');
    await toPaint.click();
    await expectTitle(taskDialog(page).getByRole('textbox', { name: 'Title' }), 'Buy paint');
    await notesView(page).getByRole('button', { name: 'Edit notes' }).click();
    await notes.fill('White, two tins');

    const inFence = await changeTo(contentChanges, fence, 'notes', 'Two coats');
    const inPaint = await changeTo(contentChanges, paint, 'notes', 'White, two tins');
    expect.soft(inFence.replaces).toBe(fenceSeen);
    expect.soft(inPaint.replaces).toBe(paintSeen);
    const edited = activityEntries(page).filter({ hasText: 'Edited the notes' });
    const flagged = activityEntries(page).filter({ hasText: ANY_FLAG });
    await showChanges(page);
    await expect(edited).toHaveCount(2);
    await expect(flagged).toHaveCount(0);
    await page.goBack();
    await expectTitle(taskDialog(page).getByRole('textbox', { name: 'Title' }), 'Paint fence');
    await expect(edited).toHaveCount(2);
    await expect(flagged).toHaveCount(0);
  });

  test("a list's new name replaces the one its rename started from", async ({
    page,
    signUpByRequest,
    contentChanges,
  }) => {
    await signUpByRequest(page, 'base-list');
    await createList(page, 'House');
    const heading = page.getByRole('heading', { level: 1 });
    const sidebar = page.getByRole('navigation', { name: 'Navigation' });
    const entry = sidebar.locator('[data-list-id]').filter({ hasText: 'House' });
    const id = (await entry.getAttribute('data-list-id')) ?? '';
    const list: EditedRecord = { type: 'list', id };
    await changeTo(contentChanges, id, 'title', 'House');
    const seen = await edit(page, list, 'title', 'Home');
    await expect(heading).toHaveText('Home');

    await sidebar.getByRole('button', { name: 'More for Home' }).click();
    await page.getByRole('menuitem', { name: 'Rename' }).click();
    const field = sidebar.locator(`[data-list-id="${id}"]`).getByRole('textbox');
    await field.fill('Our home');
    await edit(page, list, 'title', 'Flat');
    await expect(heading).toHaveText('Flat');
    await field.press('Enter');

    const typed = await changeTo(contentChanges, id, 'title', 'Our home');
    expect.soft(typed.replaces).toBe(seen);
  });

  test('a custom repeat replaces the repeat its form started from', async ({
    page,
    signUpByRequest,
    contentChanges,
  }) => {
    await signUpByRequest(page, 'base-repeat');
    const taskId = await openNewTask(page, 'Do laundry');
    await showChanges(page);
    await changeTo(contentChanges, taskId, 'title', 'Do laundry');
    const task: EditedRecord = { type: 'task', id: taskId };
    const daily = { kind: 'fixed', unit: 'day', every: 2, anchor: '2026-12-26' };
    const seen = await arriving(page, () => edit(page, task, 'recurrence', daily));

    await taskDialog(page)
      .getByRole('button', { name: /^Schedule/ })
      .click();
    const picker = page.getByRole('dialog', { name: 'Schedule', exact: true });
    await picker.getByRole('button', { name: /^Repeat: / }).click();
    await picker.getByRole('button', { name: 'Custom…' }).click();
    await picker.getByRole('spinbutton', { name: 'Every' }).fill('5');
    await arriving(page, () => edit(page, task, 'recurrence', { ...daily, every: 3 }));
    await picker.getByRole('button', { name: 'Save' }).click();

    await expect
      .poll(() => changesTo(contentChanges, taskId, 'recurrence'), { timeout: 15_000 })
      .toHaveLength(3);
    const typed = (await changesTo(contentChanges, taskId, 'recurrence'))[2];
    expect(typed?.value).toMatchObject({ every: 5 });
    expect(typed?.replaces).toBe(seen);
  });
});
