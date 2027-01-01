import type { Locator, Page } from '@playwright/test';
import {
  addLink,
  addTask,
  chooseInRow,
  closeTask,
  createList,
  expect,
  holdRow,
  openNewTask,
  rowMore,
  setTaskFields,
  taskDialog,
  taskRow,
  test,
  trashOnServer,
  untilOnServer,
} from './fixtures.ts';

// The menu of a task's row, and where focus goes when what it does takes the row away: a ⋮ on wide
// screens, a sheet on phones, opened by a long press, or by a right click in a narrow window.

const PHONE = { width: 390, height: 844 };

const checkbox = (page: Page, title: string) =>
  taskRow(page, title).getByRole('checkbox', { name: `Complete ${title}` });
const item = (page: Page, name: string) => page.getByRole('menuitem', { name, exact: true });
/** The menu on phones: a sheet named after the task. */
const sheet = (page: Page, title: string) => page.getByRole('dialog', { name: title, exact: true });

/** A task that repeats every day from `day`, added to the list on the page. */
async function addRepeating(
  page: Page,
  contentChanges: (id: string) => Promise<unknown[]>,
  title: string,
  day: string,
): Promise<void> {
  const id = await openNewTask(page, title);
  await closeTask(page);
  await untilOnServer(contentChanges, id);
  const recurrence = { kind: 'fixed', unit: 'day', every: 1, anchor: day };
  await setTaskFields(page, id, { schedule: day, recurrence });
}

const repeats = (page: Page, title: string) =>
  taskRow(page, title).getByRole('img', { name: 'Repeats' });

/** Today, where the browser is. */
const TODAY = '2026-12-24';
const NOON = new Date(`${TODAY}T12:00:00Z`);

test.use({ timezoneId: 'Europe/London' });

test.beforeEach(async ({ page }) => {
  // Running, not fixed: Vue drops a key press that bubbles up at the very time its listener was added.
  await page.clock.install({ time: NOON });
});

test('by keyboard, Enter opens the ⋮, the arrows move, and Escape goes back to it', async ({
  page,
  signUp,
  contentChanges,
}) => {
  await signUp(page, 'row-menu-keys');
  await addRepeating(page, contentChanges, 'Buy milk', TODAY);
  await expect(repeats(page, 'Buy milk')).toBeVisible();
  const more = page.getByRole('button', { name: 'More for Buy milk', exact: true });
  const box = await more.boundingBox();
  expect(Math.min(box?.width ?? 0, box?.height ?? 0)).toBeGreaterThanOrEqual(24);

  await more.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem')).toHaveText([
    'Open',
    'Skip this occurrence',
    'Complete forever',
    'Delete',
  ]);
  await expect(item(page, 'Open')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(item(page, 'Skip this occurrence')).toBeFocused();
  await page.keyboard.press('End');
  await expect(item(page, 'Delete')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(item(page, 'Complete forever')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menuitem')).toHaveCount(0);
  await expect(more).toBeFocused();
  await expect(taskRow(page, 'Buy milk')).toBeVisible();

  // Open opens the task, and closing it comes back to the ⋮.
  await page.keyboard.press('Enter');
  await expect(item(page, 'Open')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(taskDialog(page)).toBeVisible();
  await closeTask(page);
  await expect(more).toBeFocused();
});

for (const phone of [false, true]) {
  test.describe(phone ? 'on a phone' : 'on a desktop', () => {
    if (phone) test.use({ viewport: PHONE, hasTouch: true, isMobile: true });

    test('a task opened before the menu has faded in gives focus back where the menu was', async ({
      page,
      signUp,
    }) => {
      await signUp(page, `row-menu-quick-${phone ? 'phone' : 'desktop'}`);
      await addTask(page, 'Buy milk');
      if (phone) await taskRow(page, 'Buy milk').click({ button: 'right' });
      else await rowMore(page, 'Buy milk').click();
      await item(page, 'Open').click();
      await expect(taskDialog(page)).toBeVisible();
      await closeTask(page);
      await expect(
        phone
          ? taskRow(page, 'Buy milk').getByRole('link', { name: 'Buy milk' })
          : rowMore(page, 'Buy milk'),
      ).toBeFocused();
    });
  });
}

test('pressing the ⋮ again closes its menu', async ({ page, signUp }) => {
  await signUp(page, 'row-menu-again');
  await addTask(page, 'Buy milk');
  for (let time = 0; time < 2; time++) {
    await rowMore(page, 'Buy milk').click();
    await expect(item(page, 'Open')).toBeFocused();
    await rowMore(page, 'Buy milk').click();
    await expect(page.getByRole('menuitem')).toHaveCount(0);
    await expect(rowMore(page, 'Buy milk')).toHaveAttribute('aria-expanded', 'false');
  }
});

test.describe('Focus when what the menu does takes the row away', () => {
  test('moves to the next row, then the one before, then the empty page', async ({
    page,
    signUp,
    contentChanges,
  }) => {
    await signUp(page, 'row-menu-focus');
    await addTask(page, 'A');
    await addTask(page, 'B');
    await addRepeating(page, contentChanges, 'C', TODAY);
    await expect(repeats(page, 'C')).toBeVisible();
    await addTask(page, 'D');

    await chooseInRow(page, 'B', 'Delete');
    await expect(taskRow(page, 'B')).toHaveCount(0);
    await expect(checkbox(page, 'C')).toBeFocused();

    await chooseInRow(page, 'C', 'Complete forever');
    await expect(taskRow(page, 'C')).toHaveCount(0);
    await expect(checkbox(page, 'D')).toBeFocused();

    // By keyboard, and the last row: the one before takes focus.
    await rowMore(page, 'D').focus();
    await page.keyboard.press('Enter');
    await expect(item(page, 'Open')).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await expect(taskRow(page, 'D')).toHaveCount(0);
    await expect(checkbox(page, 'A')).toBeFocused();

    // "C" is hidden, being completed.
    await chooseInRow(page, 'A', 'Delete');
    await expect(page.getByRole('button', { name: 'Show them' })).toBeFocused();
  });

  test('goes to + Add task when nothing is left, and to the message of a page without one', async ({
    page,
    signUp,
  }) => {
    await signUp(page, 'row-menu-empty');
    await addTask(page, 'A');
    await addTask(page, 'B');
    await chooseInRow(page, 'A', 'Delete');
    await expect(checkbox(page, 'B')).toBeFocused();

    await page.goto('/presets/all/list');
    await chooseInRow(page, 'B', 'Delete');
    const message = page.getByRole('main').getByText('You have no tasks yet.');
    await expect(message).toBeFocused();

    // Opening such a page moves no focus.
    await page.reload();
    await expect(message).toBeVisible();
    await expect(message).not.toBeFocused();

    await page.goto('/presets/inbox/list');
    await addTask(page, 'C');
    await chooseInRow(page, 'C', 'Delete');
    await expect(
      page.getByRole('main').getByRole('button', { name: 'Add task', exact: true }),
    ).toBeFocused();
  });

  test("on Upcoming, goes on to the next day when a day's only task goes", async ({
    page,
    signUp,
    contentChanges,
  }) => {
    await signUp(page, 'row-menu-upcoming');
    // A day each, in order; "First" repeats every day.
    for (const [title, schedule] of [
      ['Second', '2099-06-02'],
      ['Third', '2099-06-04'],
      ['Fourth', '2099-06-05'],
    ] as const) {
      const id = await openNewTask(page, title);
      await closeTask(page);
      await untilOnServer(contentChanges, id);
      await setTaskFields(page, id, { schedule });
    }
    await addRepeating(page, contentChanges, 'First', '2099-06-01');
    const blocked = await openNewTask(page, 'Blocked');
    await addLink(page, 'Second');
    await closeTask(page);
    await untilOnServer(contentChanges, blocked);
    await setTaskFields(page, blocked, { schedule: '2099-06-07' });
    await page.goto('/presets/upcoming/list');
    const titles = page.getByRole('main').locator('[data-task-id]').getByRole('link');
    await expect(titles).toHaveText(['First', 'Second', 'Third', 'Fourth', 'Blocked']);

    // Skipped: it goes to the day after, behind "Second".
    await chooseInRow(page, 'First', 'Skip this occurrence');
    await expect(titles).toHaveText(['Second', 'First', 'Third', 'Fourth', 'Blocked']);
    await expect(checkbox(page, 'Second')).toBeFocused();

    await chooseInRow(page, 'Third', 'Delete');
    await expect(titles).toHaveText(['Second', 'First', 'Fourth', 'Blocked']);
    await expect(checkbox(page, 'Fourth')).toBeFocused();

    await page.keyboard.press('Space');
    await expect(titles).toHaveText(['Second', 'First', 'Blocked']);
    await expect(checkbox(page, 'Blocked')).toBeFocused();

    // Through the warning, and the last day: the last row of the day before.
    await page.keyboard.press('Space');
    const warning = page.getByRole('dialog', { name: '“Blocked” has 1 open prerequisite' });
    await warning.getByRole('button', { name: 'Complete “Blocked”' }).click();
    await expect(titles).toHaveText(['Second', 'First']);
    await expect(checkbox(page, 'First')).toBeFocused();
  });

  /** The user clicks away and scrolls down: nothing has focus, and the page isn't at its top. */
  async function lookElsewhere(page: Page): Promise<number> {
    await page.evaluate(() => {
      (document.activeElement as HTMLElement | null)?.blur();
      window.scrollTo(0, document.documentElement.scrollHeight);
    });
    const scrolled = await page.evaluate(() => window.scrollY);
    expect(scrolled).toBeGreaterThan(50);
    return scrolled;
  }

  /** Nothing has taken focus, and the page is still scrolled to `scrolled` or as far as it goes. */
  async function expectUntouched(page: Page, scrolled: number): Promise<void> {
    // Focus moves a moment after the row goes.
    await page.waitForTimeout(300);
    await expect(page.locator(':focus')).toHaveCount(0);
    const { at, most } = await page.evaluate(() => ({
      at: window.scrollY,
      most: document.documentElement.scrollHeight - window.innerHeight,
    }));
    expect(at).toBeGreaterThanOrEqual(Math.min(scrolled, most) - 1);
  }

  test('is not moved when the row goes later, by another device: after a Skip', async ({
    page,
    signUp,
    contentChanges,
  }) => {
    await page.setViewportSize({ width: 1000, height: 320 });
    await signUp(page, 'row-menu-later');
    await addRepeating(page, contentChanges, 'A', TODAY);
    await expect(repeats(page, 'A')).toBeVisible();
    for (const title of ['B', 'C', 'D', 'E', 'F', 'G', 'H']) await addTask(page, title);
    const id = (await taskRow(page, 'A').getAttribute('data-task-id')) ?? '';

    await chooseInRow(page, 'A', 'Skip this occurrence');
    await expect(taskRow(page, 'A')).toContainText('Tomorrow');
    await expect(rowMore(page, 'A')).toBeFocused();
    const scrolled = await lookElsewhere(page);
    await trashOnServer(page, id);
    await expect(taskRow(page, 'A')).toHaveCount(0);
    await expectUntouched(page, scrolled);
  });

  test('is not moved when the row goes later, by another device: after a refusal', async ({
    page,
    signUp,
    contentChanges,
  }) => {
    await page.setViewportSize({ width: 1000, height: 320 });
    await signUp(page, 'row-menu-refused');
    await addRepeating(page, contentChanges, 'A', TODAY);
    await expect(repeats(page, 'A')).toBeVisible();
    for (const title of ['B', 'C', 'D', 'E', 'F', 'G', 'H']) await addTask(page, title);
    const id = (await taskRow(page, 'A').getAttribute('data-task-id')) ?? '';

    // It stops repeating elsewhere while the menu is open, which still offers Skip.
    await rowMore(page, 'A').click();
    await expect(item(page, 'Skip this occurrence')).toBeVisible();
    await setTaskFields(page, id, { recurrence: null });
    await expect(repeats(page, 'A')).toHaveCount(0);
    await item(page, 'Skip this occurrence').click();
    // Not the Undo notice, which has a Dismiss too.
    const refusal = page
      .locator('.q-notification')
      .filter({ hasNot: page.getByRole('button', { name: 'Undo' }) })
      .getByRole('button', { name: 'Dismiss' });
    await refusal.click();
    await expect(rowMore(page, 'A')).toBeVisible();
    const scrolled = await lookElsewhere(page);
    await trashOnServer(page, id);
    await expect(taskRow(page, 'A')).toHaveCount(0);
    await expectUntouched(page, scrolled);
  });

  test('is not moved when the row goes later, by another device: on Upcoming', async ({
    page,
    signUp,
    contentChanges,
  }) => {
    await page.setViewportSize({ width: 1000, height: 240 });
    await signUp(page, 'row-menu-later-days');
    for (const [title, schedule] of [
      ['Second', '2099-06-01'],
      ['Third', '2099-06-04'],
    ] as const) {
      const id = await openNewTask(page, title);
      await closeTask(page);
      await untilOnServer(contentChanges, id);
      await setTaskFields(page, id, { schedule });
    }
    await addRepeating(page, contentChanges, 'First', '2099-06-01');
    await page.goto('/presets/upcoming/list');
    const titles = page.getByRole('main').locator('[data-task-id]').getByRole('link');
    await expect(titles).toHaveCount(3);
    const id = (await taskRow(page, 'First').getAttribute('data-task-id')) ?? '';

    // "Second" keeps its day, and "First" has the next to itself.
    await chooseInRow(page, 'First', 'Skip this occurrence');
    // The order stays, so it is focus that says when it is done: it goes on to the next day's list.
    await expect(checkbox(page, 'Second')).toBeFocused();
    await expect(titles).toHaveText(['Second', 'First', 'Third']);
    const scrolled = await lookElsewhere(page);
    await trashOnServer(page, id);
    await expect(titles).toHaveText(['Second', 'Third']);
    await expectUntouched(page, scrolled);
  });

  for (const what of ['a Skip', 'a tick'] as const) {
    test(`is not moved when the row goes later, by another device: after ${what} that couldn't be stored`, async ({
      page,
      signUp,
      contentChanges,
    }) => {
      await page.setViewportSize({ width: 1000, height: 320 });
      await signUp(page, what === 'a tick' ? 'row-menu-unstored-tick' : 'row-menu-unstored-skip');
      await addRepeating(page, contentChanges, 'A', TODAY);
      await expect(repeats(page, 'A')).toBeVisible();
      for (const title of ['B', 'C', 'D', 'E', 'F', 'G', 'H']) await addTask(page, title);
      const id = (await taskRow(page, 'A').getAttribute('data-task-id')) ?? '';

      // The device's storage takes no writes for a moment.
      const failed = page.waitForEvent('console', (line) =>
        line.text().includes('The disk is full'),
      );
      await page.evaluate(() => {
        // eslint-disable-next-line @typescript-eslint/unbound-method -- called on its worker below
        const post = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function (this: Worker, message: { kind: string }) {
          if (message.kind === 'batch') throw new Error('The disk is full');
          post.call(this, message);
        };
        Object.assign(window, {
          storeAgain: () => {
            Worker.prototype.postMessage = post;
          },
        });
      });
      if (what === 'a tick') await checkbox(page, 'A').click();
      else await chooseInRow(page, 'A', 'Skip this occurrence');
      await failed;
      await page.evaluate(() => {
        (window as unknown as { storeAgain: () => void }).storeAgain();
      });
      await expect(taskRow(page, 'A')).toContainText('Today');

      const scrolled = await lookElsewhere(page);
      await trashOnServer(page, id);
      await expect(taskRow(page, 'A')).toHaveCount(0);
      await expectUntouched(page, scrolled);
    });
  }

  test('stays on a row that stays, and is never taken from elsewhere later', async ({
    page,
    signUp,
    contentChanges,
  }) => {
    await signUp(page, 'row-menu-elsewhere');
    await addRepeating(page, contentChanges, 'A', TODAY);
    await expect(repeats(page, 'A')).toBeVisible();
    await addTask(page, 'B');
    const id = (await taskRow(page, 'A').getAttribute('data-task-id')) ?? '';
    const headerMore = page.getByRole('banner').getByRole('button', { name: 'More', exact: true });

    await chooseInRow(page, 'A', 'Skip this occurrence');
    await expect(taskRow(page, 'A')).toContainText('Tomorrow');
    await expect(rowMore(page, 'A')).toBeFocused();

    await headerMore.focus();
    await setTaskFields(page, id, { completedAt: '2026-12-24T12:00:00.000Z' });
    await expect(taskRow(page, 'A')).toHaveCount(0);
    await expect(headerMore).toBeFocused();
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true });

  test('a long press opens the menu as a sheet, once, and nothing else', async ({
    page,
    signUp,
  }) => {
    await signUp(page, 'row-menu-hold');
    await addTask(page, 'Buy milk');
    await addTask(page, 'Buy eggs');
    await expect(rowMore(page, 'Buy milk')).toHaveCount(0);
    const address = page.url();
    // The browser's own menu for the link, which it asks for with this event.
    await page.evaluate(() => {
      const seen: boolean[] = [];
      Object.assign(window, { seen });
      window.addEventListener('contextmenu', (event) => seen.push(event.defaultPrevented));
      window.addEventListener('dragstart', () => seen.push(false));
    });

    await holdRow(page, 'Buy milk');
    await expect(sheet(page, 'Buy milk')).toBeVisible();
    await expect(sheet(page, 'Buy milk').getByText('Buy milk', { exact: true })).toBeVisible();
    // It stays once the finger is let go, and its items are big enough for one.
    await page.waitForTimeout(500);
    await expect(sheet(page, 'Buy milk')).toBeVisible();
    for (const choice of await page.getByRole('menuitem').all()) {
      expect((await choice.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    }
    expect(page.url()).toBe(address);
    await expect(taskDialog(page)).toHaveCount(0);
    expect(await page.evaluate(() => String(getSelection()))).toBe('');
    const seen = await page.evaluate(() => (window as unknown as { seen: boolean[] }).seen);
    expect(seen).not.toContain(false);

    // What it does, and focus after it, are as on a wide screen.
    await item(page, 'Delete').tap();
    await expect(taskRow(page, 'Buy milk')).toHaveCount(0);
    await expect(sheet(page, 'Buy milk')).toHaveCount(0);
    await expect(checkbox(page, 'Buy eggs')).toBeFocused();
  });

  test("the browser's menu for a row is kept away", async ({ page, signUp }) => {
    await signUp(page, 'row-menu-contextmenu');
    await addTask(page, 'Buy milk');
    const prevented = await taskRow(page, 'Buy milk')
      .getByRole('link')
      .evaluate(
        (link) =>
          !link.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })),
      );
    expect(prevented).toBe(true);
    await expect(sheet(page, 'Buy milk')).toBeVisible();
  });

  test('moving the finger is no long press, and a tap opens the task', async ({ page, signUp }) => {
    await signUp(page, 'row-menu-move');
    await addTask(page, 'Buy milk');
    await holdRow(page, 'Buy milk', { moved: 30 });
    await page.waitForTimeout(300);
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await taskRow(page, 'Buy milk').getByRole('link', { name: 'Buy milk' }).tap();
    await expect(taskDialog(page)).toBeVisible();
    await expect(sheet(page, 'Buy milk')).toHaveCount(0);
  });
});

test('in a window too narrow for the ⋮, a right click opens the menu', async ({ page, signUp }) => {
  await signUp(page, 'row-menu-narrow');
  await addTask(page, 'Buy milk');
  await page.setViewportSize({ width: 500, height: 700 });
  await expect(rowMore(page, 'Buy milk')).toHaveCount(0);

  await taskRow(page, 'Buy milk').click({ button: 'right' });
  await expect(sheet(page, 'Buy milk').getByRole('menuitem')).toHaveText(['Open', 'Delete']);
  await expect(item(page, 'Open')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(item(page, 'Delete')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(sheet(page, 'Buy milk')).toHaveCount(0);
  await expect(taskRow(page, 'Buy milk').getByRole('link')).toBeFocused();
});

/** The edges of an element, in px. */
async function edges(element: Locator) {
  const box = await element.boundingBox();
  if (box === null) throw new Error('not shown');
  return { left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height };
}

test("a title's link can't be dragged, which a long press would start on Android", async ({
  page,
  signUp,
}) => {
  await signUp(page, 'row-menu-drag');
  await addTask(page, 'Buy milk');
  for (const pageName of ['list', 'tree']) {
    await page.goto(`/presets/inbox/${pageName}`);
    const link = taskRow(page, 'Buy milk').getByRole('link', { name: 'Buy milk', exact: true });
    await expect(link, pageName).toHaveJSProperty('draggable', false);
  }
});

test('at 320 px with large text, nothing in a row is over its title', async ({
  page,
  signUp,
  contentChanges,
}) => {
  await signUp(page, 'row-menu-small');
  await addTask(page, 'Buy milk');
  await createList(page, 'House and garden');
  const title = 'Paint the fence and the gate';
  const fence = await openNewTask(page, title);
  await closeTask(page);
  await openNewTask(page, 'Sell house');
  await addLink(page, title);
  await closeTask(page);
  await untilOnServer(contentChanges, fence);
  await setTaskFields(page, fence, { notes: 'Two coats' });
  await page.goto('/settings/appearance');
  await page.getByRole('combobox', { name: 'Text size', exact: true }).click();
  await page.getByRole('option', { name: '150%' }).click();
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/presets/all/list');

  const row = taskRow(page, title);
  const link = await edges(row.getByRole('link'));
  // Enough of it to tell which task it is.
  expect(link.right - link.left).toBeGreaterThanOrEqual(80);
  const others = [
    row.getByRole('checkbox'),
    row.getByRole('img', { name: 'Has notes' }),
    row.getByRole('img', { name: 'Blocks 1 task' }),
    row.getByText('Next up'),
    row.getByText('House and garden'),
  ];
  for (const other of others) {
    const box = await edges(other);
    const apart =
      box.left >= link.right ||
      box.right <= link.left ||
      box.top >= link.bottom ||
      box.bottom <= link.top;
    expect(apart, await other.innerText()).toBe(true);
    expect(box.right).toBeLessThanOrEqual(320);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
