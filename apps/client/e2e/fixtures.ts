import { test as base, expect, type Browser, type Locator, type Page } from '@playwright/test';
import { defaultPresetView, newId, type BasePreset, type PresetView } from '@tdl/domain';
import { PROTOCOL_VERSION } from '@tdl/sync';
import {
  contentChangesOf,
  createDb,
  existsOn,
  expireSessions,
  insertSettingOp,
  trashedOn,
  userIdOf,
  type Db,
} from '@tdl/server/testing';

export { expect };

/** Where the home page `/` takes a logged-in user: by default, Today on the List page. */
export const homeUrl = /\/presets\/today\/list$/;

/** The default list's page: Inbox on the List page. */
export const defaultListUrl = /\/presets\/inbox\/list$/;

/** Goes to Inbox, where the tests add their tasks (Today shows only tasks with dates). */
export async function openInbox(page: Page): Promise<void> {
  await page.goto('/presets/inbox/list');
  await expect(page).toHaveURL(defaultListUrl);
  await expect(page.getByRole('heading', { name: 'Inbox', level: 1 })).toBeVisible();
}

/** The password `signUp` and `signUpByRequest` give every user. */
export const PASSWORD = 'correct horse battery staple';

/** Logs `username` in through the login page, ending on their default list. */
export async function logIn(page: Page, username: string): Promise<void> {
  await page.goto('/login');
  await page.getByRole('textbox', { name: 'Username or email' }).fill(username);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL(homeUrl);
  await openInbox(page);
}

/** The Undo notice: it shows while a change is held, before it's applied (Undo spec). */
export function undoNotice(page: Page): Locator {
  // Not one fading out (Quasar's leave transition), which has already gone as far as the app knows.
  return page
    .getByRole('alert')
    .and(page.locator(':not([class*="-leave-"])'))
    .filter({ has: page.getByRole('button', { name: 'Undo' }) });
}

/**
 * Applies the change just made: waits for its Undo notice, and dismisses it. It returns once the
 * notice is gone, which is before the change is stored or sent: a test that needs it on the
 * server, e.g. before closing the page's context, polls the server for it.
 */
export async function waitForApplied(page: Page): Promise<void> {
  const notice = undoNotice(page);
  await expect(notice).toBeVisible();
  await notice.getByRole('button', { name: 'Dismiss' }).click();
  await expect(notice).toHaveCount(0);
}

/**
 * Waits for the change just made to be applied by itself: its Undo notice shows, then goes once
 * the notification duration is over (4.5 s by default; see `useFastNotices`). For tests about
 * that wait; others use `waitForApplied`.
 */
export async function waitForNotice(page: Page): Promise<void> {
  await expect(undoNotice(page)).toBeVisible();
  await expect(undoNotice(page)).toHaveCount(0, { timeout: 10_000 });
}

/**
 * Waits until the server holds content for a record, e.g. a new task once its Undo notice has
 * gone. `contentChanges` is the fixture of that name.
 */
export async function untilOnServer(
  contentChanges: (recordId: string) => Promise<unknown[]>,
  recordId: string,
): Promise<void> {
  await expect
    .poll(async () => (await contentChanges(recordId)).length, { timeout: 10_000 })
    .toBeGreaterThan(0);
}

/** Sets the account's notification duration to Fast (1.5 s), then goes back to where it was. */
export async function useFastNotices(page: Page): Promise<void> {
  const back = new URL(page.url()).pathname;
  await page.goto('/settings/appearance');
  const select = page.getByRole('combobox', { name: 'How long notices stay', exact: true });
  await select.click();
  await page.getByRole('option', { name: 'Fast', exact: true }).click();
  await expect(select).toHaveValue('Fast');
  await page.goto(back);
}

/** Task detail, the dialog over the page. */
export function taskDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Task', exact: true });
}

/** Search and the command palette: one box. */
export function searchDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Search and commands', exact: true });
}

/** The box's field. */
export function searchField(page: Page): Locator {
  return searchDialog(page).getByRole('combobox', {
    name: 'Search tasks, lists, tags, saved filters and commands',
  });
}

/** The box's results. */
export function searchResults(page: Page): Locator {
  return searchDialog(page).getByRole('listbox', { name: 'Results' });
}

/** The create dialog. */
export function createDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: 'New task', exact: true });
}

/** Waits until a task's title reads exactly `text`: it's an editable element, without a value. */
export async function expectTitle(
  box: Locator,
  text: string,
  options?: { timeout: number },
): Promise<void> {
  await expect(box).toHaveJSProperty('textContent', text, options);
}

/** Tells the page that it was hidden, as it is when another tab is chosen or the phone is locked. */
export async function hidePage(page: Page): Promise<void> {
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

/** Opens the create dialog from + Add task (the sidebar's, or the phone's floating +). */
export async function openCreateDialog(page: Page): Promise<void> {
  // The first: the sidebar's (or the phone's +), and an empty list's own + Add task.
  await page.getByRole('button', { name: 'Add task', exact: true }).first().click();
  await expect(createDialog(page).getByRole('textbox', { name: 'Task name' })).toBeFocused();
}

/**
 * Adds a task through the create dialog, which stays open for the next one by default, then closes
 * it. The task goes to the list on the page, or the default list.
 */
async function createThroughDialog(page: Page, title: string): Promise<void> {
  await openCreateDialog(page);
  const name = createDialog(page).getByRole('textbox', { name: 'Task name' });
  await name.fill(title);
  await name.press('Enter');
  await expectTitle(name, '');
  await page.keyboard.press('Escape');
  await expect(createDialog(page)).toBeHidden();
}

/** The open task's notes, shown formatted (the text box shows only while editing them). */
export function notesView(page: Page): Locator {
  return taskDialog(page).getByRole('group', { name: 'Notes' });
}

/** The open task's formatted notes themselves, without the box's label and buttons. */
export function notesText(page: Page): Locator {
  return notesView(page).locator('.note-text');
}

/** The ID of the task open in task detail, from the address (`?task=<id>`). */
export function openTaskId(page: Page): string {
  return new URL(page.url()).searchParams.get('task') ?? '';
}

/** Opens a task on the page in task detail, by its row's link. */
export async function openTask(page: Page, title: string): Promise<void> {
  await page.getByRole('main').getByRole('link', { name: title, exact: true }).click();
  await expectTitle(taskDialog(page).getByRole('textbox', { name: 'Title' }), title);
}

/** Adds a task to the list on the page, and opens it in task detail. Returns the task's ID. */
export async function openNewTask(page: Page, title: string): Promise<string> {
  await createThroughDialog(page, title);
  await openTask(page, title);
  return openTaskId(page);
}

/**
 * Sets fields of a task straight on the server, as another device would, for tests that need dates
 * before the pages for entering them exist in the test's path (`{ schedule: '2026-11-16' }`). The
 * open page gets them through the live feed.
 */
export async function setTaskFields(
  page: Page,
  taskId: string,
  fields: Record<string, unknown>,
): Promise<void> {
  await pushChanges(page, contentOf({ type: 'task', id: taskId }, fields));
}

/** One change of a record: to what it is (`meta`), or to a field of it (`content`). */
interface Change {
  record: { type: string; id: string };
  meta?: Record<string, unknown>;
  content?: Record<string, unknown>;
}

const contentOf = (record: Change['record'], fields: Record<string, unknown>): Change[] =>
  Object.entries(fields).map(([field, value]) => ({
    record,
    content: { field, value, replaces: null },
  }));

/**
 * Makes changes straight on the server, as one action of another device would. `origin` is the
 * server's, by default the page's own. The operations are dated `ms`, by default ahead of the
 * records' own operations, which the app made a moment ago.
 */
async function pushChanges(
  page: Page,
  changes: readonly Change[],
  { origin = new URL(page.url()).origin, ms = Date.now() + 60_000 } = {},
): Promise<void> {
  const action = crypto.randomUUID();
  const ops = changes.map(({ record, meta = null, content = null }, index) => ({
    id: crypto.randomUUID(),
    action,
    hlc: `${String(ms).padStart(15, '0')}:${String(index).padStart(6, '0')}:e2e-device`,
    record,
    meta,
    content,
  }));
  const reply = await page.request.post('/api/sync/push', {
    data: { ops },
    headers: { origin, 'tdl-protocol': PROTOCOL_VERSION },
  });
  expect(reply.ok()).toBe(true);
  const { results } = (await reply.json()) as { results: { status: string }[] };
  expect(results.map((r) => r.status)).toEqual(ops.map(() => 'accepted'));
}

/** A task for `addOnServer`. */
export interface ServerTask {
  title: string;
  /** The title of its list, which is made with it; by default the user's default list. */
  list?: string;
  /** The titles of its required prerequisites, which come before it in the array. */
  after?: string[];
  /** Its other fields, such as `{ deadline: '2099-01-09' }`. */
  fields?: Record<string, unknown>;
}

/**
 * Adds tasks, in this order, with the links between them, straight on the server, as another device
 * would: for tests that need many, or what takes long to enter. The open page gets them through the
 * live feed. Gives each task's ID by its title.
 */
export async function addOnServer(
  page: Page,
  tasks: readonly ServerTask[],
): Promise<(title: string) => string> {
  const me = (await (await page.request.get('/api/me')).json()) as { defaultListId: string };
  const changes: Change[] = [];
  const create = (type: string, meta: Record<string, unknown>, fields = {}): string => {
    const record = { type, id: newId() };
    changes.push({ record, meta }, ...contentOf(record, fields));
    return record.id;
  };
  const lists = new Map<string, string>();
  const ids = new Map<string, string>();
  const idOf = (title: string): string => {
    const id = ids.get(title);
    if (id === undefined) throw new Error(`No task ${title}`);
    return id;
  };
  for (const { title, list, after = [], fields } of tasks) {
    if (list !== undefined && !lists.has(list)) {
      lists.set(list, create('list', { kind: 'createList' }, { title: list }));
    }
    const listId = list === undefined ? me.defaultListId : lists.get(list);
    const id = create('task', { kind: 'createTask', listId }, { title, ...fields });
    ids.set(title, id);
    for (const prerequisite of after) {
      create('link', {
        kind: 'createLink',
        prerequisiteId: idOf(prerequisite),
        postrequisiteId: id,
      });
    }
  }
  // The server takes 500 at a time.
  for (let from = 0; from < changes.length; from += 500) {
    await pushChanges(page, changes.slice(from, from + 500));
  }
  return idOf;
}

/**
 * Moves a task (or a list) to the Trash straight on the server, as another device would, without the open
 * page losing focus (a second browser page would take it). The page gets it through the live feed.
 */
export async function trashOnServer(
  page: Page,
  id: string,
  type: 'task' | 'list' = 'task',
): Promise<void> {
  await pushChanges(page, [{ record: { type, id }, meta: { kind: 'trash', replaces: null } }]);
}

/** Chooses Delete in task detail's ⋯ menu. */
export async function deleteOpenTask(page: Page): Promise<void> {
  await taskDialog(page).getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
}

/** Opens the Trash from the sidebar (from Browse, on a phone). */
export async function openTrash(page: Page): Promise<void> {
  if ((page.viewportSize()?.width ?? Infinity) < 600) {
    await page
      .getByRole('navigation', { name: 'Tabs' })
      .getByRole('tab', { name: 'Browse' })
      .click();
    await page.getByRole('main').getByRole('link', { name: 'Trash' }).click();
  } else {
    await page
      .getByRole('navigation', { name: 'Navigation' })
      .getByRole('link', { name: 'Trash' })
      .click();
  }
  await expect(page).toHaveURL('/trash');
  await expect(page.getByRole('heading', { name: 'Trash', level: 1 })).toBeVisible();
}

/** The Trash page's row of an item, by its title. */
export function trashRow(page: Page, title: string): Locator {
  return page
    .getByRole('main')
    .getByRole('listitem')
    .filter({ has: page.getByText(title, { exact: true }) });
}

/** The quick filters under a preset's header. */
export function quickFilters(page: Page): Locator {
  return page.getByRole('banner').getByRole('group', { name: 'Quick filters' });
}

/** The advanced filter's builder: a popover on wide screens, a sheet on phones. */
export function advancedFilter(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Advanced filter', exact: true });
}

/** Opens one of a condition's boxes in the builder, and chooses in it. */
export async function chooseIn(
  page: Page,
  condition: string,
  box: string,
  choice: string,
): Promise<void> {
  await advancedFilter(page)
    .getByRole('group', { name: condition, exact: true })
    .getByRole('combobox', { name: box })
    .click();
  await page.getByRole('option', { name: choice, exact: true }).click();
}

/** Closes task detail, and waits for it to go. */
export async function closeTask(page: Page): Promise<void> {
  await taskDialog(page).getByRole('button', { name: 'Close' }).click();
  await expect(taskDialog(page)).toBeHidden();
}

/**
 * The create dialog opened from task detail's "+ Add prerequisite" or "+ Add postrequisite",
 * named for the task it links to.
 */
export function linkDialog(
  page: Page,
  direction: 'prerequisite' | 'postrequisite' = 'prerequisite',
): Locator {
  const name = direction === 'prerequisite' ? 'Add prerequisite to' : 'Add postrequisite to';
  return page.getByRole('dialog', { name: new RegExp(`^${name} `) });
}

/** The tasks the link dialog offers to link, as the title is typed. */
export function linkCandidates(dialog: Locator): Locator {
  return dialog.getByRole('list', { name: 'Link an existing task' });
}

/**
 * Links the task open in task detail to the task titled `title`, as its prerequisite or
 * postrequisite: "+ Add" opens the create dialog linked to it, and the task is chosen from its
 * matches. The dialog then closes.
 */
export async function addLink(
  page: Page,
  title: string,
  direction: 'prerequisite' | 'postrequisite' = 'prerequisite',
  kind: 'Required' | 'Preferred' = 'Required',
): Promise<void> {
  const name = direction === 'prerequisite' ? 'Add prerequisite' : 'Add postrequisite';
  await taskDialog(page).getByRole('button', { name }).click();
  const dialog = linkDialog(page, direction);
  const box = dialog.getByRole('textbox', { name: 'Task name' });
  await expect(box).toBeFocused();
  if (kind !== 'Required') await dialog.getByRole('radio', { name: kind }).click();
  await box.fill(title);
  await linkCandidates(dialog).getByRole('button', { name: title, exact: true }).click();
  // It stays open for the next by default, cleared.
  await expectTitle(box, '');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
}

/** Creates a list from the sidebar (from Browse, on a phone), ending on it. */
export async function createList(page: Page, title: string): Promise<void> {
  if ((page.viewportSize()?.width ?? Infinity) < 600) {
    await page
      .getByRole('navigation', { name: 'Tabs' })
      .getByRole('tab', { name: 'Browse' })
      .click();
  }
  // The Lists heading's + opens the field.
  await page.getByRole('button', { name: 'New list' }).click();
  const newList = page.getByRole('textbox', { name: 'New list' });
  await newList.fill(title);
  await newList.press('Enter');
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
}

/** Creates a tag from the sidebar (from Browse, on a phone), ending on its page. Returns its ID. */
export async function createTag(page: Page, title: string): Promise<string> {
  if ((page.viewportSize()?.width ?? Infinity) < 600) {
    await page
      .getByRole('navigation', { name: 'Tabs' })
      .getByRole('tab', { name: 'Browse' })
      .click();
  }
  // The Tags heading's + opens the field.
  await page.getByRole('button', { name: 'New tag' }).click();
  const newTag = page.getByRole('textbox', { name: 'New tag' });
  await newTag.fill(title);
  await newTag.press('Enter');
  await expect(page).toHaveURL(/\/presets\/tag-[^/]+\/list$/);
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  return new URL(page.url()).pathname.split('/')[2]?.replace(/^tag-/, '') ?? '';
}

/** Chooses Delete in a list's or tag's ⋮ menu in the sidebar, by keyboard. */
export async function deleteByKeyboard(page: Page, title: string): Promise<void> {
  await page
    .getByRole('navigation', { name: 'Navigation' })
    .getByRole('button', { name: `More for ${title}` })
    .press('Enter');
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).press('Enter');
}

/**
 * Makes a required link straight on the server, as another device would, even one that closes a loop,
 * which the app refuses. The server must have both tasks (see `untilOnServer`). The open page gets
 * it through the live feed.
 */
export async function linkOnServer(
  page: Page,
  prerequisiteId: string,
  postrequisiteId: string,
): Promise<void> {
  const record = { type: 'link', id: crypto.randomUUID() };
  const meta = { kind: 'createLink', prerequisiteId, postrequisiteId };
  await pushChanges(page, [{ record, meta }]);
}

/**
 * Puts a tag on a task straight on the server, as another device would. The server must have
 * both (see `untilOnServer`). The open page gets it through the live feed.
 */
export async function tagTask(page: Page, taskId: string, tagId: string): Promise<void> {
  const record = { type: 'tagging', id: crypto.randomUUID() };
  await pushChanges(page, [{ record, meta: { kind: 'createTagging', taskId, tagId } }]);
}

/** Deletes a tag straight on the server, as another device would. */
export async function deleteTagOnServer(page: Page, tagId: string): Promise<void> {
  await pushChanges(page, [{ record: { type: 'tag', id: tagId }, meta: { kind: 'deleteTag' } }]);
}

/** The tag picker, a menu on wide screens and a sheet on phones. */
export function tagPicker(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Tags', exact: true });
}

/** The picker's search box. */
export function tagSearch(page: Page): Locator {
  return tagPicker(page).getByRole('textbox', { name: 'Search or create a tag' });
}

/** A tag's checkbox in the picker. */
export function tagOption(page: Page, title: string): Locator {
  return tagPicker(page).getByRole('checkbox', { name: title, exact: true });
}

/** Opens the picker of the task open in task detail (wide screens). */
export async function openTagPicker(page: Page): Promise<void> {
  await taskDialog(page)
    .getByRole('button', { name: /^Tags: / })
    .click();
  await expect(tagSearch(page)).toBeFocused();
}

/** Opens a task on the page, ticks (or unticks) tags in its picker, and closes both. */
export async function toggleTags(page: Page, title: string, tags: string[]): Promise<void> {
  await openTask(page, title);
  await openTagPicker(page);
  for (const tag of tags) await tagOption(page, tag).click();
  await page.keyboard.press('Escape');
  await expect(tagPicker(page)).toBeHidden();
  await closeTask(page);
}

/** A task's row, on the page. */
export function taskRow(page: Page, title: string): Locator {
  return page
    .getByRole('main')
    .locator('[data-task-id]')
    .filter({ has: page.getByRole('link', { name: title, exact: true }) });
}

/** A task's rows in the tree: one for each place it is in. */
export function treeRow(page: Page, title: string): Locator {
  return page.getByRole('treeitem').filter({
    has: page.getByRole('link', { name: title, exact: true }),
  });
}

/** Folds or unfolds a row of the tree by its arrow. */
export async function pressArrow(row: Locator): Promise<void> {
  await row.locator('.q-tree__arrow').click();
}

/** The titles of the tree's rows from the top down, each after two spaces for every level below the top. */
export function treeOutline(page: Page): Promise<string[]> {
  return page.getByRole('treeitem').evaluateAll((rows) =>
    rows.map((row) => {
      const level = Number(row.getAttribute('aria-level'));
      return '  '.repeat(level - 1) + (row.querySelector('a')?.textContent ?? '').trim();
    }),
  );
}

/** Waits until the tree's rows are these (see `treeOutline`). */
export async function expectTree(page: Page, rows: string[]): Promise<void> {
  await expect.poll(() => treeOutline(page)).toEqual(rows);
}

/** The ⋮ of a task's row, on the page (not on phones). */
export function rowMore(page: Page, title: string): Locator {
  return taskRow(page, title).getByRole('button', { name: `More for ${title}`, exact: true });
}

/** Chooses an item of a task's row's ⋮ menu, on the page. */
export async function chooseInRow(page: Page, title: string, item: string): Promise<void> {
  await rowMore(page, title).click();
  await page.getByRole('menuitem', { name: item, exact: true }).click();
}

/**
 * Presses a finger on a task's title, on the page, and lets go after `ms`, having moved it down by
 * `moved` px halfway. The page needs `hasTouch`.
 */
export async function holdRow(
  page: Page,
  title: string,
  { ms = 800, moved = 0 }: { ms?: number; moved?: number } = {},
): Promise<void> {
  const box = await taskRow(page, title).getByRole('link', { name: title }).boundingBox();
  if (box === null) throw new Error(`No row for ${title}`);
  const at = { x: box.x + Math.min(box.width / 2, 20), y: box.y + box.height / 2 };
  const device = await page.context().newCDPSession(page);
  await device.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
  await page.waitForTimeout(ms / 2);
  if (moved !== 0) {
    const touchPoints = [{ ...at, y: at.y + moved }];
    await device.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints });
  }
  await page.waitForTimeout(ms / 2);
  await device.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await device.detach();
}

/** The tags shown on a task's row, on the page. */
export function rowTags(page: Page, title: string): Locator {
  return taskRow(page, title).getByRole('group', { name: 'Tags' });
}

/** Chooses an item of a linked task's ⋮ menu, in the open task's detail. */
export async function chooseForLink(page: Page, title: string, item: string): Promise<void> {
  await taskDialog(page)
    .getByRole('button', { name: `More for ${title}` })
    .click();
  await page.getByRole('menuitem', { name: item, exact: true }).click();
}

/**
 * Turns on showing completed tasks on the page (hidden by default), from the header's ⋯ menu.
 */
export async function showCompleted(page: Page): Promise<void> {
  await page.getByRole('banner').getByRole('button', { name: 'More' }).click();
  const toggle = page.getByRole('menuitemcheckbox', { name: 'Show completed tasks' });
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(toggle).toBeHidden();
}

/** Adds a task to the list on the page, through the create dialog. */
export async function addTask(page: Page, title: string): Promise<void> {
  await createThroughDialog(page, title);
  await expect(page.getByRole('link', { name: title, exact: true })).toBeVisible();
}

/**
 * Invites `username` with `role` from the sharing dialog of the list or task on the page, waits
 * until what it shares has reached the server, and dismisses its Undo notice, so the invitation
 * is sent.
 */
export async function invite(
  page: Page,
  username: string,
  role: 'Editor' | 'Commenter' | 'Viewer',
): Promise<void> {
  await page.getByRole('button', { name: 'Share' }).click();
  const dialog = page.getByRole('dialog', { name: 'Share' });
  await dialog.getByRole('textbox', { name: 'Username' }).fill(username);
  await dialog.getByRole('radio', { name: role }).click();
  await dialog.getByRole('button', { name: 'Invite' }).click();
  const invited = dialog
    .getByRole('region', { name: 'People with access' })
    .getByRole('listitem')
    .filter({ hasText: username });
  await expect(invited).toContainText('Invited, waiting to accept');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
  // The list or task may still be on its way, and the server refuses an invitation to one it
  // doesn't have. (Hidden from assistive technology while task detail is open.)
  const sync = page.getByRole('status', { name: 'Sync status', includeHidden: true });
  await expect(sync).toContainText('Synced');
  await expect(sync).not.toContainText('waiting');
  await waitForApplied(page);
}

/** Accepts the invitation from `inviter`, ending on what it shares. */
export async function acceptInvitation(page: Page, inviter: string): Promise<void> {
  await page.getByRole('link', { name: 'Invitations' }).click();
  await expect(page).toHaveURL('/invitations');
  await page.getByRole('button', { name: `Accept the invitation from ${inviter}` }).click();
  await expect(page).toHaveURL(/\/(presets|tasks)\//);
}

/**
 * Alice (`page`) shares a list with bob, who gets his own browser; both open its task. Their
 * usernames are `<name>-alice` and `<name>-bob`.
 */
export async function shareTask(
  browser: Browser,
  page: Page,
  signUp: (page: Page, username: string) => Promise<void>,
  name: string,
  { title = 'Paint fence', role = 'Editor' }: { title?: string; role?: 'Editor' | 'Viewer' } = {},
): Promise<{ bob: Page; taskId: string }> {
  const bobContext = await browser.newContext();
  const bob = await bobContext.newPage();
  await signUp(bob, `${name}-bob`);
  await signUp(page, `${name}-alice`);
  await createList(page, 'House');
  await addTask(page, title);
  await invite(page, `${name}-bob`, role);
  await acceptInvitation(bob, `${name}-alice`);
  await openTask(bob, title);
  await openTask(page, title);
  return { bob, taskId: openTaskId(page) };
}

/** The open task's Activity section. */
export function activity(page: Page): Locator {
  return taskDialog(page).getByRole('region', { name: 'Activity' });
}

/** The changes the open task's Activity shows, newest first (see `showChanges`). */
export function activityEntries(page: Page): Locator {
  return activity(page).getByRole('listitem');
}

/** Turns on Show changes in the open task's Activity. */
export async function showChanges(page: Page): Promise<void> {
  const toggle = activity(page).getByRole('checkbox', { name: 'Show changes' });
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
}

type Rgba = [number, number, number, number];

/**
 * Parses a computed colour: `rgb()` or `rgba()`, or `color(srgb …)`, which Chromium gives for a
 * `color-mix()` (Quasar's captions and side sections). Throws on any other, never guessing black.
 */
function parseColour(css: string): Rgba {
  const [, form, body = ''] = /^(rgba?|color)\((?:srgb )?([^)]+)\)$/.exec(css) ?? [];
  const [r = NaN, g = NaN, b = NaN, a = 1] = body.split(/[\s,/]+/).map(Number);
  if (form === undefined || [r, g, b, a].some(Number.isNaN)) {
    throw new Error(`Can't read the colour ${css}`);
  }
  // `color(srgb …)` gives each channel from 0 to 1.
  const scale = form === 'color' ? 255 : 1;
  return [r * scale, g * scale, b * scale, a];
}

/** `top` laid over the opaque `under`. */
function over(top: Rgba, under: Rgba): Rgba {
  const a = top[3];
  return [0, 1, 2].map((i) => (top[i] ?? 0) * a + (under[i] ?? 0) * (1 - a)).concat(1) as Rgba;
}

/** WCAG's contrast ratio of two opaque colours. */
function contrast(x: Rgba, y: Rgba): number {
  const luminance = (c: Rgba): number => {
    const [r, g, b] = c.slice(0, 3).map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
  };
  const [light, dark] = [luminance(x), luminance(y)].sort((p, q) => q - p);
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
}

const WHITE: Rgba = [255, 255, 255, 1];
const BLACK: Rgba = [0, 0, 0, 1];

/**
 * The lowest contrast of some text against what's behind it: the backgrounds of the elements it
 * sits in, over the body's colour, or over white and black for the photo. Or that of a button's
 * `edge` (an outlined one's, which Quasar draws in its `::before`) or `fill`, against what it's on.
 */
export async function lowestContrast(
  element: Locator,
  part: 'text' | 'edge' | 'fill' = 'text',
): Promise<number> {
  const seen = await element.evaluate((element, part) => {
    // The photo covers the body's colour, so only the layers above the body count.
    const photo = getComputedStyle(document.body).backgroundImage !== 'none';
    const top = photo ? document.body : null;
    const layers: string[] = [];
    const first = part === 'text' ? element : element.parentElement;
    for (let node = first; node !== top; node = node.parentElement) {
      if (node === null) break;
      layers.push(getComputedStyle(node).backgroundColor);
    }
    const color = {
      text: () => getComputedStyle(element).color,
      edge: () => getComputedStyle(element, '::before').borderTopColor,
      fill: () => getComputedStyle(element).backgroundColor,
    }[part]();
    return { color, layers, photo };
  }, part);
  const bottoms = seen.photo ? [WHITE, BLACK] : [WHITE];
  return Math.min(
    ...bottoms.map((bottom) => {
      // From the page's canvas up to the message.
      const behind = seen.layers.reduceRight(
        (under, layer) => over(parseColour(layer), under),
        bottom,
      );
      return contrast(over(parseColour(seen.color), behind), behind);
    }),
  );
}

function fromSetup(name: string): string {
  const value = process.env[name];
  if (value === undefined) throw new Error(`${name} is not set: is e2e/global-setup.ts running?`);
  return value;
}

interface PersonName {
  givenName: string;
  familyName: string;
}

interface Fixtures {
  /**
   * Signs up `username` through the sign-up page, ending logged in on Inbox, their default list. Their
   * name is `name`, or by default their username and "Tester".
   */
  signUp: (page: Page, username: string, name?: PersonName) => Promise<void>;
  /**
   * As `signUp`, but the account is made by a request, which is faster: for tests that aren't
   * about a spec's scenario or about signing up.
   */
  signUpByRequest: (page: Page, username: string, name?: PersonName) => Promise<void>;
  /** Moves the expiry of every session of `username` into the past. */
  expireSession: (username: string) => Promise<void>;
  /** The content changes (`{ field, value, replaces }`) the server holds for a record, oldest first. */
  contentChanges: (recordId: string) => Promise<unknown[]>;
  /** Whether the server holds the task or list as trashed. */
  trashed: (type: 'task' | 'list', id: string) => Promise<boolean>;
  /** Whether the server still holds the task or list: false once it's permanently deleted. */
  exists: (type: 'task' | 'list', id: string) => Promise<boolean>;
  /**
   * Stores a setting of `username`'s account as another device would have, without the server's
   * validation (it refuses, e.g., a time zone it doesn't know). Takes effect when the app next loads.
   */
  insertSettingOp: (username: string, field: string, value: unknown) => Promise<void>;
  /**
   * Gives `username` a saved preset as another device would have, last in their order. Gives its ID.
   * Shows when the app next loads, or as its live feed next brings something.
   */
  insertSaved: (
    username: string,
    title: string,
    saved?: { base?: BasePreset; view?: Partial<PresetView> },
  ) => Promise<string>;
}

export const test = base.extend<Fixtures, { db: Db }>({
  baseURL: async ({}, use) => {
    await use(fromSetup('TDL_E2E_BASE_URL'));
  },
  db: [
    async ({}, use) => {
      const handle = createDb(fromSetup('TDL_E2E_DATABASE_URL'));
      await use(handle.db);
      await handle.close();
    },
    { scope: 'worker' },
  ],
  signUp: async ({}, use) => {
    await use(async (page, username, name = { givenName: username, familyName: 'Tester' }) => {
      await page.goto('/signup');
      await page.getByLabel('Username').fill(username);
      await page.getByLabel('Email').fill(`${username}@example.com`);
      await page.getByLabel('Password').fill(PASSWORD);
      await page.getByLabel('Given name').fill(name.givenName);
      await page.getByLabel('Family name').fill(name.familyName);
      await page.getByRole('checkbox', { name: 'I accept the terms of service' }).click();
      await page.getByRole('button', { name: 'Sign up' }).click();
      await expect(page).toHaveURL(homeUrl);
      await openInbox(page);
    });
  },
  signUpByRequest: async ({}, use) => {
    await use(async (page, username, name = { givenName: username, familyName: 'Tester' }) => {
      // The page may still be blank, so the server's origin comes from the setup.
      const origin = new URL(fromSetup('TDL_E2E_BASE_URL')).origin;
      // The context's request, so that the session's cookie is the page's.
      const reply = await page.context().request.post('/api/auth/sign-up/email', {
        data: {
          username,
          email: `${username}@example.com`,
          password: PASSWORD,
          ...name,
          acceptTerms: true,
        },
        headers: { origin },
      });
      if (!reply.ok()) throw new Error(`Sign-up of ${username} failed: ${await reply.text()}`);
      const { user } = (await reply.json()) as { user: { id: string } };
      // The sign-up form stores the device's time zone; without it the account would be in UTC.
      const timeZone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
      const settings = { type: 'settings', id: user.id };
      await pushChanges(page, contentOf(settings, { timeZone }), { origin, ms: Date.now() });
      await openInbox(page);
      // The heading shows before the first sync has brought the list; this button shows after.
      await expect(
        page.getByRole('main').getByRole('button', { name: 'Add task', exact: true }),
      ).toBeVisible();
    });
  },
  expireSession: async ({ db }, use) => {
    await use((username) => expireSessions(db, username));
  },
  contentChanges: async ({ db }, use) => {
    await use((recordId) => contentChangesOf(db, recordId));
  },
  trashed: async ({ db }, use) => {
    await use((type, id) => trashedOn(db, type, id));
  },
  exists: async ({ db }, use) => {
    await use((type, id) => existsOn(db, type, id));
  },
  insertSaved: async ({ insertSettingOp }, use) => {
    const orders = new Map<string, string[]>();
    await use(async (username, title, { base = 'all', view = {} } = {}) => {
      const id = crypto.randomUUID();
      const order = [...(orders.get(username) ?? []), id];
      orders.set(username, order);
      await insertSettingOp(username, `saved.${id}.base`, base);
      await insertSettingOp(username, `saved.${id}.view`, { ...defaultPresetView(base), ...view });
      await insertSettingOp(username, 'savedOrder', order);
      await insertSettingOp(username, `saved.${id}.title`, title);
      return id;
    });
  },
  insertSettingOp: async ({ db }, use) => {
    await use(async (username, field, value) => {
      await insertSettingOp(db, await userIdOf(db, username), field, value);
    });
  },
});
