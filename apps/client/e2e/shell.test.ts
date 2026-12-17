import { type Locator } from '@playwright/test';
import { createList, defaultListUrl, expect, test } from './fixtures.ts';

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
  await expectLinks(sidebar, [
    'Add task',
    'Search',
    'Inbox',
    'Today',
    'Upcoming',
    'Shared with me',
    'All tasks',
    'New saved filter',
    'House',
    'New tag',
    'Invitations',
    'Trash',
    'Settings',
  ]);
  await expect(page.getByRole('navigation', { name: 'Tabs' })).toBeHidden();

  await sidebar.getByRole('link', { name: 'Trash' }).click();
  await expect(page).toHaveURL('/placeholder/trash');
  await expect(page.getByText("Trash isn't built yet. Plan 3 builds it.")).toBeVisible();
  await page.getByRole('button', { name: 'Go back' }).click();
  await expect(page.getByRole('heading', { name: 'House' })).toBeVisible();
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
    await expect(page.getByText("Today isn't built yet. Plan 2 builds it.")).toBeVisible();

    // The page switcher is a sheet from the bottom.
    await page.getByRole('button', { name: 'List' }).click();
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
