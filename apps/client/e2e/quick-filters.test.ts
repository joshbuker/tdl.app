import type { Locator, Page } from '@playwright/test';
import {
  addTask,
  createList,
  createTag,
  expect,
  openNewTask,
  closeTask,
  logIn,
  quickFilters,
  searchDialog,
  searchField,
  searchResults,
  setTaskFields,
  tagTask,
  test,
  trashOnServer,
  untilOnServer,
} from './fixtures.ts';

// The quick filters' row and menus, beyond the Filtering and sorting spec's scenarios: the menus on
// wide screens and phones, quick taps, the keyboard, and long titles.

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 720 };

const chip = (page: Page, name: string): Locator =>
  quickFilters(page).getByRole('button', { name, exact: true });

/** The open menu: a popover on wide screens, a sheet on phones. */
const menu = (page: Page, name: string): Locator =>
  page.getByRole('dialog', { name: `${name} filter`, exact: true });

/** Opens a filter's menu from its chip while it's off, or from + Filter. */
async function openMenu(page: Page, name: 'List' | 'Deadline' | 'Tags' | 'Fits in'): Promise<void> {
  if (name === 'List' || name === 'Deadline') await chip(page, `${name} filter`).click();
  else {
    await chip(page, 'Add filter').click();
    await page
      .getByRole('dialog', { name: 'Add filter' })
      .getByRole('button', { name, exact: true })
      .click();
  }
  await expect(menu(page, name)).toBeVisible();
}

async function expectTasks(page: Page, titles: string[]): Promise<void> {
  await expect(page.getByRole('main').locator('[data-task-id]').getByRole('link')).toHaveText(
    titles,
  );
}

/** Creates lists, ending on All tasks. Returns their IDs. */
async function withLists(page: Page, ...titles: string[]): Promise<string[]> {
  const ids: string[] = [];
  for (const title of titles) {
    await createList(page, title);
    ids.push(/list-([^/]+)/.exec(page.url())?.[1] ?? '');
  }
  await page.goto('/presets/all/list');
  return ids;
}

/** Turns a deadline filter on from its chip. */
async function filterByDeadline(page: Page, name: string): Promise<void> {
  await openMenu(page, 'Deadline');
  await menu(page, 'Deadline').getByRole('button', { name, exact: true }).click();
  await expect(menu(page, 'Deadline')).toBeHidden();
}

const resetButton = (page: Page): Locator => chip(page, 'Reset');

for (const [device, viewport] of [
  ['desktop', DESKTOP],
  ['a phone', PHONE],
] as const) {
  test(`on ${device}, each menu sets and clears its filter`, async ({
    page,
    signUpByRequest,
    contentChanges,
  }) => {
    test.slow();
    await signUpByRequest(page, `filters-menus-${String(viewport.width)}`);
    // Set up on a wide screen, whichever the test is for.
    const errands = await createTag(page, 'Errands');
    await createList(page, 'Home');
    await addTask(page, 'Paint fence');
    await page.goto('/presets/inbox/list');
    const milk = await openNewTask(page, 'Buy milk');
    await closeTask(page);
    await untilOnServer(contentChanges, errands);
    await untilOnServer(contentChanges, milk);
    await tagTask(page, milk, errands);
    await setTaskFields(page, milk, { deadline: '2020-01-01', duration: 'PT45M' });
    await page.setViewportSize(viewport);
    await page.goto('/presets/all/list');
    const rows = page.getByRole('main').locator('[data-task-id]').getByRole('link');
    await expect(rows).toHaveCount(2);

    // List: a tap applies at once, and the menu stays open.
    await openMenu(page, 'List');
    await menu(page, 'List').getByRole('checkbox', { name: 'Home', exact: true }).click();
    await expectTasks(page, ['Paint fence']);
    await expect(menu(page, 'List')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu(page, 'List')).toBeHidden();
    await chip(page, 'List: Home').click();
    await menu(page, 'List').getByRole('checkbox', { name: 'Home', exact: true }).click();
    await expect(rows).toHaveCount(2);
    await page.keyboard.press('Escape');
    await expect(menu(page, 'List')).toBeHidden();

    // Deadline: a tap closes it.
    await openMenu(page, 'Deadline');
    await menu(page, 'Deadline').getByRole('button', { name: 'Overdue' }).click();
    await expect(menu(page, 'Deadline')).toBeHidden();
    await expectTasks(page, ['Buy milk']);
    await chip(page, 'Overdue').click();
    const overdue = menu(page, 'Deadline').getByRole('button', { name: 'Overdue' });
    await expect(overdue).toHaveAttribute('aria-pressed', 'true');
    await overdue.click();
    await expect(chip(page, 'Deadline filter')).toBeVisible();
    await expect(rows).toHaveCount(2);

    // Tags: None may be chosen before any tag, and "No tags" replaces the tags.
    await openMenu(page, 'Tags');
    await menu(page, 'Tags').getByRole('radio', { name: 'None' }).click();
    await menu(page, 'Tags').getByRole('checkbox', { name: 'Errands' }).click();
    await expect(chip(page, 'None of: Errands')).toBeVisible();
    await expectTasks(page, ['Paint fence']);
    await menu(page, 'Tags').getByRole('radio', { name: 'Any' }).click();
    await expectTasks(page, ['Buy milk']);
    await menu(page, 'Tags').getByRole('checkbox', { name: 'No tags' }).click();
    await expect(menu(page, 'Tags').getByRole('checkbox', { name: 'Errands' })).not.toBeChecked();
    await expectTasks(page, ['Paint fence']);
    await page.keyboard.press('Escape');
    await expect(menu(page, 'Tags')).toBeHidden();
    await quickFilters(page).getByRole('button', { name: 'Remove the tags filter' }).click();
    await expect(rows).toHaveCount(2);

    // Fits in: the usual lengths, or one typed.
    await openMenu(page, 'Fits in');
    await menu(page, 'Fits in').getByRole('button', { name: '30 min' }).click();
    await expect(menu(page, 'Fits in')).toBeHidden();
    await expect(rows).toHaveCount(0);
    await chip(page, 'Fits in 30 min').click();
    const other = menu(page, 'Fits in').getByRole('textbox', { name: 'Another length' });
    await other.fill('45m');
    await other.press('Enter');
    await expect(menu(page, 'Fits in')).toBeHidden();
    await expectTasks(page, ['Buy milk']);
    await chip(page, 'Fits in 45 min').click();
    await menu(page, 'Fits in').getByRole('button', { name: '45 min' }).click();
    await expect(chip(page, 'Fits in 45 min')).toHaveCount(0);
    await expect(rows).toHaveCount(2);

    // Next up is a plain toggle.
    await expect(chip(page, 'Next up')).toHaveAttribute('aria-pressed', 'false');
    await chip(page, 'Next up').click();
    await expect(chip(page, 'Next up')).toHaveAttribute('aria-pressed', 'true');
    // Remembered.
    await page.reload();
    await expect(chip(page, 'Next up')).toHaveAttribute('aria-pressed', 'true');
  });

  test(`on ${device}, All or Any says how two filters combine`, async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, `filters-match-${String(viewport.width)}`);
    await createList(page, 'Home');
    await addTask(page, 'Paint fence');
    await page.setViewportSize(viewport);
    await page.goto('/presets/all/list');
    const match = quickFilters(page).getByRole('radiogroup', { name: 'Match' });
    await openMenu(page, 'List');
    await menu(page, 'List').getByRole('checkbox', { name: 'Home', exact: true }).click();
    await expect(chip(page, 'List: Home')).toBeAttached();
    await expect(match).toHaveCount(0);
    await page.keyboard.press('Escape');
    await openMenu(page, 'Deadline');
    await menu(page, 'Deadline').getByRole('button', { name: 'Any deadline' }).click();
    await expect(page.getByRole('main').getByRole('link', { name: 'Paint fence' })).toHaveCount(0);
    await match.getByRole('radio', { name: 'Any' }).click();
    await expectTasks(page, ['Paint fence']);

    // Any stays in sight with one filter on, and going back to All then takes it away, with focus kept.
    await quickFilters(page).getByRole('button', { name: 'Remove the deadline filter' }).click();
    await expect(chip(page, 'Deadline filter')).toBeFocused();
    // And still once the menus have faded out.
    await page.waitForTimeout(500);
    await expect(chip(page, 'Deadline filter')).toBeFocused();
    await match.getByRole('radio', { name: 'Any' }).focus();
    await page.keyboard.press('ArrowLeft');
    await expect(match).toHaveCount(0);
    await expect(chip(page, 'Add filter')).toBeFocused();
  });

  test(`on ${device}, the keyboard alone opens, ticks and closes, and focus goes back`, async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, `filters-keyboard-${String(viewport.width)}`);
    await createTag(page, 'Errands');
    await createTag(page, 'Phone');
    await withLists(page, 'Garden', 'Home');
    await page.setViewportSize(viewport);

    await chip(page, 'List filter').focus();
    await page.keyboard.press('Enter');
    const lists = menu(page, 'List');
    await expect(lists.getByRole('checkbox', { name: 'Inbox' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(lists.getByRole('checkbox', { name: 'Garden' })).toBeFocused();
    await page.keyboard.press('Space');
    await expect(lists.getByRole('checkbox', { name: 'Garden' })).toBeChecked();
    await page.keyboard.press('Escape');
    await expect(lists).toBeHidden();
    await expect(chip(page, 'List: Garden')).toBeFocused();

    // Its ✕ is the next stop; the chip is still there once it's off.
    await page.keyboard.press('Tab');
    await expect(chip(page, 'Remove the list filter')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(chip(page, 'List filter')).toBeFocused();

    // Tags, from + Filter: its chip is there while the menu is open.
    await chip(page, 'Add filter').focus();
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('dialog', { name: 'Add filter' }).getByRole('button', { name: 'Tags' }),
    ).toBeFocused();
    await page.keyboard.press('Enter');
    const tags = menu(page, 'Tags');
    await expect(tags.getByRole('checkbox', { name: 'No tags' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(tags.getByRole('checkbox', { name: 'Errands' })).toBeChecked();
    await page.keyboard.press('Escape');
    await expect(chip(page, 'Any of: Errands')).toBeFocused();
    // All of it in sight, its ✕ too, though it's longer than the "Tags" the row scrolled to.
    await expect(chip(page, 'Remove the tags filter')).toBeInViewport({ ratio: 1 });

    // Unticked, the chip goes when the menu closes: focus is on the next thing.
    await page.keyboard.press('Enter');
    await expect(tags.getByRole('checkbox', { name: 'No tags' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(chip(page, 'Tags filter')).toBeAttached();
    await page.keyboard.press('Escape');
    await expect(chip(page, 'Tags filter')).toHaveCount(0);
    await expect(chip(page, 'Add filter')).toBeFocused();
  });
}

test('after a chip with its ✕ is gone, focus is on the next chip', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'filters-next');
  await page.goto('/presets/all/list');
  await openMenu(page, 'Tags');
  await menu(page, 'Tags').getByRole('checkbox', { name: 'No tags' }).click();
  await page.keyboard.press('Escape');
  await openMenu(page, 'Fits in');
  await menu(page, 'Fits in').getByRole('button', { name: '15 min' }).click();
  await expect(chip(page, 'Fits in 15 min')).toBeFocused();
  // With both on, + Filter still offers the advanced one.
  await chip(page, 'Add filter').click();
  await expect(page.getByRole('dialog', { name: 'Add filter' }).getByRole('button')).toHaveText([
    'Advanced filter…',
  ]);
  await page.keyboard.press('Escape');
  await chip(page, 'Remove the tags filter').press('Enter');
  await expect(chip(page, 'Fits in 15 min')).toBeFocused();
});

test('three lists ticked in quick succession are all kept', async ({ page, signUpByRequest }) => {
  await signUpByRequest(page, 'filters-quick');
  await withLists(page, 'Garden', 'Home', 'Work');
  await openMenu(page, 'List');
  // In one go, before any of them can have been stored.
  await menu(page, 'List')
    .getByRole('checkbox')
    .evaluateAll((rows) => {
      for (const row of rows.slice(1)) (row as HTMLElement).click();
    });
  for (const name of ['Garden', 'Home', 'Work']) {
    await expect(menu(page, 'List').getByRole('checkbox', { name })).toBeChecked();
  }
  await page.keyboard.press('Escape');
  await expect(chip(page, 'List: Garden +2')).toBeVisible();
  await page.reload();
  await expect(chip(page, 'List: Garden +2')).toBeVisible();
});

/** Taps Any, All or None and a tag in one go, before the first of them can have been stored. */
async function tapBoth(page: Page, first: 'mode' | 'tag', mode: string, tag: string) {
  await menu(page, 'Tags').evaluate(
    (element, taps) => {
      const radio = element.querySelector<HTMLElement>(`input[value="${taps.mode}"]`);
      const row = [...element.querySelectorAll<HTMLElement>('[role="checkbox"]')].find(
        (found) => found.textContent?.includes(taps.tag) === true,
      );
      if (radio === null || row === undefined) throw new Error('not in the menu');
      const order = taps.first === 'mode' ? [radio, row] : [row, radio];
      for (const control of order) control.click();
    },
    { first, mode, tag },
  );
}

test('a tag, then None in quick succession: both are kept', async ({ page, signUpByRequest }) => {
  await signUpByRequest(page, 'filters-tag-mode');
  await createTag(page, 'Errands');
  await page.goto('/presets/all/list');
  await openMenu(page, 'Tags');
  await tapBoth(page, 'tag', 'none', 'Errands');
  await expect(chip(page, 'None of: Errands')).toBeVisible();
  await page.reload();
  await expect(chip(page, 'None of: Errands')).toBeVisible();
});

test('All, then another tag in quick succession: both are kept', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'filters-mode-tag');
  await createTag(page, 'Errands');
  await createTag(page, 'Phone');
  await page.goto('/presets/all/list');
  await openMenu(page, 'Tags');
  await menu(page, 'Tags').getByRole('checkbox', { name: 'Errands' }).click();
  await expect(chip(page, 'Any of: Errands')).toBeVisible();
  await tapBoth(page, 'mode', 'all', 'Phone');
  await expect(chip(page, 'All of: Errands, Phone')).toBeVisible();
  await page.reload();
  await expect(chip(page, 'All of: Errands, Phone')).toBeVisible();
});

test('a filtered list trashed elsewhere takes its chip away and the other tasks show', async ({
  page,
  signUpByRequest,
  contentChanges,
}) => {
  await signUpByRequest(page, 'filters-trashed');
  await addTask(page, 'Buy milk');
  const [home] = await withLists(page, 'Home');
  await untilOnServer(contentChanges, home as string);
  await openMenu(page, 'List');
  await menu(page, 'List').getByRole('checkbox', { name: 'Home', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(chip(page, 'List: Home')).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: 'Buy milk' })).toHaveCount(0);

  await trashOnServer(page, home as string, 'list');
  await expect(chip(page, 'List filter')).toBeVisible();
  await expect(chip(page, 'List: Home')).toHaveCount(0);
  await expectTasks(page, ['Buy milk']);
});

test('a length that makes no sense shows its error, and changes nothing', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'filters-length');
  await page.goto('/presets/all/list');
  await openMenu(page, 'Fits in');
  const other = menu(page, 'Fits in').getByRole('textbox', { name: 'Another length' });
  await other.fill('soon');
  await other.press('Enter');
  const error = menu(page, 'Fits in').getByText('Type a length such as 45m, 2h or 1 day.');
  await expect(error).toBeVisible();
  // It goes as soon as something else is typed.
  await other.fill('2h');
  await expect(error).toBeHidden();
  await other.press('Enter');
  await expect(chip(page, 'Fits in 2 hours')).toBeFocused();
});

test.describe('on a phone, Done in Fits in', () => {
  test.use({ viewport: PHONE });

  test('applies the length typed, as Enter does', async ({ page, signUpByRequest }) => {
    await signUpByRequest(page, 'filters-done');
    await page.goto('/presets/all/list');
    await openMenu(page, 'Fits in');
    const fits = menu(page, 'Fits in');
    await fits.getByRole('textbox', { name: 'Another length' }).fill('45m');
    await fits.getByRole('button', { name: 'Done' }).click();
    await expect(fits).toBeHidden();
    await expect(chip(page, 'Fits in 45 min')).toBeFocused();

    // With nothing typed it only closes, and closing another way drops what was typed.
    await chip(page, 'Fits in 45 min').click();
    await fits.getByRole('button', { name: 'Done' }).click();
    await expect(fits).toBeHidden();
    await chip(page, 'Fits in 45 min').click();
    await fits.getByRole('textbox', { name: 'Another length' }).fill('2h');
    await page.keyboard.press('Escape');
    await expect(fits).toBeHidden();
    await expect(chip(page, 'Fits in 45 min')).toBeFocused();
  });

  test('shows the error of a length that makes no sense, and stays open', async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'filters-done-wrong');
    await page.goto('/presets/all/list');
    await openMenu(page, 'Fits in');
    const fits = menu(page, 'Fits in');
    const other = fits.getByRole('textbox', { name: 'Another length' });
    await other.fill('soon');
    await fits.getByRole('button', { name: 'Done' }).click();
    await expect(fits.getByText('Type a length such as 45m, 2h or 1 day.')).toBeVisible();
    await expect(other).toBeFocused();

    // Emptied, there is nothing to apply.
    await other.fill('');
    await fits.getByRole('button', { name: 'Done' }).click();
    await expect(fits).toBeHidden();
    await expect(chip(page, 'Add filter')).toBeFocused();
  });
});

for (const [device, viewport] of [
  ['desktop', DESKTOP],
  ['a phone', PHONE],
] as const) {
  test(`on ${device}, one list more than a filter holds is refused, and the menu says so`, async ({
    page,
    signUpByRequest,
    insertSettingOp,
  }) => {
    const username = `filters-limit-${String(viewport.width)}`;
    await signUpByRequest(page, username);
    await page.setViewportSize(viewport);
    // Full of lists that are gone from the device.
    const gone = Array.from({ length: 100 }, () => crypto.randomUUID());
    await insertSettingOp(username, 'preset.all.filterLists', gone);
    await page.goto('/presets/all/list');
    const lists = menu(page, 'List');
    const error = lists.getByRole('alert').filter({ hasText: 'This filter is full' });
    // The stored filter may still be on its way when the page shows.
    await expect(async () => {
      await page.reload();
      await openMenu(page, 'List');
      await lists.getByRole('checkbox', { name: 'Inbox' }).click();
      await expect(error).toBeVisible({ timeout: 2_000 });
    }).toPass();
    await expect(lists.getByRole('checkbox', { name: 'Inbox' })).not.toBeChecked();
    // Only there, and not when the menu next opens.
    await expect(page.getByRole('banner').getByRole('alert')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await openMenu(page, 'List');
    await expect(error).toHaveCount(0);
  });
}

test('at 320 px with large text, a long list title is cut short and its ✕ can be reached', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'filters-long');
  await withLists(page, 'A list with a title of sixty letters, too long for any phone');
  await page.goto('/settings/appearance');
  const size = page.getByRole('combobox', { name: 'Text size', exact: true });
  await size.click();
  await page.getByRole('option', { name: '150%' }).click();
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/presets/all/list');
  await openMenu(page, 'List');
  await menu(page, 'List').getByRole('checkbox', { name: 'A list with' }).click();
  await menu(page, 'List').getByRole('button', { name: 'Done' }).click();

  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(await fits()).toBe(true);
  const remove = chip(page, 'Remove the list filter');
  const box = await remove.boundingBox();
  // In sight without scrolling the row.
  expect(box?.x).toBeGreaterThanOrEqual(0);
  expect((box?.x ?? 0) + (box?.width ?? Infinity)).toBeLessThanOrEqual(320);
  expect(box?.width).toBeGreaterThanOrEqual(24);
  expect(box?.height).toBeGreaterThanOrEqual(24);
  await remove.click();
  await expect(chip(page, 'List filter')).toBeFocused();
  expect(await fits()).toBe(true);
});

for (const [device, viewport] of [
  ['desktop', DESKTOP],
  ['a phone', PHONE],
] as const) {
  test(`on ${device}, Reset goes back to the default page and filters`, async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, `filters-reset-${String(viewport.width)}`);
    await page.setViewportSize(viewport);
    // No tasks at all, so the page Reset goes to would like focus on its own + Add task.
    await page.goto('/presets/all/list');
    await expect(chip(page, 'Next up')).toBeVisible();
    await expect(resetButton(page)).toHaveCount(0);
    await filterByDeadline(page, 'Overdue');
    await expect(resetButton(page)).toBeVisible();
    if (viewport === DESKTOP) {
      await page
        .getByRole('navigation', { name: 'Page' })
        .getByRole('link', { name: 'Tree' })
        .click();
    } else {
      await page.getByRole('banner').getByRole('button', { name: 'List', exact: true }).click();
      await page.getByRole('dialog').getByRole('link', { name: 'Tree' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    await expect(page).toHaveURL('/presets/all/tree');

    // First in the row on phones, in sight; last on wide screens.
    const buttons = quickFilters(page).getByRole('button');
    await expect(viewport === PHONE ? buttons.first() : buttons.nth(-2)).toHaveAccessibleName(
      'Reset',
    );
    const box = await resetButton(page).boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(24);
    expect(box?.height).toBeGreaterThanOrEqual(24);

    await resetButton(page).press('Enter');
    await expect(page).toHaveURL('/presets/all/list');
    await expect(chip(page, 'Deadline filter')).toBeVisible();
    await expect(resetButton(page)).toHaveCount(0);
    await expect(page.getByText('You have no tasks yet.')).toBeVisible();
    await expect(chip(page, 'List filter')).toBeFocused();
    // Remembered, the page too.
    await page.reload();
    await expect(chip(page, 'Deadline filter')).toBeVisible();
    await expect(resetButton(page)).toHaveCount(0);
  });
}

test('a changed preset is marked in the sidebar, Browse and the tabs, in words too', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'filters-marked');
  await page.goto('/presets/inbox/list');
  await filterByDeadline(page, 'Overdue');
  await page.goto('/presets/all/list');
  await filterByDeadline(page, 'Overdue');

  const sidebar = page.getByRole('navigation', { name: 'Navigation' });
  const link = (name: string) => sidebar.getByRole('link', { name, exact: true });
  await expect(link('Inbox changed')).toBeVisible();
  await expect(link('All tasks changed')).toBeVisible();
  await expect(link('Today')).toBeVisible();
  await expect(sidebar.locator('.dot')).toHaveCount(2);

  // On a phone, Inbox is a tab, and All tasks is in Browse.
  await page.setViewportSize(PHONE);
  const tabs = page.getByRole('navigation', { name: 'Tabs' });
  await expect(tabs.getByRole('tab', { name: 'Inbox changed', exact: true })).toBeVisible();
  await expect(tabs.getByRole('tab', { name: 'Today', exact: true })).toBeVisible();
  await expect(tabs.locator('.q-tab__alert')).toHaveCount(1);
  await tabs.getByRole('tab', { name: 'Browse' }).click();
  await expect(link('All tasks changed')).toBeVisible();
  await expect(sidebar.locator('.dot')).toHaveCount(1);
});

test('completing the last task that matches says what is hidden, with focus on Show them', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'filters-last');
  await addTask(page, 'Buy milk');
  await withLists(page, 'Home');
  await openMenu(page, 'List');
  await menu(page, 'List').getByRole('checkbox', { name: 'Inbox' }).click();
  await page.keyboard.press('Escape');
  await expect(chip(page, 'List: Inbox')).toBeFocused();
  await page.getByRole('checkbox', { name: 'Complete Buy milk' }).press('Space');
  await expect(
    page.getByRole('status').filter({ hasText: '1 task here is hidden.' }),
  ).toBeVisible();
  const show = page.getByRole('main').getByRole('button', { name: 'Show them' });
  await expect(show).toBeFocused();

  // It shows them, whatever hid them, and focus is on the first.
  await show.press('Enter');
  await expectTasks(page, ['Buy milk']);
  await expect(chip(page, 'List filter')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Complete Buy milk' })).toBeFocused();
});

test('the palette resets the page, and turns Next up on and off', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'filters-palette');
  await page.goto('/presets/all/list');
  await expect(chip(page, 'Next up')).toHaveAttribute('aria-pressed', 'false');
  const run = async (name: string) => {
    await page.keyboard.press('Control+k');
    await searchField(page).fill(name);
    // The first: one run before is under Recent too.
    await searchResults(page).getByRole('option', { name }).first().click();
    await expect(searchDialog(page)).toBeHidden();
  };
  await run('Show only next-up tasks');
  await expect(chip(page, 'Next up')).toHaveAttribute('aria-pressed', 'true');
  await run('Show blocked tasks too');
  await expect(chip(page, 'Next up')).toHaveAttribute('aria-pressed', 'false');

  await filterByDeadline(page, 'Overdue');
  await page.getByRole('navigation', { name: 'Page' }).getByRole('link', { name: 'Tree' }).click();
  await expect(page).toHaveURL('/presets/all/tree');
  await run('Reset this page');
  await expect(page).toHaveURL('/presets/all/list');
  await expect(chip(page, 'Deadline filter')).toBeVisible();
  await expect(resetButton(page)).toHaveCount(0);
});

/** Keeps the app's database worker within reach of `overrideOnDevice`, from the next page load. */
async function reachDatabase(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const Native = window.Worker;
    window.Worker = class extends Native {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        if (String(url).includes('db.worker')) Object.assign(window, { databaseWorker: this });
      }
    };
  });
}

/**
 * Gives this device its own value of a setting, straight in its storage: Settings offers that for
 * its own settings only, not yet for a preset's. It counts once the page reloads.
 */
async function overrideOnDevice(page: Page, field: string, value: unknown): Promise<void> {
  await page.evaluate(
    (stored) =>
      new Promise<void>((resolve, reject) => {
        const { databaseWorker } = window as unknown as { databaseWorker: Worker };
        // An ID the app's own requests don't use.
        const id = -1;
        databaseWorker.addEventListener('message', (event: MessageEvent) => {
          const reply = event.data as { id: number; ok: boolean; message?: string };
          if (reply.id !== id) return;
          if (reply.ok) resolve();
          else reject(new Error(reply.message));
        });
        databaseWorker.postMessage({
          id,
          kind: 'exec',
          sql: 'insert or replace into key_value (key, value) values (?, ?)',
          params: ['device-settings', stored],
          method: 'run',
        });
      }),
    JSON.stringify({ [field]: value }),
  );
  await page.reload();
}

test("Reset puts this device's own filter back, and leaves the account's", async ({
  page,
  browser,
  signUpByRequest,
}) => {
  await reachDatabase(page);
  await signUpByRequest(page, 'filters-device');
  await page.goto('/presets/all/list');
  await filterByDeadline(page, 'Overdue');
  await expect(chip(page, 'Overdue')).toBeVisible();
  await overrideOnDevice(page, 'preset.all.filterDeadline', 'today');
  await expect(chip(page, 'Due: Today')).toBeVisible();
  await resetButton(page).click();
  await expect(chip(page, 'Deadline filter')).toBeVisible();
  await expect(resetButton(page)).toHaveCount(0);

  const context = await browser.newContext();
  const other = await context.newPage();
  await logIn(other, 'filters-device');
  await other.goto('/presets/all/list');
  await expect(chip(other, 'Overdue')).toBeVisible();
  // Nor does this device take the account's up again.
  await page.reload();
  await expect(chip(page, 'Deadline filter')).toBeVisible();
  await context.close();
});

test('a second tap on a deadline as its menu closes leaves the filter on', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'filters-double');
  await page.goto('/presets/all/list');
  await openMenu(page, 'Deadline');
  await menu(page, 'Deadline')
    .getByRole('button', { name: 'Overdue' })
    .evaluate(
      (row) =>
        new Promise<void>((resolve) => {
          // The second as soon as the row shows it's on: the menu is about to close, or closing.
          new MutationObserver((_, observer) => {
            observer.disconnect();
            (row as HTMLElement).click();
            resolve();
          }).observe(row, { attributeFilter: ['aria-pressed'] });
          (row as HTMLElement).click();
        }),
    );
  await expect(menu(page, 'Deadline')).toBeHidden();
  await expect(chip(page, 'Overdue')).toBeVisible();
  // The next time, a tap on it turns it off as ever.
  await chip(page, 'Overdue').click();
  await menu(page, 'Deadline').getByRole('button', { name: 'Overdue' }).click();
  await expect(chip(page, 'Deadline filter')).toBeVisible();
});

test('a deadline chosen closes only its own menu, not one opened since', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'filters-other-menu');
  await page.goto('/presets/all/list');
  await openMenu(page, 'Deadline');
  // In one go, before the deadline can have been stored.
  await page.evaluate(() => {
    const find = (selector: string, text: string) =>
      [...document.querySelectorAll<HTMLElement>(selector)].find(
        (found) => found.textContent?.trim() === text,
      );
    const row = [...document.querySelectorAll<HTMLElement>('.filter-menu [data-row]')].find(
      (found) => found.textContent?.includes('Overdue') === true,
    );
    const list = find('.quick-filters button', 'List');
    if (row === undefined || list === undefined) throw new Error('not on the page');
    row.click();
    list.click();
  });
  await expect(chip(page, 'Overdue')).toBeVisible();
  await expect(menu(page, 'List')).toBeVisible();
  // Longer than a menu takes to close.
  await page.waitForTimeout(500);
  await expect(menu(page, 'List')).toBeVisible();
});

test('a list deleted elsewhere while the menu is open leaves focus on a list, which Tab reaches', async ({
  page,
  signUpByRequest,
  contentChanges,
}) => {
  await signUpByRequest(page, 'filters-rows-go');
  const [garden, , work] = await withLists(page, 'Garden', 'Home', 'Work');
  await untilOnServer(contentChanges, garden as string);
  await untilOnServer(contentChanges, work as string);
  await openMenu(page, 'List');
  const row = (name: string) => menu(page, 'List').getByRole('checkbox', { name });
  await expect(row('Inbox')).toBeFocused();
  await page.keyboard.press('End');
  await expect(row('Work')).toBeFocused();

  // The one with focus, and the last.
  await trashOnServer(page, work as string, 'list');
  await expect(row('Work')).toHaveCount(0);
  await expect(row('Home')).toBeFocused();
  await expect(row('Home')).toHaveAttribute('tabindex', '0');

  // One above it.
  await trashOnServer(page, garden as string, 'list');
  await expect(row('Garden')).toHaveCount(0);
  await expect(row('Home')).toBeFocused();
  await expect(row('Home')).toHaveAttribute('tabindex', '0');
  await expect(row('Inbox')).toHaveAttribute('tabindex', '-1');
});

test('chips that open a menu say so', async ({ page, signUpByRequest }) => {
  await signUpByRequest(page, 'filters-popup');
  await page.setViewportSize(PHONE);
  await page.goto('/presets/all/list');
  for (const name of ['List filter', 'Deadline filter', 'Add filter']) {
    await expect(chip(page, name)).toHaveAttribute('aria-haspopup', 'dialog');
  }
  await expect(chip(page, 'Next up')).not.toHaveAttribute('aria-haspopup');
});

test('two quick taps on a toggle in ⋯ cancel out, and the last page tapped is remembered', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'filters-header-quick');
  await page.goto('/presets/all/list');
  await page.getByRole('banner').getByRole('button', { name: 'More' }).click();
  const toggle = page.getByRole('menuitemcheckbox', { name: 'Show completed tasks' });
  await toggle.evaluate((element) => {
    (element as HTMLElement).click();
    (element as HTMLElement).click();
  });
  await page.keyboard.press('Escape');
  await expect(toggle).toBeHidden();
  await page
    .getByRole('navigation', { name: 'Page' })
    .getByRole('link')
    .evaluateAll((links) => {
      // Tree, then List: before Tree can have been stored.
      (links[2] as HTMLElement).click();
      (links[0] as HTMLElement).click();
    });
  await expect(page).toHaveURL('/presets/all/list');
  // A change after them, in the same queue: once it shows, they're stored.
  await chip(page, 'Next up').click();
  await expect(chip(page, 'Next up')).toHaveAttribute('aria-pressed', 'true');
  await chip(page, 'Next up').click();
  await expect(chip(page, 'Next up')).toHaveAttribute('aria-pressed', 'false');
  await expect(resetButton(page)).toHaveCount(0);
});

test('Reset right after switching page goes back to the default page', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'filters-reset-switch');
  await page.goto('/presets/all/list');
  await filterByDeadline(page, 'Overdue');
  await expect(resetButton(page)).toBeVisible();
  // In one go, before Tree can have been stored.
  await page.getByRole('banner').evaluate((header) => {
    const controls = [...header.querySelectorAll<HTMLElement>('a, button')];
    for (const name of ['Tree', 'Reset']) {
      controls.find((control) => control.textContent?.trim() === name)?.click();
    }
  });
  await expect(resetButton(page)).toHaveCount(0);
  await expect(page).toHaveURL('/presets/all/list');
  await expect(chip(page, 'List filter')).toBeFocused();
});

test('Reset leaves the user on the preset they moved to meanwhile', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'filters-reset-moved');
  await page.goto('/presets/all/list');
  await filterByDeadline(page, 'Overdue');
  await page.getByRole('navigation', { name: 'Page' }).getByRole('link', { name: 'Tree' }).click();
  await expect(page).toHaveURL('/presets/all/tree');
  const sidebar = page.getByRole('navigation', { name: 'Navigation' });
  const all = sidebar.getByRole('link', { name: 'All tasks' });
  // The page switch is stored.
  await expect(all).toHaveAttribute('href', '/presets/all/tree');
  // In one go, before the reset can have been stored.
  await page.evaluate(() => {
    const find = (selector: string, text: string) =>
      [...document.querySelectorAll<HTMLElement>(selector)].find(
        (found) => found.textContent?.includes(text) === true,
      );
    const reset = find('.quick-filters button', 'Reset');
    const upcoming = find('nav a', 'Upcoming');
    if (reset === undefined || upcoming === undefined) throw new Error('not on the page');
    reset.click();
    upcoming.focus();
    upcoming.click();
  });
  // It was reset, and nothing else moved.
  await expect(all).toHaveAttribute('href', '/presets/all/list');
  await expect(all).toHaveAccessibleName('All tasks');
  // Time for a move that shouldn't come.
  await page.waitForTimeout(500);
  await expect(page).toHaveURL('/presets/upcoming/list');
  // Focus is still in its link: Quasar moves it to an element inside.
  const upcoming = sidebar.getByRole('link', { name: 'Upcoming' });
  expect(await upcoming.evaluate((link) => link.contains(document.activeElement))).toBe(true);
});
