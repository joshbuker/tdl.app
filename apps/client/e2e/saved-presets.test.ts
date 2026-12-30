import type { Locator, Page } from '@playwright/test';
import {
  addTask,
  createList,
  deleteByKeyboard,
  expect,
  logIn,
  openNewTask,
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
    signUp,
    insertSaved,
  }) => {
    const user = `saved-menu-${width}`;
    await signUp(page, user);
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
    signUp,
    insertSaved,
  }) => {
    const user = `saved-open-${width}`;
    await signUp(page, user);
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

test('one can be dragged to a new place', async ({ page, signUp, insertSaved }) => {
  await signUp(page, 'saved-drag');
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

test('by keyboard, focus moves on as each is deleted', async ({ page, signUp, insertSaved }) => {
  await signUp(page, 'saved-focus');
  for (const title of ['Calls', 'Errands', 'Later']) await insertSaved('saved-focus', title);
  await page.goto('/presets/inbox/list');
  await deleteByKeyboard(page, 'Errands');
  await expect(entries(page).filter({ hasText: 'Later' })).toBeFocused();
  await deleteByKeyboard(page, 'Later');
  await expect(entries(page).filter({ hasText: 'Calls' })).toBeFocused();
  await deleteByKeyboard(page, 'Calls');
  await expect(navigation(page).getByLabel('New saved filter')).toBeFocused();
});

test('one made on Upcoming shows days, and is found by search', async ({
  page,
  signUp,
  insertSaved,
  contentChanges,
}) => {
  await signUp(page, 'saved-upcoming');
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
  signUp,
  insertSaved,
  insertSettingOp,
}) => {
  const user = 'saved-elsewhere';
  await signUp(page, user);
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
  signUp,
  insertSaved,
}) => {
  await signUp(page, 'saved-base-gone');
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
  signUp,
  insertSaved,
  insertSettingOp,
}) => {
  await signUp(page, 'saved-long');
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
