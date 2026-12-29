import type { Locator, Page } from '@playwright/test';
import {
  addTask,
  createList,
  createTag,
  expect,
  openNewTask,
  closeTask,
  quickFilters,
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

for (const [device, viewport] of [
  ['desktop', DESKTOP],
  ['a phone', PHONE],
] as const) {
  test(`on ${device}, each menu sets and clears its filter`, async ({
    page,
    signUp,
    contentChanges,
  }) => {
    test.slow();
    await signUp(page, `filters-menus-${String(viewport.width)}`);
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

  test(`on ${device}, All or Any says how two filters combine`, async ({ page, signUp }) => {
    await signUp(page, `filters-match-${String(viewport.width)}`);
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
    await match.getByRole('radio', { name: 'Any' }).focus();
    await page.keyboard.press('ArrowLeft');
    await expect(match).toHaveCount(0);
    await expect(chip(page, 'Add filter')).toBeFocused();
  });

  test(`on ${device}, the keyboard alone opens, ticks and closes, and focus goes back`, async ({
    page,
    signUp,
  }) => {
    await signUp(page, `filters-keyboard-${String(viewport.width)}`);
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

test('after a chip with its ✕ is gone, focus is on the next chip', async ({ page, signUp }) => {
  await signUp(page, 'filters-next');
  await page.goto('/presets/all/list');
  await openMenu(page, 'Tags');
  await menu(page, 'Tags').getByRole('checkbox', { name: 'No tags' }).click();
  await page.keyboard.press('Escape');
  await openMenu(page, 'Fits in');
  await menu(page, 'Fits in').getByRole('button', { name: '15 min' }).click();
  await expect(chip(page, 'Fits in 15 min')).toBeFocused();
  // With both on, + Filter has nothing left to offer.
  await expect(chip(page, 'Add filter')).toHaveCount(0);
  await chip(page, 'Remove the tags filter').press('Enter');
  await expect(chip(page, 'Fits in 15 min')).toBeFocused();
});

test('three lists ticked in quick succession are all kept', async ({ page, signUp }) => {
  await signUp(page, 'filters-quick');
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

test('a tag, then None in quick succession: both are kept', async ({ page, signUp }) => {
  await signUp(page, 'filters-tag-mode');
  await createTag(page, 'Errands');
  await page.goto('/presets/all/list');
  await openMenu(page, 'Tags');
  await tapBoth(page, 'tag', 'none', 'Errands');
  await expect(chip(page, 'None of: Errands')).toBeVisible();
  await page.reload();
  await expect(chip(page, 'None of: Errands')).toBeVisible();
});

test('All, then another tag in quick succession: both are kept', async ({ page, signUp }) => {
  await signUp(page, 'filters-mode-tag');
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
  signUp,
  contentChanges,
}) => {
  await signUp(page, 'filters-trashed');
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
  signUp,
}) => {
  await signUp(page, 'filters-length');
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

test('one list more than a filter holds is refused, and says so', async ({
  page,
  signUp,
  insertSettingOp,
}) => {
  await signUp(page, 'filters-limit');
  // Full of lists that are gone from the device.
  const gone = Array.from({ length: 100 }, () => crypto.randomUUID());
  await insertSettingOp('filters-limit', 'preset.all.filterLists', gone);
  await page.goto('/presets/all/list');
  const error = page
    .getByRole('banner')
    .getByRole('alert')
    .filter({ hasText: "This isn't valid." });
  // The stored filter may still be on its way when the page shows.
  await expect(async () => {
    await page.reload();
    await openMenu(page, 'List');
    await menu(page, 'List').getByRole('checkbox', { name: 'Inbox' }).click();
    await expect(error).toBeVisible({ timeout: 2_000 });
  }).toPass();
  await expect(menu(page, 'List').getByRole('checkbox', { name: 'Inbox' })).not.toBeChecked();
});

test('at 320 px with large text, a long list title is cut short and its ✕ can be reached', async ({
  page,
  signUp,
}) => {
  await signUp(page, 'filters-long');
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
