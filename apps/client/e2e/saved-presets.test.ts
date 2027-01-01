import type { Locator, Page } from '@playwright/test';
import {
  addTask,
  advancedFilter,
  createList,
  deleteByKeyboard,
  expect,
  expectTitle,
  logIn,
  openCreateDialog,
  createDialog,
  openNewTask,
  openTask,
  quickFilters,
  taskDialog,
  closeTask,
  searchField,
  searchResults,
  setTaskFields,
  test,
  trashOnServer,
  undoNotice,
  untilOnServer,
} from './fixtures.ts';

// Saved presets beyond the Filtering and sorting spec's scenarios: in the sidebar and in Browse.

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 720 };
const DEVICES = [
  ['desktop', DESKTOP],
  ['a phone', PHONE],
] as const;

/** Where the entries are: the sidebar, or Browse on phones. */
const navigation = (page: Page): Locator => page.getByRole('navigation', { name: 'Navigation' });
const entries = (page: Page): Locator =>
  navigation(page).locator('[data-saved-id]').getByRole('link');
/** Their titles, without the icons' names. */
const titles = (page: Page): Locator => entries(page).locator('.q-item__section--main');

async function choose(page: Page, title: string, item: string): Promise<void> {
  await navigation(page)
    .getByRole('button', { name: `More for ${title}` })
    .click();
  await page.getByRole('menuitem', { name: item, exact: true }).click();
}

async function undo(page: Page): Promise<void> {
  await undoNotice(page).getByRole('button', { name: 'Undo' }).click();
}

for (const [device, viewport] of DEVICES) {
  const width = String(viewport.width);
  const home = viewport === PHONE ? '/browse' : '/presets/inbox/list';

  test(`on ${device}, each is renamed, moved and deleted, with Undo`, async ({
    page,
    signUpByRequest,
    insertSaved,
  }) => {
    const user = `saved-menu-${width}`;
    await signUpByRequest(page, user);
    for (const title of ['Calls', 'Errands', 'Later']) await insertSaved(user, title);
    await page.setViewportSize(viewport);
    await page.goto(home);
    await expect(titles(page)).toHaveText(['Calls', 'Errands', 'Later']);

    await navigation(page).getByRole('button', { name: 'More for Errands' }).click();
    // No Color and icon, and no Share.
    await expect(page.getByRole('menuitem')).toHaveCount(4);
    for (const item of ['Rename', 'Move up', 'Move down', 'Delete']) {
      await expect(page.getByRole('menuitem', { name: item, exact: true })).toBeVisible();
    }
    await page.getByRole('menuitem', { name: 'Rename' }).click();
    const field = page.getByRole('textbox', { name: 'Rename Errands' });
    await expect(field).toBeFocused();
    await field.fill('');
    await field.press('Enter');
    await expect(navigation(page).getByRole('alert')).toBeVisible();
    await field.fill('Shops');
    await field.press('Enter');
    await expect(titles(page)).toHaveText(['Calls', 'Shops', 'Later']);
    await expect(navigation(page).getByRole('button', { name: 'More for Shops' })).toBeFocused();
    await expect(undoNotice(page)).toContainText('Shops');
    await undo(page);
    await expect(titles(page)).toHaveText(['Calls', 'Errands', 'Later']);

    await choose(page, 'Errands', 'Move down');
    await expect(titles(page)).toHaveText(['Calls', 'Later', 'Errands']);
    await undo(page);
    await expect(titles(page)).toHaveText(['Calls', 'Errands', 'Later']);

    await choose(page, 'Errands', 'Delete');
    await expect(titles(page)).toHaveText(['Calls', 'Later']);
    await undo(page);
    await expect(titles(page)).toHaveText(['Calls', 'Errands', 'Later']);
    await page.reload();
    await expect(titles(page)).toHaveText(['Calls', 'Errands', 'Later']);
  });

  test(`on ${device}, one that is open is left before it is deleted, and Undo brings it back`, async ({
    page,
    signUpByRequest,
    insertSaved,
  }) => {
    const user = `saved-open-${width}`;
    await signUpByRequest(page, user);
    const id = await insertSaved(user, 'Calls');
    await page.setViewportSize(viewport);
    await page.goto(home);
    await entries(page).click();
    await expect(page).toHaveURL(`/presets/saved-${id}/list`);
    await expect(page.getByRole('heading', { name: 'Calls', level: 1 })).toBeVisible();
    if (viewport === PHONE) await page.goto('/browse');
    await choose(page, 'Calls', 'Delete');
    if (viewport !== PHONE) {
      await expect(page).toHaveURL('/presets/today/list');
      await expect(navigation(page).getByRole('link', { name: 'Today' })).toBeFocused();
    }
    await expect(entries(page)).toHaveCount(0);
    await undo(page);
    await expect(titles(page)).toHaveText(['Calls']);
    await entries(page).click();
    await expect(page.getByRole('heading', { name: 'Calls', level: 1 })).toBeVisible();
  });
}

test('one can be dragged to a new place', async ({ page, signUpByRequest, insertSaved }) => {
  await signUpByRequest(page, 'saved-drag');
  for (const title of ['Calls', 'Errands', 'Later']) await insertSaved('saved-drag', title);
  await page.goto('/presets/inbox/list');
  await expect(titles(page)).toHaveText(['Calls', 'Errands', 'Later']);
  await entries(page)
    .filter({ hasText: 'Later' })
    .dragTo(entries(page).filter({ hasText: 'Calls' }));
  await expect(titles(page)).toHaveText(['Later', 'Calls', 'Errands']);
  await undo(page);
  await expect(titles(page)).toHaveText(['Calls', 'Errands', 'Later']);
});

test('by keyboard, focus moves on as each is deleted', async ({
  page,
  signUpByRequest,
  insertSaved,
}) => {
  await signUpByRequest(page, 'saved-focus');
  for (const title of ['Calls', 'Errands', 'Later']) await insertSaved('saved-focus', title);
  await page.goto('/presets/inbox/list');
  // They can arrive in more than one sync, and where focus goes depends on what is there.
  await expect(titles(page)).toHaveText(['Calls', 'Errands', 'Later']);
  await deleteByKeyboard(page, 'Errands');
  await expect(entries(page).filter({ hasText: 'Later' })).toBeFocused();
  await deleteByKeyboard(page, 'Later');
  await expect(entries(page).filter({ hasText: 'Calls' })).toBeFocused();
  await deleteByKeyboard(page, 'Calls');
  await expect(navigation(page).getByRole('button', { name: 'New filter' })).toBeFocused();
});

test('one made on Upcoming shows days, and is found by search', async ({
  page,
  signUpByRequest,
  insertSaved,
  contentChanges,
}) => {
  await signUpByRequest(page, 'saved-upcoming');
  const id = await openNewTask(page, 'Paint fence');
  await closeTask(page);
  await untilOnServer(contentChanges, id);
  await setTaskFields(page, id, { schedule: '2090-05-05' });
  await insertSaved('saved-upcoming', 'Soon', { base: 'upcoming' });
  await page.goto('/presets/all/list?search=');
  await searchField(page).fill('soon');
  await searchResults(page).getByRole('option', { name: /Soon/ }).first().click();
  await expect(page.getByRole('heading', { name: 'Soon', level: 1 })).toBeVisible();
  await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveCount(1);
  await expect(page.getByRole('main').getByRole('link', { name: 'Paint fence' })).toBeVisible();
});

test('deleted on another device while it is open, a tab and the start, nothing breaks', async ({
  page,
  browser,
  signUpByRequest,
  insertSaved,
  insertSettingOp,
}) => {
  const user = 'saved-elsewhere';
  await signUpByRequest(page, user);
  const context = await browser.newContext({ viewport: DESKTOP });
  const other = await context.newPage();
  await logIn(other, user);
  const id = await insertSaved(user, 'Calls');
  const preset = `saved-${id}`;
  await insertSettingOp(user, 'start', { preset, page: null });
  await insertSettingOp(user, 'tabs', [
    { kind: 'preset', preset, page: null },
    { kind: 'preset', preset: 'inbox', page: null },
  ]);
  await page.setViewportSize(PHONE);
  // The app opens on the start it last knew: this one is here once the tabs, stored after it, are.
  const tabs = page.getByRole('navigation', { name: 'Tabs' });
  await page.goto('/browse');
  await expect(tabs.getByRole('tab', { name: 'Calls' })).toBeVisible();
  await page.goto('/');
  await expect(page).toHaveURL(`/presets/${preset}/list`);
  await expect(tabs.getByRole('tab', { name: 'Calls' })).toBeVisible();

  await other.goto('/presets/inbox/list');
  await choose(other, 'Calls', 'Delete');
  await expect(entries(other)).toHaveCount(0);

  await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
  await expect(tabs.getByRole('tab', { name: 'Calls' })).toHaveCount(0);
  // A page that isn't built yet says so too, not that it's coming.
  await page.goto(`/presets/${preset}/calendar`);
  await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
  await page.goto('/');
  await expect(page).toHaveURL('/presets/inbox/list');
  await context.close();
});

test('one whose list was deleted says so, and can still be deleted', async ({
  page,
  signUpByRequest,
  insertSaved,
}) => {
  await signUpByRequest(page, 'saved-base-gone');
  await createList(page, 'House');
  await addTask(page, 'Paint fence');
  const list = /list-([^/]+)/.exec(page.url())?.[1] ?? '';
  const id = await insertSaved('saved-base-gone', 'Fences', { base: `list-${list}` });
  await page.goto(`/presets/saved-${id}/list`);
  await expect(page.getByRole('main').getByRole('link', { name: 'Paint fence' })).toBeVisible();
  await trashOnServer(page, list, 'list');
  await expect(page.getByRole('main').getByRole('alert')).toContainText('list');
  await choose(page, 'Fences', 'Delete');
  await expect(page).toHaveURL('/presets/today/list');
  await expect(entries(page)).toHaveCount(0);
});

test('at 320 px with large text, a long name fits', async ({
  page,
  signUpByRequest,
  insertSaved,
  insertSettingOp,
}) => {
  await signUpByRequest(page, 'saved-long');
  const title = 'Everything to do before the long holiday begins';
  await insertSaved('saved-long', title);
  await insertSettingOp('saved-long', 'textScale', 1.5);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/browse');
  await expect(titles(page)).toHaveText([title]);
  await expect(navigation(page).getByRole('button', { name: `More for ${title}` })).toBeInViewport({
    ratio: 1,
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

// Saving from a preset, and making a new one.

const saveDialog = (page: Page): Locator =>
  page.getByRole('dialog', { name: 'Save as new filter', exact: true });
const newDialog = (page: Page): Locator =>
  page.getByRole('dialog', { name: 'New filter', exact: true });
const row = (page: Page, name: string): Locator =>
  quickFilters(page).getByRole('button', { name, exact: true });
const tasks = (page: Page): Locator =>
  page.getByRole('main').locator('[data-task-id]').getByRole('link');
const heading = (page: Page, name: string): Locator =>
  page.getByRole('heading', { name, level: 1, exact: true });

async function hideBlocked(page: Page): Promise<void> {
  await row(page, 'Next up').click();
  await expect(row(page, 'Next up')).toHaveAttribute('aria-pressed', 'true');
}

for (const [device, viewport] of DEVICES) {
  const width = String(viewport.width);

  test(`on ${device}, saving from All tasks resets it and opens the new one, and Undo goes back`, async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, `saved-from-${width}`);
    await addTask(page, 'Paint fence');
    await page.setViewportSize(viewport);
    await page.goto('/presets/all/list');
    await expect(row(page, 'Save')).toHaveCount(0);
    await hideBlocked(page);
    await row(page, 'Save').click();
    const name = saveDialog(page).getByRole('textbox', { name: 'Name' });
    await expect(name).toBeFocused();
    await name.press('Enter');
    await expect(saveDialog(page).getByRole('alert')).toBeVisible();
    await name.fill('Ready');
    await name.press('Enter');

    await expect(saveDialog(page)).toBeHidden();
    await expect(heading(page, 'Ready')).toBeVisible();
    await expect(row(page, 'Next up')).toHaveAttribute('aria-pressed', 'true');
    await expect(row(page, 'Save')).toHaveCount(0);
    await undo(page);
    await expect(page).toHaveURL('/presets/all/list');
    await expect(row(page, 'Next up')).toHaveAttribute('aria-pressed', 'true');

    // Again, kept this time.
    await row(page, 'Save').click();
    await saveDialog(page).getByRole('textbox', { name: 'Name' }).fill('Ready');
    await saveDialog(page).getByRole('button', { name: 'Save' }).click();
    await expect(heading(page, 'Ready')).toBeVisible();
    await page.goto('/presets/all/list');
    await expect(row(page, 'Next up')).toHaveAttribute('aria-pressed', 'false');
  });

  test(`on ${device}, a new filter is built from nothing`, async ({ page, signUpByRequest }) => {
    await signUpByRequest(page, `saved-new-${width}`);
    await addTask(page, 'Call plumber');
    await addTask(page, 'Paint fence');
    await page.setViewportSize(viewport);
    await page.goto(viewport === PHONE ? '/browse' : '/presets/all/list');
    await navigation(page).getByRole('button', { name: 'New filter' }).click();
    const dialog = newDialog(page);
    const name = dialog.getByRole('textbox', { name: 'Name' });
    await expect(name).toBeFocused();
    // Another preset starts with its own filters.
    await dialog.getByRole('combobox', { name: 'Tasks from' }).click();
    await page.getByRole('option', { name: 'Today', exact: true }).click();
    await expect(dialog.getByRole('group', { name: /^Condition/ })).toHaveCount(1);
    await dialog.getByRole('combobox', { name: 'Tasks from' }).click();
    await page.getByRole('option', { name: 'All tasks', exact: true }).click();
    await expect(dialog.getByRole('group', { name: /^Condition/ })).toHaveCount(0);

    await dialog.getByRole('button', { name: 'Add condition' }).click();
    const one = dialog.getByRole('group', { name: 'Condition 1 of 1', exact: true });
    await one.getByRole('combobox', { name: 'Field' }).click();
    await page.getByRole('option', { name: 'Title', exact: true }).click();
    await one.getByRole('textbox', { name: 'Text' }).fill('call');
    // It needs a name.
    await dialog.getByRole('button', { name: 'Create' }).click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await name.fill('Calls');
    await dialog.getByRole('button', { name: 'Create' }).click();
    await expect(dialog).toBeHidden();
    await expect(heading(page, 'Calls')).toBeVisible();
    await expect(tasks(page)).toHaveText(['Call plumber']);
    await expect(row(page, 'Filter: 1 condition')).toBeVisible();
    await expect(row(page, 'Reset')).toHaveCount(0);
  });

  test(`on ${device}, Cancel in New filter stores nothing`, async ({ page, signUpByRequest }) => {
    await signUpByRequest(page, `saved-cancel-${width}`);
    await page.setViewportSize(viewport);
    await page.goto(viewport === PHONE ? '/browse' : '/presets/all/list');
    const add = navigation(page).getByRole('button', { name: 'New filter' });
    await add.press('Enter');
    await newDialog(page).getByRole('textbox', { name: 'Name' }).fill('Calls');
    await newDialog(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(newDialog(page)).toBeHidden();
    await expect(add).toBeFocused();
    await expect(entries(page)).toHaveCount(0);
  });
}

test('text typed in the builder just before Save is kept', async ({
  page,
  signUpByRequest,
  insertSaved,
}) => {
  await signUpByRequest(page, 'saved-typing');
  await addTask(page, 'Call plumber');
  await addTask(page, 'Paint fence');
  await insertSaved('saved-typing', 'Mine', {
    view: {
      filterAdvanced: { match: 'all', items: [{ field: 'title', op: 'contains', text: 'x' }] },
    },
  });
  await page.goto('/presets/inbox/list');
  await entries(page).click();
  await row(page, 'Filter: 1 condition').click();
  const text = advancedFilter(page).getByRole('textbox', { name: 'Text' });
  await text.fill('fence');
  await expect(row(page, 'Save')).toBeVisible();
  await text.fill('plumber');
  await row(page, 'Save').click();
  await expect(row(page, 'Save')).toHaveCount(0);
  await expect(tasks(page)).toHaveText(['Call plumber']);
  await expect(undoNotice(page)).toContainText('Mine');
  await page.reload();
  await expect(tasks(page)).toHaveText(['Call plumber']);
  // Nothing is left to reset.
  await expect(row(page, 'Reset')).toHaveCount(0);
});

test('saving a changed one as a new filter puts it back, from ⋯ and the palette', async ({
  page,
  signUpByRequest,
  insertSaved,
}) => {
  await signUpByRequest(page, 'saved-again');
  await insertSaved('saved-again', 'First');
  await page.goto('/presets/inbox/list');
  await entries(page).click();
  await hideBlocked(page);
  await page.getByRole('banner').getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Save as new filter…' }).click();
  await saveDialog(page).getByRole('textbox', { name: 'Name' }).fill('Second');
  await page.keyboard.press('Enter');
  await expect(heading(page, 'Second')).toBeVisible();
  await expect(titles(page)).toHaveText(['First', 'Second']);
  await entries(page).filter({ hasText: 'First' }).click();
  await expect(heading(page, 'First')).toBeVisible();
  await expect(row(page, 'Next up')).toHaveAttribute('aria-pressed', 'false');

  for (const [typed, command, dialog] of [
    ['save as new', 'Save as new filter…', saveDialog(page)],
    ['new filter', 'New filter', newDialog(page)],
  ] as const) {
    await page.keyboard.press('Control+k');
    await searchField(page).fill(typed);
    await searchResults(page).getByRole('option', { name: command, exact: true }).click();
    await expect(dialog.getByRole('textbox', { name: 'Name' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  }
});

test('a new task on one made on a list goes to that list', async ({
  page,
  signUpByRequest,
  insertSaved,
}) => {
  await signUpByRequest(page, 'saved-add');
  await createList(page, 'House');
  const list = /list-([^/]+)/.exec(page.url())?.[1] ?? '';
  const id = await insertSaved('saved-add', 'Fences', { base: `list-${list}` });
  await page.goto(`/presets/saved-${id}/list`);
  await expect(heading(page, 'Fences')).toBeVisible();
  await openCreateDialog(page);
  const name = createDialog(page).getByRole('textbox', { name: 'Task name' });
  await name.fill('Paint fence');
  await name.press('Enter');
  await expectTitle(name, '');
  await page.keyboard.press('Escape');
  await openTask(page, 'Paint fence');
  await expect(taskDialog(page).getByRole('button', { name: 'List: House' })).toBeVisible();
});

test('by keyboard alone, one is saved, and focus stays on the page', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'saved-keys');
  await addTask(page, 'Paint fence');
  await page.goto('/presets/all/list');
  await hideBlocked(page);
  await row(page, 'Save').press('Enter');
  await expect(saveDialog(page).getByRole('textbox', { name: 'Name' })).toBeFocused();
  await page.keyboard.type('Ready');
  await page.keyboard.press('Enter');
  await expect(heading(page, 'Ready')).toBeVisible();
  await expect(saveDialog(page)).toBeHidden();
  await expect(quickFilters(page).locator('button:focus')).toHaveCount(1);
  // Changed and saved again, at once: focus goes to the row's first.
  await row(page, 'Next up').press('Enter');
  await row(page, 'Save').press('Enter');
  await expect(row(page, 'Save')).toHaveCount(0);
  await expect(quickFilters(page).locator('button:focus')).toHaveCount(1);
});

test('at 320 px with large text, both dialogs fit', async ({
  page,
  signUpByRequest,
  insertSettingOp,
}) => {
  await signUpByRequest(page, 'saved-small');
  await insertSettingOp('saved-small', 'textScale', 1.5);
  await page.setViewportSize({ width: 320, height: 560 });
  await page.goto('/browse');
  await navigation(page).getByRole('button', { name: 'New filter' }).click();
  await newDialog(page).getByRole('button', { name: 'Add condition' }).click();
  await expect(newDialog(page).getByRole('button', { name: 'Create' })).toBeInViewport({
    ratio: 1,
  });
  const wide = () =>
    page
      .getByRole('dialog')
      .evaluate((dialog) =>
        [...dialog.querySelectorAll('*')].some((el) => el.getBoundingClientRect().right > 321),
      );
  expect(await wide()).toBe(false);
  await page.keyboard.press('Escape');
  await expect(newDialog(page)).toBeHidden();
  await page.goto('/presets/all/list');
  await hideBlocked(page);
  await row(page, 'Save').click();
  await expect(saveDialog(page).getByRole('button', { name: 'Save' })).toBeInViewport({ ratio: 1 });
  expect(await wide()).toBe(false);
});

test('in New filter, Enter in a condition creates nothing, and a missing name is shown', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'saved-enter');
  await page.setViewportSize({ width: 390, height: 560 });
  await page.goto('/browse');
  await navigation(page).getByRole('button', { name: 'New filter' }).click();
  const dialog = newDialog(page);
  const name = dialog.getByRole('textbox', { name: 'Name' });
  for (let i = 0; i < 5; i++) await dialog.getByRole('button', { name: 'Add condition' }).click();
  const last = dialog.getByRole('group', { name: 'Condition 5 of 5', exact: true });
  await last.getByRole('combobox', { name: 'Field' }).click();
  await page.getByRole('option', { name: 'Title', exact: true }).click();
  const text = last.getByRole('textbox', { name: 'Text' });
  await text.fill('call');
  await expect(name).not.toBeInViewport();
  await text.press('Enter');
  await expect(text).toBeFocused();
  await expect(dialog.getByRole('alert')).toHaveCount(0);

  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(name).toBeFocused();
  await expect(dialog.getByRole('alert')).toBeInViewport();
  await name.fill('Calls');
  await text.press('Enter');
  await expect(dialog).toBeVisible();
  await name.press('Enter');
  await expect(heading(page, 'Calls')).toBeVisible();
});

test('one made here, then deleted on another device, says it is gone', async ({
  page,
  browser,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'saved-made-gone');
  const context = await browser.newContext({ viewport: DESKTOP });
  const other = await context.newPage();
  await logIn(other, 'saved-made-gone');
  await page.goto('/presets/all/list');
  await hideBlocked(page);
  await row(page, 'Save').click();
  await saveDialog(page).getByRole('textbox', { name: 'Name' }).fill('Ready');
  await page.keyboard.press('Enter');
  await expect(heading(page, 'Ready')).toBeVisible();
  const made = new URL(page.url()).pathname;
  // Its notice ends, and it reaches the other device.
  await expect(entries(other)).toHaveCount(1, { timeout: 15_000 });
  await choose(other, 'Ready', 'Delete');
  await expect(entries(page)).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
  await expect(page).toHaveURL(made);
  await context.close();
});
