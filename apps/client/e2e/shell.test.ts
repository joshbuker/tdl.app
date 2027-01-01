import { type Locator } from '@playwright/test';
import {
  createDialog,
  createList,
  defaultListUrl,
  expect,
  openCreateDialog,
  quickFilters,
  test,
  undoNotice,
} from './fixtures.ts';

// The app shell: the sidebar on wide screens, the tab bar and Browse on phones.

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 720 };

/** Checks the links in `area` are named `names`, in that order. */
async function expectLinks(area: Locator, names: string[]): Promise<void> {
  const links = area.getByRole('link');
  await expect(links).toHaveCount(names.length);
  for (const [index, name] of names.entries()) {
    await expect(links.nth(index)).toHaveAccessibleName(name);
  }
}

test('on desktop the sidebar shows every entry in order', async ({ page, signUp }) => {
  await signUp(page, 'shell-sidebar');
  await createList(page, 'House');
  const sidebar = page.getByRole('navigation', { name: 'Navigation' });
  // + Add task opens the create dialog: a button, not a link.
  await expect(sidebar.getByRole('button', { name: 'Add task', exact: true })).toBeVisible();
  await expectLinks(sidebar, [
    'Search',
    'Inbox',
    'Today',
    'Upcoming',
    'Shared with me',
    'All tasks',
    'House',
    'Invitations',
    'Trash',
    'Settings',
  ]);
  await expect(page.getByRole('navigation', { name: 'Tabs' })).toBeHidden();

  // + beside Saved filters opens a dialog too.
  await expect(sidebar.getByRole('button', { name: 'New filter' })).toBeVisible();

  // The Trash entry opens the Trash page.
  await sidebar.getByRole('link', { name: 'Trash' }).click();
  await expect(page).toHaveURL('/trash');
  await expect(page.getByRole('heading', { name: 'Trash', level: 1 })).toBeVisible();
});

test.describe('on a phone', () => {
  test.use({ viewport: PHONE });

  test('the tab bar shows the default tabs, and Browse lists Settings', async ({
    page,
    signUp,
  }) => {
    await signUp(page, 'shell-phone');
    await expect(page.getByRole('navigation', { name: 'Navigation' })).toBeHidden();
    const tabs = page.getByRole('navigation', { name: 'Tabs' }).getByRole('tab');
    await expect(tabs).toHaveCount(5);
    for (const [index, name] of ['Today', 'Inbox', 'Upcoming', 'Search', 'Browse'].entries()) {
      await expect(tabs.nth(index)).toHaveAccessibleName(name);
    }

    await tabs.nth(4).click();
    await expect(page).toHaveURL('/browse');
    await expect(page.getByRole('link', { name: 'Settings' })).toBeVisible();
    // Presets that are tabs aren't repeated.
    await expect(page.getByRole('link', { name: 'Shared with me' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Today' })).toHaveCount(0);

    await tabs.nth(0).click();
    await expect(page).toHaveURL('/presets/today/list');
    await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
    await expect(page.getByText('Nothing is planned or due today.')).toBeVisible();

    // The page switcher is a sheet from the bottom.
    await page.getByRole('button', { name: 'List', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Show Today as' });
    await sheet.getByRole('link', { name: 'Tree' }).click();
    await expect(page).toHaveURL('/presets/today/tree');
    await expect(sheet).toBeHidden();
  });
});

test('resizing across the breakpoint keeps the page, swapping sidebar and tabs', async ({
  page,
  signUp,
}) => {
  await signUp(page, 'shell-resize');
  await expect(page).toHaveURL(defaultListUrl);
  await createList(page, 'House');
  await expect(page).toHaveURL(/\/presets\/list-[0-9a-f-]+\/list$/);
  const houseUrl = page.url();
  const heading = page.getByRole('heading', { name: 'House' });
  const sidebar = page.getByRole('navigation', { name: 'Navigation' });
  const tabs = page.getByRole('navigation', { name: 'Tabs' });

  await page.setViewportSize(PHONE);
  await expect(tabs).toBeVisible();
  await expect(sidebar).toBeHidden();
  await expect(page).toHaveURL(houseUrl);
  await expect(heading).toBeVisible();

  await page.setViewportSize(DESKTOP);
  await expect(sidebar).toBeVisible();
  await expect(tabs).toBeHidden();
  await expect(page).toHaveURL(houseUrl);
  await expect(heading).toBeVisible();

  // A collapsed sidebar stays collapsed across the swap.
  await page.getByRole('button', { name: 'Sidebar' }).click();
  await expect(sidebar).toBeHidden();
  await page.setViewportSize(PHONE);
  await expect(tabs).toBeVisible();
  await page.setViewportSize(DESKTOP);
  await expect(tabs).toBeHidden();
  await expect(sidebar).toBeHidden();
  await page.getByRole('button', { name: 'Sidebar' }).click();
  await expect(sidebar).toBeVisible();
});

for (const [device, viewport] of [
  ['desktop', DESKTOP],
  ['a phone', PHONE],
] as const) {
  test(`on ${device}, quick filters sit under a preset's header, big enough to tap`, async ({
    page,
    signUp,
  }) => {
    await page.setViewportSize(viewport);
    await signUp(page, `shell-quick-filters-${String(viewport.width)}`);
    await page.goto('/presets/all/list');
    const chips = quickFilters(page).getByRole('button');
    await expect(chips).toHaveCount(4);
    // Named for what they show, and not the same as the page switcher's "List".
    const names = ['List filter', 'Deadline filter', 'Next up', 'Add filter'];
    for (const [index, name] of names.entries()) {
      await expect(chips.nth(index)).toHaveAccessibleName(name);
      const box = await chips.nth(index).boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(24);
      expect(box?.width).toBeGreaterThanOrEqual(24);
    }

    // Only a preset's page has them.
    await page.goto('/settings/appearance');
    await expect(page.getByRole('heading', { name: 'Appearance', level: 2 })).toBeVisible();
    await expect(quickFilters(page)).toHaveCount(0);
  });
}

// Just above the breakpoint, the sidebar leaves the header and the page little room.
test('from the breakpoint up, nothing scrolls sideways and the header keeps its controls on one line', async ({
  page,
  signUp,
}) => {
  // Twelve widths, each loading several pages: long by design, and slower still in a full run.
  test.slow();
  await signUp(page, 'shell-widths');
  await createList(page, 'A list with a name far too long to fit in the header');
  const long = page.url();
  await createList(page, 'House');
  const house = page.url();
  const header = page.getByRole('banner');
  const sort = header.getByRole('button', { name: /^Sort/ });
  const reverse = header.getByRole('button', { name: 'Reverse tree', exact: true });
  const onTree = (url: string) => url.replace(/list$/, 'tree');

  /** Tree has Reverse too: with it, the header keeps to one line, and a short name stays whole. */
  async function expectTreeHeader(width: number): Promise<void> {
    for (const url of [house, long]) {
      await page.goto(onTree(url));
      const heading = header.getByRole('heading', { level: 1 });
      await expect(heading).toBeVisible();
      await expect(reverse).toHaveCount(width < 840 ? 0 : 1);
      const bar = await header.locator('.header').boundingBox();
      expect(bar?.height, `Tree's header at ${String(width)} px`).toBeLessThanOrEqual(56);
      await expectFits(width);
      if (url === house) await expectWhole(heading, `on Tree at ${String(width)} px`);
    }
    if (width < 840) return;
    const box = await reverse.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(24);
    expect(box?.height).toBeGreaterThanOrEqual(24);
    // Its label goes before Sort's, to leave the name room.
    await expect(reverse.getByText('Reverse', { exact: true })).toHaveCount(width >= 1180 ? 1 : 0);
  }

  // With its longest text on Sort.
  const sorted = 'Sort: Deadline or implied +2';
  for (const url of [long, house]) {
    await page.goto(url);
    await sort.click();
    const menu = page.getByRole('dialog', { name: 'Sort', exact: true });
    for (const name of ['Deadline or implied', 'Title', 'Date added']) {
      await menu.getByRole('button', { name, exact: true }).click();
    }
    await expect(sort).toHaveAccessibleName(sorted);
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
  }

  /** Checks the page fits the window, the sidebar included. */
  async function expectFits(width: number): Promise<void> {
    const fit = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(fit.scrollWidth, `at ${String(width)} px`).toBeLessThanOrEqual(fit.innerWidth);
    const sidebar = await page.getByRole('navigation', { name: 'Navigation' }).boundingBox();
    expect(sidebar?.x).toBeGreaterThanOrEqual(0);
    expect((sidebar?.x ?? 0) + (sidebar?.width ?? Infinity)).toBeLessThanOrEqual(width);
  }

  /** Nothing beside it cuts the name, the page switcher's icons included. */
  async function expectWhole(heading: Locator, where: string): Promise<void> {
    await expect
      .poll(() => heading.evaluate((element) => element.scrollWidth - element.clientWidth), {
        message: `how much of the name is cut ${where}`,
      })
      .toBe(0);
  }

  for (const width of [600, 640, 700, 740, 760, 800, 820, 840, 1000, 1024, 1180, 1280]) {
    await page.setViewportSize({ width, height: 720 });
    await page.goto(house);
    await expect(page.getByRole('heading', { name: 'House', level: 1 })).toBeVisible();
    await expectFits(width);
    // Nothing beside a short name cuts it, the page switcher's icons included.
    const name = page.getByRole('heading', { name: 'House', level: 1 });
    await expect
      .poll(() => name.evaluate((heading) => heading.scrollWidth - heading.clientWidth), {
        message: `how much of the name is cut at ${String(width)} px`,
      })
      .toBe(0);
    // The header stays on one line.
    const bar = await header.locator('.header').boundingBox();
    expect(bar?.height, `header at ${String(width)} px`).toBeLessThanOrEqual(56);
    if (width < 840) {
      // Too narrow beside the sidebar: Share and Sort move into ⋯.
      await expect(header.getByRole('button', { name: 'Share' })).toHaveCount(0);
      await expect(sort).toHaveCount(0);
      await header.getByRole('button', { name: 'More' }).click();
      await expect(page.getByRole('menuitem', { name: 'Share' })).toBeVisible();
      await expect(page.getByRole('menuitem', { name: 'Sort' })).toBeVisible();
      await page.keyboard.press('Escape');
    } else {
      // Share and Sort keep their names when they're icons, and are big enough to tap.
      for (const name of ['Share', sorted]) {
        const control = header.getByRole('button', { name, exact: true });
        await expect(control).toBeVisible();
        const box = await control.boundingBox();
        expect(box?.width).toBeGreaterThanOrEqual(24);
        expect(box?.height).toBeGreaterThanOrEqual(24);
      }
      // Sort says it all where there is room, then only "Sort", then it's an icon.
      await expect(sort.getByText(sorted, { exact: true })).toHaveCount(width >= 1280 ? 1 : 0);
      const short = width >= 1024 && width < 1280;
      await expect(sort.getByText('Sort', { exact: true })).toHaveCount(short ? 1 : 0);
    }
    if (width < 760) {
      // The page switcher: too narrow for joined buttons, so "List ▾" opens a menu of pages.
      await expect(header.getByRole('navigation', { name: 'Page' })).toHaveCount(0);
      await header.getByRole('button', { name: 'List', exact: true }).click();
      for (const name of ['List', 'Calendar', 'Tree', 'Graph']) {
        await expect(page.getByRole('menuitem', { name })).toBeVisible();
      }
      await page.getByRole('menuitem', { name: 'Tree' }).click();
      await expect(page).toHaveURL(/\/tree$/);
      await expect(header.getByRole('button', { name: 'Tree' })).toBeVisible();
    } else {
      // The page switcher: joined buttons right after the preset's name.
      const switcher = header.getByRole('navigation', { name: 'Page' });
      for (const name of ['List', 'Calendar', 'Tree', 'Graph']) {
        await expect(switcher.getByRole('link', { name })).toBeVisible();
      }
      await expect(switcher.getByRole('link', { name: 'List' })).toHaveAttribute(
        'aria-current',
        'page',
      );
    }

    // A long name is cut short rather than pushing the header onto a second line.
    await page.goto(long);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const longBar = await header.locator('.header').boundingBox();
    expect(longBar?.height, `header with a long name at ${String(width)} px`).toBeLessThanOrEqual(
      56,
    );
    await expectFits(width);

    await expectTreeHeader(width);

    await page.goto('/settings/appearance');
    await expect(page.getByRole('heading', { name: 'Appearance', level: 2 })).toBeVisible();
    await expectFits(width);
  }
});

test("with the largest text, Sort leaves the list's name room until the window is wider still", async ({
  page,
  signUp,
}) => {
  await signUp(page, 'shell-large-text');
  await page.setViewportSize(DESKTOP);
  await createList(page, 'House');
  const house = page.url();
  const sort = page.getByRole('banner').getByRole('button', { name: /^Sort/ });
  await sort.click();
  const menu = page.getByRole('dialog', { name: 'Sort', exact: true });
  for (const name of ['Deadline or implied', 'Title', 'Date added']) {
    await menu.getByRole('button', { name, exact: true }).click();
  }
  const sorted = 'Sort: Deadline or implied +2';
  await expect(sort).toHaveAccessibleName(sorted);

  await page.goto('/settings/appearance');
  const size = page.getByRole('combobox', { name: 'Text size', exact: true });
  await size.click();
  await page.getByRole('option', { name: '150%' }).click();
  await expect(size).toHaveValue(/150%/);

  const name = page.getByRole('heading', { name: 'House', level: 1 });
  // On Tree, Reverse takes room too.
  for (const url of [house, house.replace(/list$/, 'tree')]) {
    await page.goto(url);
    for (const [width, label] of [
      [1280, 'Sort'],
      [1919, 'Sort'],
      [1920, sorted],
    ] as const) {
      await page.setViewportSize({ width, height: 720 });
      await expect(sort.getByText(label, { exact: true })).toBeVisible();
      // Polled: the header may still be settling into the new width.
      await expect
        .poll(() => name.evaluate((heading) => heading.scrollWidth - heading.clientWidth), {
          message: `how much of the name is cut at ${String(width)} px on ${url}`,
        })
        .toBe(0);
    }
  }
});

for (const [device, width, height] of [
  ['desktop', 1280, 720],
  ['phone', 390, 844],
] as const) {
  test(`in the apps, on ${device}, notices cover nothing and stay out of the system's bar`, async ({
    page,
    signUp,
  }) => {
    await page.setViewportSize({ width, height });
    await signUp(page, `shell-notices-${device}`);
    // As Quasar marks the page in the Android and iOS apps, with a system bar of 40 px.
    const bar = 40;
    await page.evaluate((inset) => {
      document.body.classList.add('q-safe-area-padding');
      document.documentElement.style.setProperty('--safe-area-inset-bottom', `${inset}px`);
    }, bar);
    const box = async (target: Locator): Promise<{ top: number; bottom: number }> => {
      const at = await target.boundingBox();
      return at === null
        ? { top: -Infinity, bottom: Infinity }
        : { top: at.y, bottom: at.y + at.height };
    };
    // It moves there as it appears.
    const expectNoticeAbove = async (edge: number): Promise<void> => {
      await expect.poll(async () => (await box(undoNotice(page))).bottom).toBeLessThanOrEqual(edge);
    };

    await openCreateDialog(page);
    const dialog = createDialog(page);
    const title = dialog.getByRole('textbox', { name: 'Task name' });
    await page.keyboard.type('Sweep floor');
    await page.keyboard.press('Enter');
    if (device === 'phone') await expectNoticeAbove((await box(title)).top);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expectNoticeAbove(height - bar);
    if (device === 'phone') {
      const add = page.getByRole('button', { name: 'Add task', exact: true });
      await expectNoticeAbove((await box(add)).top);
    }
  });
}
