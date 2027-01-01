import type { Locator, Page } from '@playwright/test';
import {
  addOnServer,
  closeTask,
  expect,
  openNewTask,
  quickFilters,
  setTaskFields,
  test,
  untilOnServer,
} from './fixtures.ts';

// The Sort button and its menu, beyond the Filtering and sorting spec's scenarios: a popover on
// wide screens and a sheet on phones, quick taps, the keyboard and focus, and small windows.

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 720 };
/** Beside the sidebar, too narrow for Sort in the header. */
const NARROW = { width: 700, height: 720 };

const sortMenu = (page: Page): Locator => page.getByRole('dialog', { name: 'Sort', exact: true });
const more = (page: Page): Locator =>
  page.getByRole('banner').getByRole('button', { name: 'More', exact: true });
const sortItem = (page: Page): Locator => page.getByRole('menuitem', { name: /^Sort/ });
const sortButton = (page: Page): Locator =>
  page.getByRole('banner').getByRole('button', { name: /^Sort/ });

/** Whether Sort is in ⋯ at this window's width. */
const inMore = (page: Page): boolean => (page.viewportSize()?.width ?? Infinity) < 840;

async function openSort(page: Page): Promise<Locator> {
  if (inMore(page)) {
    await more(page).click();
    await sortItem(page).click();
    await expect(sortItem(page)).toBeHidden();
  } else await sortButton(page).click();
  await expect(sortMenu(page)).toBeVisible();
  return sortMenu(page);
}

/** What the header says the page is sorted by, with the menu closed. */
async function expectSummary(page: Page, summary: string): Promise<void> {
  if (!inMore(page)) {
    await expect(sortButton(page)).toHaveAccessibleName(`Sort: ${summary}`);
    return;
  }
  await more(page).click();
  await expect(sortItem(page)).toContainText(summary);
  await page.keyboard.press('Escape');
  await expect(sortItem(page)).toBeHidden();
}

/** The sorts in the open menu, in order. */
async function expectSorts(page: Page, names: string[]): Promise<void> {
  await expect(
    sortMenu(page).getByRole('list', { name: 'Sorted by' }).getByRole('listitem'),
  ).toContainText(names);
}

async function expectTasks(page: Page, titles: string[]): Promise<void> {
  await expect(page.getByRole('main').locator('[data-task-id]').getByRole('link')).toHaveText(
    titles,
  );
}

const button = (page: Page, name: string): Locator =>
  sortMenu(page).getByRole('button', { name, exact: true });

/** A sort's row in the menu, which has focus when the button pressed has gone. */
const row = (page: Page, name: string): Locator =>
  sortMenu(page).getByRole('listitem', { name, exact: true });

const NO_SORTS = 'In the order they were added';

type ContentChanges = (recordId: string) => Promise<unknown[]>;

/** Adds tasks to Inbox through the app, in this order, which a test checks, with the fields given. */
async function withTasks(
  page: Page,
  contentChanges: ContentChanges,
  tasks: [title: string, fields: Record<string, string>][],
): Promise<void> {
  for (const [title, fields] of tasks) {
    const id = await openNewTask(page, title);
    await closeTask(page);
    if (Object.keys(fields).length === 0) continue;
    await untilOnServer(contentChanges, id);
    await setTaskFields(page, id, fields);
  }
}

for (const [device, viewport] of [
  ['desktop', DESKTOP],
  ['a phone', PHONE],
] as const) {
  test(`on ${device}, sorts are added, turned round, moved and removed`, async ({
    page,
    signUpByRequest,
    contentChanges,
  }) => {
    test.slow();
    await signUpByRequest(page, `sorts-menu-${String(viewport.width)}`);
    await withTasks(page, contentChanges, [
      ['Cherry', {}],
      ['Apple', { deadline: '2020-01-02' }],
      ['Banana', { deadline: '2020-01-01' }],
    ]);
    await page.setViewportSize(viewport);
    await page.goto('/presets/all/list');
    await expectTasks(page, ['Cherry', 'Apple', 'Banana']);

    // A tap applies at once, and the menu stays open.
    await openSort(page);
    await expect(sortMenu(page)).toContainText(NO_SORTS);
    await expect(sortMenu(page).getByRole('list')).toHaveCount(0);
    await button(page, 'Title').click();
    await expectSorts(page, ['Title']);
    await expectTasks(page, ['Apple', 'Banana', 'Cherry']);
    await button(page, 'Own deadline').click();
    await expectSorts(page, ['Title', 'Own deadline']);
    // Each is offered once.
    await expect(button(page, 'Title')).toHaveCount(0);

    await button(page, 'Title: A to Z').click();
    await expect(button(page, 'Title: Z to A')).toBeVisible();
    await expectTasks(page, ['Cherry', 'Banana', 'Apple']);

    await button(page, 'Move Own deadline up').click();
    await expectSorts(page, ['Own deadline', 'Title']);
    await expectTasks(page, ['Banana', 'Apple', 'Cherry']);
    await expect(button(page, 'Move Own deadline up')).toHaveCount(0);

    await button(page, 'Remove Title').click();
    await expectSorts(page, ['Own deadline']);
    await expect(button(page, 'Title')).toBeVisible();
    await button(page, 'Blocks in total').click();
    await expectSorts(page, ['Own deadline', 'Blocks in total']);

    if (viewport === PHONE) await button(page, 'Done').click();
    else await page.keyboard.press('Escape');
    await expect(sortMenu(page)).toBeHidden();
    await expect(viewport === PHONE ? more(page) : sortButton(page)).toBeFocused();
    await expectSummary(page, 'Own deadline +1');
    // Remembered.
    await page.reload();
    await expectTasks(page, ['Banana', 'Apple', 'Cherry']);
    await expectSummary(page, 'Own deadline +1');
  });

  test(`on ${device}, the keyboard alone does it all, and focus follows the sort`, async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, `sorts-keyboard-${String(viewport.width)}`);
    await page.setViewportSize(viewport);
    await page.goto('/presets/all/list');
    const opener = viewport === PHONE ? more(page) : sortButton(page);
    await opener.focus();
    await page.keyboard.press('Enter');
    if (viewport === PHONE) {
      // The menu itself has focus first.
      await expect(page.locator('.q-menu')).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(sortItem(page)).toBeFocused();
      await page.keyboard.press('Enter');
    }

    // Added: focus is on the sort, in its new place.
    await expect(button(page, 'Dependency order')).toBeFocused();
    for (let i = 0; i < 5; i += 1) await page.keyboard.press('ArrowDown');
    await expect(button(page, 'Title')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(row(page, 'Title, 1 of 1')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(button(page, 'Title: A to Z')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(button(page, 'Title: Z to A')).toBeFocused();

    // The ones not used are one stop for Tab.
    await page.keyboard.press('Tab');
    await expect(button(page, 'Remove Title')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(button(page, 'Schedule')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space');
    await expect(row(page, 'Own deadline, 2 of 2')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(button(page, 'Title: Z to A')).toBeFocused();

    // Moved to the end: on its row, as the button has gone.
    await page.keyboard.press('Tab');
    await expect(button(page, 'Move Title down')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(row(page, 'Title, 2 of 2')).toBeFocused();

    // Removed: on the one now in its place, or the words for no sorts.
    for (let i = 0; i < 3; i += 1) await page.keyboard.press('Tab');
    await expect(button(page, 'Remove Title')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(row(page, 'Own deadline, 1 of 1')).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(sortMenu(page).getByText(NO_SORTS)).toBeFocused();
    // On to the ones offered, at the place the arrow keys were last.
    await page.keyboard.press('Tab');
    await expect(button(page, 'Schedule')).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(sortMenu(page)).toBeHidden();
    await expect(opener).toBeFocused();
    // And still once the menus have faded out.
    await page.waitForTimeout(500);
    await expect(opener).toBeFocused();
  });

  test(`on ${device}, Reset puts Today's order back`, async ({ page, signUpByRequest }) => {
    await signUpByRequest(page, `sorts-reset-${String(viewport.width)}`);
    await addOnServer(page, [
      { title: 'Call plumber', fields: { schedule: '2020-01-01' } },
      { title: 'File taxes', fields: { deadline: '2020-01-01' } },
    ]);
    await page.setViewportSize(viewport);
    await page.goto('/presets/today/list');
    await expectTasks(page, ['File taxes', 'Call plumber']);
    await expectSummary(page, 'High priority +2');
    await openSort(page);
    await expectSorts(page, ['High priority', 'Deadline or implied', 'Blocks in total']);
    await button(page, 'Remove Deadline or implied').click();
    await expectTasks(page, ['Call plumber', 'File taxes']);
    await page.keyboard.press('Escape');
    await expect(sortMenu(page)).toBeHidden();

    await quickFilters(page).getByRole('button', { name: 'Reset' }).click();
    await expectTasks(page, ['File taxes', 'Call plumber']);
    await expect(quickFilters(page).getByRole('button', { name: 'Reset' })).toHaveCount(0);
    await expectSummary(page, 'High priority +2');
  });
}

/** Presses buttons of the menu in one go, before the first can have been stored. */
async function tapAll(page: Page, names: string[]): Promise<void> {
  await sortMenu(page).evaluate((menu, wanted) => {
    const buttons = [...menu.querySelectorAll<HTMLElement>('button, [role="button"]')];
    // A sort to add has no label of its own, and its icon is text too.
    const found = wanted.map((name) =>
      buttons.find((b) => (b.getAttribute('aria-label') ?? b.innerText).trim().endsWith(name)),
    );
    for (const control of found) {
      if (control === undefined) throw new Error('not in the menu');
      control.click();
    }
  }, names);
}

test('quick taps each count: two sorts added, one moved up twice', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'sorts-quick');
  await page.goto('/presets/all/list');
  await openSort(page);
  await button(page, 'High priority').click();
  await expectSorts(page, ['High priority']);
  await tapAll(page, ['Title', 'Schedule']);
  await expectSorts(page, ['High priority', 'Title', 'Schedule']);
  await tapAll(page, ['Move Schedule up', 'Move Schedule up']);
  await expectSorts(page, ['Schedule', 'High priority', 'Title']);
  await page.reload();
  await expect(sortButton(page)).toHaveAccessibleName('Sort: Schedule +2');
});

test('a second Enter never undoes the first: adding, moving to the top, removing', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'sorts-twice');
  await page.goto('/presets/all/list');
  await openSort(page);
  /** Presses Enter on a button, and again once focus has moved, then waits for what that could do. */
  const twice = async (name: string, then: Locator): Promise<void> => {
    await button(page, name).press('Enter');
    await expect(then).toBeFocused();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    await expect(then).toBeFocused();
  };
  await twice('Dependency order', row(page, 'Dependency order, 1 of 1'));
  await twice('Title', row(page, 'Title, 2 of 2'));
  await expect(button(page, 'Title: A to Z')).toBeVisible();
  // The ring shows where focus is.
  await expect(row(page, 'Title, 2 of 2')).toHaveCSS('outline-style', 'solid');
  await twice('Move Title up', row(page, 'Title, 1 of 2'));
  await expectSorts(page, ['Title', 'Dependency order']);
  await twice('Remove Title', row(page, 'Dependency order, 1 of 1'));
  await twice('Remove Dependency order', sortMenu(page).getByText(NO_SORTS));
  await expect(sortMenu(page).getByRole('list')).toHaveCount(0);
});

for (const [from, to] of [
  [1100, 760],
  [760, 1100],
  [1100, 500],
  [700, 500],
  [500, 1100],
] as const) {
  test(`from ${String(from)} to ${String(to)} px wide, the open menu closes, and focus is on what opens it now`, async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, `sorts-resize-${String(from)}-${String(to)}`);
    await page.setViewportSize({ width: from, height: 720 });
    await page.goto('/presets/all/list');
    await openSort(page);
    await button(page, 'Title').click();
    await expectSorts(page, ['Title']);
    await page.setViewportSize({ width: to, height: 720 });
    await expect(sortMenu(page)).toHaveCount(0);
    const opener = inMore(page) ? more(page) : sortButton(page);
    await expect(opener).toBeFocused();
    await page.waitForTimeout(500);
    await expect(opener).toBeFocused();
    // It opens again there.
    await openSort(page);
    await expectSorts(page, ['Title']);
  });
}

test("in a narrow window, opening ⋯'s menu closes the Sort menu that stands there", async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'sorts-stacked');
  await page.setViewportSize(NARROW);
  await page.goto('/presets/all/list');
  await openSort(page);
  await more(page).click();
  await expect(sortItem(page)).toBeVisible();
  await expect(sortMenu(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(sortItem(page)).toHaveCount(0);
  await expect(more(page)).toBeFocused();
});

test('a move that leaves focus on its button says the new place, once', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'sorts-said');
  await page.goto('/presets/all/list');
  await openSort(page);
  const names = ['Title', 'Own deadline', 'High priority', 'Blocks in total'];
  for (const name of names) await button(page, name).click();
  await expectSorts(page, names);
  const said = sortMenu(page).locator('[aria-live="polite"]');
  await expect(said).toHaveText('');

  await button(page, 'Move Title down').focus();
  await page.keyboard.press('Enter');
  await expect(said).toHaveText('Title, 2 of 4');
  await expect(button(page, 'Move Title down')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(said).toHaveText('Title, 3 of 4');
  // The last move takes the button away: the row has focus, which says it.
  await page.keyboard.press('Enter');
  await expect(row(page, 'Title, 4 of 4')).toBeFocused();
  await expect(said).toHaveText('');
});

test('Upcoming says its own order, and a second press on Sort closes the menu', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'sorts-upcoming');
  await page.goto('/presets/upcoming/list');
  await openSort(page);
  await expect(sortMenu(page)).toContainText('By day, then time');
  await sortButton(page).click();
  await expect(sortMenu(page)).toBeHidden();
  await expect(sortButton(page)).toBeFocused();
});

test('in a narrow window the menu opens at ⋯, and focus goes back there', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'sorts-narrow');
  await page.setViewportSize(NARROW);
  await page.goto('/presets/all/list');
  await openSort(page);
  await button(page, 'Title').click();
  await expectSorts(page, ['Title']);
  // Once ⋯'s own menu has faded out, too.
  await page.waitForTimeout(500);
  await expect(row(page, 'Title, 1 of 1')).toBeFocused();
  const anchor = await more(page).boundingBox();
  const popover = await sortMenu(page).boundingBox();
  expect(popover?.y).toBeGreaterThanOrEqual((anchor?.y ?? 0) + (anchor?.height ?? 0));
  expect((popover?.x ?? 0) + (popover?.width ?? 0)).toBeCloseTo(
    (anchor?.x ?? 0) + (anchor?.width ?? 0),
    0,
  );
  await page.keyboard.press('Escape');
  await expect(sortMenu(page)).toBeHidden();
  await expect(more(page)).toBeFocused();
  await expectSummary(page, 'Title');
});

test('at 320 px with large text, nothing scrolls sideways and every button can be reached', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'sorts-small');
  await page.goto('/settings/appearance');
  await page.getByRole('combobox', { name: 'Text size', exact: true }).click();
  await page.getByRole('option', { name: '150%' }).click();
  await page.setViewportSize({ width: 320, height: 640 });
  // Three sorts: the middle one has every button.
  await page.goto('/presets/today/list');
  await openSort(page);
  // Once it has slid in.
  let last: unknown = null;
  await expect(async () => {
    const before = last;
    last = await button(page, 'Done').boundingBox();
    expect(last).toEqual(before);
  }).toPass({ intervals: [100] });
  const sideways = await sortMenu(page).evaluate((menu) =>
    [document.documentElement, menu, ...menu.querySelectorAll('.scroll')].map(
      (element) => element.scrollWidth - element.clientWidth,
    ),
  );
  expect(Math.max(...sideways)).toBeLessThanOrEqual(0);
  const buttons = sortMenu(page).getByRole('button');
  // 3 directions, 4 moves, 3 removes, 8 to add and Done.
  await expect(buttons).toHaveCount(19);
  for (const control of await buttons.all()) {
    await control.scrollIntoViewIfNeeded();
    await expect(control).toBeInViewport({ ratio: 0.99 });
    const box = await control.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(24);
    expect(box?.height).toBeGreaterThanOrEqual(24);
  }
});
