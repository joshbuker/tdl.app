import type { Page } from '@playwright/test';
import {
  closeTask,
  createList,
  expect,
  logIn,
  openNewTask,
  openTask,
  taskDialog,
  test,
} from './fixtures.ts';

const PHONE = { width: 390, height: 844 };

const isPhone = (page: Page): boolean => (page.viewportSize()?.width ?? Infinity) < 600;

/** Opens Settings → Navigation: from the sidebar, or on a phone from Browse's Edit tabs. */
async function openNavigationSettings(page: Page): Promise<void> {
  if (isPhone(page)) {
    await page
      .getByRole('navigation', { name: 'Tabs' })
      .getByRole('tab', { name: 'Browse' })
      .click();
    await page.getByRole('link', { name: 'Edit tabs' }).click();
  } else {
    await page
      .getByRole('navigation', { name: 'Navigation' })
      .getByRole('link', { name: 'Settings' })
      .click();
    await page
      .getByRole('navigation', { name: 'Settings categories' })
      .getByRole('link', { name: 'Navigation' })
      .click();
  }
  await expect(page).toHaveURL('/settings/navigation');
  await expect(page.getByRole('heading', { name: 'Navigation' })).toBeVisible();
}

/** Opens Inbox from the sidebar. */
async function openInbox(page: Page): Promise<void> {
  await page
    .getByRole('navigation', { name: 'Navigation' })
    .getByRole('link', { name: 'Inbox' })
    .click();
  await expect(page).toHaveURL('/presets/inbox/list');
}

/** Chooses `option` in the select named `select`. */
async function choose(page: Page, select: string, option: string): Promise<void> {
  const combobox = page.getByRole('combobox', { name: select, exact: true });
  await combobox.click();
  await page.getByRole('option', { name: option, exact: true }).click();
  await expect(combobox).toHaveValue(option);
}

/** The options a select offers, after opening it; closes it again. */
async function optionsOf(page: Page, select: string): Promise<string[]> {
  await page.getByRole('combobox', { name: select, exact: true }).click();
  const options = page.getByRole('listbox').getByRole('option');
  await expect(options.first()).toBeVisible();
  const names = await options.allInnerTexts();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listbox')).toBeHidden();
  return names.map((n) => n.trim());
}

// "First day of the week" starts from English (United States); the others don't depend on the locale.
test.use({ locale: 'en-US' });

test.describe('Personalization', () => {
  test('Override on one device', async ({ browser, page: laptop, signUp }) => {
    // Given "alice"'s app opens on her list "Home" (she's logged in on her phone too)
    await signUp(laptop, 'override-device');
    const phoneContext = await browser.newContext({ viewport: PHONE });
    const phone = await phoneContext.newPage();
    await logIn(phone, 'override-device');
    await createList(laptop, 'Home');
    const homeUrl = laptop.url();
    await openNavigationSettings(laptop);
    await expect(laptop.getByRole('button', { name: 'Account', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await choose(laptop, 'Open the app on', 'Home');

    // When she sets it to open on Inbox on her phone only
    await openNavigationSettings(phone);
    await expect(phone.getByRole('combobox', { name: 'Open the app on' })).toHaveValue('Home');
    await phone.getByRole('button', { name: 'This device', exact: true }).click();
    await expect(phone.getByText(/^This device: /)).toBeVisible();
    await expect(phone.getByText('Same as account').first()).toBeVisible();
    await choose(phone, 'Open the app on', 'Inbox');
    await expect(phone.getByText('Account: Home', { exact: true })).toBeVisible();

    // Then her phone opens on Inbox
    await phone.goto('/');
    await expect(phone).toHaveURL('/presets/inbox/list');

    // And her laptop still opens on "Home"
    await laptop.goto('/');
    await expect(laptop).toHaveURL(homeUrl);
    await phoneContext.close();
  });

  test('Fixed page must be shown', async ({ page, signUp }) => {
    // Given Calendar is hidden in "alice"'s navigation
    await signUp(page, 'fixed-page-shown');
    await openNavigationSettings(page);
    const calendar = page.getByRole('switch', { name: 'Calendar' });
    await calendar.click();
    await expect(calendar).toHaveAttribute('aria-checked', 'false');

    // When she chooses a fixed page for what the app opens on, or for a tab
    // Then Calendar is not offered
    const expected = ['Last used', 'List', 'Tree', 'Graph'];
    expect(await optionsOf(page, 'Page to open on')).toEqual(expected);
    expect(await optionsOf(page, 'Tab 1 page')).toEqual(expected);
  });

  test("List can't be hidden", async ({ page, signUp }) => {
    // When "alice" chooses which pages navigation shows
    await signUp(page, 'list-not-hidden');
    await openNavigationSettings(page);

    // Then List can't be hidden
    const list = page.getByRole('switch', { name: 'List' });
    await expect(list).toHaveAttribute('aria-checked', 'true');
    await expect(list).toBeDisabled();
  });

  test('Reset navigation', async ({ page, signUp }) => {
    // Given "alice" has hidden Graph from navigation
    await signUp(page, 'reset-navigation');
    await openNavigationSettings(page);
    const graph = page.getByRole('switch', { name: 'Graph' });
    await graph.click();
    await expect(graph).toHaveAttribute('aria-checked', 'false');
    await openInbox(page);
    const switcher = page.getByRole('navigation', { name: 'Page' });
    await expect(switcher.getByRole('link', { name: 'List' })).toBeVisible();
    await expect(switcher.getByRole('link', { name: 'Graph' })).toHaveCount(0);

    // When she resets navigation
    await openNavigationSettings(page);
    await page.getByRole('button', { name: 'Reset navigation' }).click();

    // Then the default set of pages is shown, including Graph
    await expect(graph).toHaveAttribute('aria-checked', 'true');
    await openInbox(page);
    await expect(switcher.getByRole('link', { name: 'Graph' })).toBeVisible();
  });

  test('Choose a phone tab', async ({ page, signUp }) => {
    // Given "alice" has a list "Home"
    await page.setViewportSize(PHONE);
    await signUp(page, 'choose-phone-tab');
    await createList(page, 'Home');

    // When she replaces the Upcoming tab with "Home"
    await openNavigationSettings(page);
    await expect(page.getByRole('combobox', { name: 'Tab 3', exact: true })).toHaveValue(
      'Upcoming',
    );
    await choose(page, 'Tab 3', 'Home');

    // Then her phone's tab bar shows "Home" where Upcoming was
    const tabs = page.getByRole('navigation', { name: 'Tabs' }).getByRole('tab');
    const names = ['Today', 'Inbox', 'Home', 'Search', 'Browse'];
    await expect(tabs).toHaveCount(names.length);
    for (const [index, name] of names.entries()) {
      await expect(tabs.nth(index)).toHaveAccessibleName(name);
    }

    // And Upcoming is still reachable from Browse
    await tabs.filter({ hasText: 'Browse' }).click();
    await expect(page.getByRole('main').getByRole('link', { name: 'Upcoming' })).toBeVisible();
  });

  test('Browse is always there', async ({ page, signUp }) => {
    // When "alice" chooses her phone's tabs
    await page.setViewportSize(PHONE);
    await signUp(page, 'browse-always');
    await openNavigationSettings(page);

    // Then she can't remove Browse: four slots can be changed, and Browse comes last, fixed
    const editor = page.getByRole('group', { name: 'Phone tabs' });
    await expect(editor.getByRole('combobox', { name: /^Tab \d$/ })).toHaveCount(4);
    const browse = editor.getByRole('listitem').last();
    await expect(browse).toContainText('Browse');
    await expect(browse.getByRole('combobox')).toHaveCount(0);
    await expect(browse.getByRole('button')).toHaveCount(0);
    for (const option of await optionsOf(page, 'Tab 4')) expect(option).not.toBe('Browse');
  });

  test('First day of the week', async ({ page, signUp }) => {
    // Given "alice"'s language and region is English (United States)
    await page.setViewportSize({ width: 1280, height: 800 });
    await signUp(page, 'first-day');
    await openNewTask(page, 'Call plumber');
    const picker = page.getByRole('dialog', { name: 'Schedule', exact: true });
    /** The first weekday heading of the picker's calendar. */
    const firstColumn = async (): Promise<string> => {
      await taskDialog(page)
        .getByRole('button', { name: /^Schedule/ })
        .click();
      await expect(picker).toBeVisible();
      const heading = (
        await picker.locator('.q-date__calendar-weekdays > div').first().innerText()
      ).trim();
      await page.keyboard.press('Escape');
      await expect(picker).toBeHidden();
      return heading;
    };

    // Then her weeks start on Sunday
    expect(await firstColumn()).toBe('Sun');
    await closeTask(page);

    // When she sets the first day of the week to Monday
    await page
      .getByRole('navigation', { name: 'Navigation' })
      .getByRole('link', { name: 'Settings' })
      .click();
    await page
      .getByRole('navigation', { name: 'Settings categories' })
      .getByRole('link', { name: 'Language and region' })
      .click();
    await expect(page.getByRole('combobox', { name: 'First day of the week' })).toHaveValue(
      'Region default (Sunday)',
    );
    await choose(page, 'First day of the week', 'Monday');

    // Then date pickers show weeks starting on Monday
    await openInbox(page);
    await openTask(page, 'Call plumber');
    expect(await firstColumn()).toBe('Mon');
  });
});
