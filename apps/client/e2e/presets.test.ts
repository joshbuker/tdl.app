import {
  acceptInvitation,
  addTaskOnServer,
  createList,
  createListOnServer,
  expect,
  invite,
  test,
} from './fixtures.ts';

// Preset pages beyond the scenarios (see presets.acceptance.test.ts).
test.describe('preset pages', () => {
  test('a preset remembers its page', async ({ page, signUpByRequest }) => {
    await signUpByRequest(page, 'presets-remember');
    await page
      .getByRole('navigation', { name: 'Page' })
      .getByRole('link', { name: 'Calendar' })
      .click();
    await expect(page).toHaveURL('/presets/inbox/calendar');

    // A preset opens on the page it last used.
    const inbox = page
      .getByRole('navigation', { name: 'Navigation' })
      .getByRole('link', { name: 'Inbox' });
    // The page is remembered a moment after the address changes.
    await expect(inbox).toHaveAttribute('href', '/presets/inbox/calendar');
    await page.goto('/presets/today/list');
    await inbox.click();
    await expect(page).toHaveURL('/presets/inbox/calendar');
    await expect(page.getByText("Calendar isn't built yet. Plan 14 builds it.")).toBeVisible();
  });

  for (const phone of [false, true]) {
    const where = phone ? 'tab bar' : 'sidebar';
    test(`the ${where} marks the open preset on each of its pages, also after Back`, async ({
      page,
      signUpByRequest,
    }) => {
      if (phone) await page.setViewportSize({ width: 390, height: 844 });
      await signUpByRequest(page, `presets-open-${phone ? 'phone' : 'desktop'}`);
      const header = page.getByRole('banner');
      const switchTo = async (from: string, to: string) => {
        if (phone) {
          await header.getByRole('button', { name: from, exact: true }).click();
          await page.getByRole('dialog').getByText(to, { exact: true }).click();
          await expect(page.getByRole('dialog')).toHaveCount(0);
        } else {
          await header.getByRole('link', { name: to, exact: true }).click();
        }
      };
      // Inbox says it has changed while its remembered page isn't List.
      const entry = (title: string) => {
        const name = new RegExp(`^${title}( changed)?$`);
        return phone
          ? page.getByRole('tab', { name })
          : page.getByRole('navigation', { name: 'Navigation' }).getByRole('link', { name });
      };
      const expectOpen = async (on: string) => {
        await expect(page).toHaveURL(on);
        for (const [name, open] of [
          ['Inbox', true],
          ['Today', false],
        ] as const) {
          if (phone) {
            await expect(entry(name)).toHaveAttribute('aria-selected', String(open));
            await expect(entry(name).locator('.q-tab__indicator')).toHaveCSS(
              'opacity',
              open ? '1' : '0',
            );
          } else if (open) await expect(entry(name)).toHaveClass(/q-router-link--active/);
          else await expect(entry(name)).not.toHaveClass(/q-router-link--active/);
        }
      };
      await expectOpen('/presets/inbox/list');
      await switchTo('List', 'Tree');
      await expectOpen('/presets/inbox/tree');
      // Each entry opens the page last used, now Tree, and Back doesn't change that.
      await expect(entry('Inbox')).toHaveAttribute('href', '/presets/inbox/tree');
      await page.goBack();
      await expectOpen('/presets/inbox/list');
      await page.goForward();
      await switchTo('Tree', 'List');
      await expect(entry('Inbox')).toHaveAttribute('href', '/presets/inbox/list');
      await page.goBack();
      await expectOpen('/presets/inbox/tree');
      if (!phone) return;

      // Only Search is, while it is open.
      await entry('Search').click();
      await expect(page).toHaveURL(/search=/);
      await expect(page.locator('[role="tab"][aria-selected="true"]')).toHaveAccessibleName(
        'Search',
      );
    });
  }

  test("an address that names no preset or page isn't found", async ({ page, signUpByRequest }) => {
    await signUpByRequest(page, 'presets-unknown');
    for (const path of ['/presets/someday/list', '/presets/inbox/board']) {
      await page.goto(path);
      await expect(page.getByRole('alert')).toHaveText("This doesn't exist, or you can't see it.");
    }
  });

  test("a shared list's header says who shares it", async ({ browser, page, signUpByRequest }) => {
    const bobContext = await browser.newContext();
    const bob = await bobContext.newPage();
    await signUpByRequest(bob, 'presets-shared-bob');
    await signUpByRequest(page, 'presets-shared-alice', {
      givenName: 'Alice',
      familyName: 'Smith',
    });
    await createListOnServer(page, 'House');
    await expect(page.getByText('Shared by')).toHaveCount(0);
    await invite(page, 'presets-shared-bob', 'Viewer');
    await acceptInvitation(bob, 'presets-shared-alice');

    await expect(bob.getByRole('heading', { name: 'House', level: 1 })).toBeVisible();
    // The short label: no username in the header.
    await expect(bob.getByText('Shared by Alice Smith', { exact: true })).toBeVisible();
    await bobContext.close();
  });

  test('an empty Inbox says what belongs there, ready for a new task', async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'presets-empty');
    await expect(
      page.getByText('Your Inbox is empty. New tasks land here until you sort them into lists.'),
    ).toBeVisible();
    const addButton = page.getByRole('main').getByRole('button', { name: 'Add task', exact: true });
    await expect(addButton).toBeFocused();

    // Moving to another empty preset focuses it again.
    await createList(page, 'House');
    await expect(page.getByText('This list has no tasks yet.')).toBeVisible();
    await expect(addButton).toBeFocused();

    // It opens the create dialog for that list (its chip shows once a title is typed).
    await addButton.click();
    const dialog = page.getByRole('dialog', { name: 'New task' });
    await dialog.getByRole('textbox', { name: 'Task name' }).fill('Fix gate');
    await expect(dialog.getByRole('button', { name: 'List: House' })).toBeVisible();
  });

  test('completed tasks are hidden, saying how many, and Show them does', async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'presets-filtered');
    await addTaskOnServer(page, 'Buy milk');
    await page.getByRole('checkbox', { name: 'Complete Buy milk' }).click();

    await expect(page.getByRole('link', { name: 'Buy milk', exact: true })).toHaveCount(0);
    await expect(
      page.getByRole('status').filter({ hasText: '1 task here is hidden.' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'More', exact: true }).click();
    const showCompleted = page.getByRole('menuitemcheckbox', { name: 'Show completed tasks' });
    await expect(showCompleted).toHaveAttribute('aria-checked', 'false');
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Show them' }).click();
    await expect(page.getByRole('checkbox', { name: 'Complete Buy milk' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect(showCompleted).toHaveAttribute('aria-checked', 'true');
    // Hiding them again hides "Buy milk" again.
    await showCompleted.click();
    await expect(showCompleted).toHaveAttribute('aria-checked', 'false');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('link', { name: 'Buy milk', exact: true })).toHaveCount(0);
  });
});
