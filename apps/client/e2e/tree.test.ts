import type { Locator, Page } from '@playwright/test';
import {
  addLink,
  addOnServer,
  chooseInRow,
  closeTask,
  expect,
  expectTree,
  holdRow,
  linkOnServer,
  lowestContrast,
  pressArrow,
  rowMore,
  setTaskFields,
  shareTask,
  taskDialog,
  taskRow,
  test,
  trashOnServer,
  treeRow,
  undoNotice,
  type ServerTask,
} from './fixtures.ts';

// The Tree page beyond its spec's scenarios: its keyboard, what a press on a row does, what a row
// says, and its sizes; and that its rows and focus stay in place as others change and it scrolls.

const DESKTOP = { width: 1280, height: 720 };
const PHONE = { width: 390, height: 844 };

/** Thursday 31 December 2026, noon in the account's zone. */
const NOON = new Date('2026-12-31T12:00:00Z');

test.use({ timezoneId: 'Europe/London' });

/** For the tests around it: it is noon. Timers and frames come late then, so not where their order matters. */
function startAtNoon(): void {
  test.beforeEach(async ({ page }) => {
    // Running, not fixed: Vue drops a key press that bubbles up at the very time its listener was added.
    await page.clock.install({ time: NOON });
  });
}

/** "Paint fence" comes after two tasks, and four come after it; "Renew passport" stands alone. */
const MOVING: ServerTask[] = [
  { title: 'Buy paint', list: 'House' },
  { title: 'Sand fence', list: 'House', after: ['Buy paint'] },
  { title: 'Fix gate latch', list: 'House' },
  {
    title: 'Paint fence',
    list: 'House',
    after: ['Sand fence', 'Fix gate latch'],
    fields: { deadline: '2099-01-09' },
  },
  { title: 'Take photos', list: 'Selling', after: ['Paint fence'] },
  { title: 'List house', list: 'Selling', after: ['Take photos'] },
  { title: 'Show house', list: 'Selling', after: ['List house'] },
  { title: 'Sell house', list: 'Selling', after: ['Show house'] },
  { title: 'Renew passport', list: 'Selling' },
];

/** Its tree, as it is once `openMoving` has opened it. */
const OPENED = [
  'Buy paint',
  '  Sand fence',
  '    Paint fence',
  'Fix gate latch',
  '  Paint fence',
  'Renew passport',
];

/**
 * When which rows are drawn changes, Quasar's tree takes the focus that leaves a row until its next
 * timer, which comes at once but for the clock installed here. Call it before moving focus then.
 */
async function rowsSettled(page: Page): Promise<void> {
  await page.waitForTimeout(100);
}

/** Opens the Tree page of All tasks with these tasks, and the branches of `open`, each by its first row. */
async function openTree(page: Page, tasks: ServerTask[], open: string[] = []) {
  const idOf = await addOnServer(page, tasks);
  await page.goto('/presets/all/tree');
  // Many come in more than one piece. Completed ones aren't shown.
  const roots = tasks.filter(
    ({ after = [], fields }) => after.length === 0 && !fields?.['completedAt'],
  );
  if (roots.length > 0) {
    const first = page.getByRole('treeitem').first();
    await expect(first).toHaveAttribute('aria-setsize', String(roots.length));
  }
  for (const title of open) await pressArrow(treeRow(page, title).first());
  await rowsSettled(page);
  return idOf;
}

async function openMoving(page: Page) {
  const idOf = await openTree(page, MOVING, ['Buy paint', 'Sand fence', 'Fix gate latch']);
  await expectTree(page, OPENED);
  return idOf;
}

const title = (row: Locator, name: string) => row.getByRole('link', { name, exact: true });
/** The icon of its schedule or deadline, whichever comes first. */
const dateIcon = (page: Page, name: string) =>
  treeRow(page, name)
    .getByText(/^(event|flag)$/)
    .first();
/** "also under …", or on phones the number of places. */
const places = (row: Locator) => row.getByRole('button', { name: /^(also under|In \d+ places)/ });
const item = (page: Page, name: string) => page.getByRole('menuitem', { name, exact: true });

/** Presses a row where nothing else is: near its right edge, before any ⋮. */
async function pressRow(row: Locator): Promise<void> {
  const box = await row.boundingBox();
  if (box === null) throw new Error('no such row');
  await row.click({ position: { x: box.width - 60, y: box.height - 5 } });
}

/** What has focus, in the tree: a row by its task's title, a control in one by its name. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const element = document.activeElement;
    const row = element?.closest('[role="treeitem"]');
    if (!(element instanceof HTMLElement) || row == null) return null;
    const task = row.querySelector('a')?.textContent?.trim() ?? '';
    if (element === row) return task;
    return `${task}: ${element.getAttribute('aria-label') ?? element.innerText.trim()}`;
  });

/** How wide and high the area is where a press lands on a control, across and down through its middle. */
function pressArea(control: Locator): Promise<{ width: number; height: number }> {
  return control.evaluate((element) => {
    element.scrollIntoView({ block: 'center', inline: 'nearest' });
    const box = element.getBoundingClientRect();
    const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const reach = (x: number, y: number): number => {
      let px = 0;
      while (
        element.contains(document.elementFromPoint(middle.x + x * px, middle.y + y * px)) &&
        px < 1000
      ) {
        px += 0.5;
      }
      return px;
    };
    return { width: reach(-1, 0) + reach(1, 0), height: reach(0, -1) + reach(0, 1) };
  });
}

test.describe('by keyboard', () => {
  startAtNoon();

  /** Presses Tab, or Shift+Tab, from `from` until focus has been in the tree and left it. Gives what had it there. */
  async function tabThrough(page: Page, from: Locator, key: 'Tab' | 'Shift+Tab') {
    await from.focus();
    const stops: string[] = [];
    for (let presses = 0; presses < 60; presses++) {
      await page.keyboard.press(key);
      const now = await focused(page);
      if (now !== null) stops.push(now);
      else if (stops.length > 0) return stops;
    }
    throw new Error(`Focus never left the tree: ${stops.join(', ')}`);
  }

  const lastInHeader = (page: Page) =>
    page.getByRole('banner').getByRole('link', { name: 'Notifications' });

  test('Tab reaches one row, then its controls, then leaves the tree', async ({ page, signUp }) => {
    await signUp(page, 'tree-keys-tab');
    await openMoving(page);
    // At first, the first row.
    await page.reload();
    await expectTree(page, OPENED);
    expect(await tabThrough(page, lastInHeader(page), 'Tab')).toEqual([
      'Buy paint',
      'Buy paint: Complete Buy paint',
      'Buy paint: Buy paint',
      'Buy paint: More for Buy paint',
    ]);

    // The row last in use is the one.
    await treeRow(page, 'Buy paint').focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    const fence = [
      'Paint fence',
      'Paint fence: Complete Paint fence',
      'Paint fence: Paint fence',
      'Paint fence: also under Fix gate latch',
      'Paint fence: More for Paint fence',
    ];
    expect(await tabThrough(page, lastInHeader(page), 'Tab')).toEqual(fence);
  });

  test('a control that was pressed makes its row the one Tab reaches', async ({ page, signUp }) => {
    await signUp(page, 'tree-keys-pressed');
    await openMoving(page);
    const more = treeRow(page, 'Renew passport').getByRole('button', { name: /^More for/ });
    await more.click();
    await expect(item(page, 'Open')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(more).toBeFocused();
    expect(await tabThrough(page, more, 'Shift+Tab')).toEqual([
      'Renew passport: Renew passport',
      'Renew passport: Complete Renew passport',
      'Renew passport',
    ]);
  });

  test('arrows, Home and End move between rows, and Right, Left and Space fold them', async ({
    page,
    signUp,
  }) => {
    await signUp(page, 'tree-keys-move');
    await openMoving(page);
    const press = async (key: string, now: string) => {
      await page.keyboard.press(key);
      await expect.poll(() => focused(page), key).toBe(now);
      await rowsSettled(page);
    };
    await treeRow(page, 'Buy paint').focus();
    await press('ArrowDown', 'Sand fence');
    await press('ArrowUp', 'Buy paint');
    await press('End', 'Renew passport');
    await press('Home', 'Buy paint');

    await press('ArrowRight', 'Sand fence');
    await press('ArrowLeft', 'Sand fence');
    await expectTree(page, ['Buy paint', '  Sand fence', ...OPENED.slice(3)]);
    await press('ArrowLeft', 'Buy paint');
    await press('Space', 'Buy paint');
    await expectTree(page, ['Buy paint', ...OPENED.slice(3)]);
    await expect(treeRow(page, 'Buy paint')).toHaveAttribute('aria-expanded', 'false');
    await press('Space', 'Buy paint');
    await expectTree(page, ['Buy paint', '  Sand fence', ...OPENED.slice(3)]);
    await press('ArrowDown', 'Sand fence');
    await press('ArrowRight', 'Sand fence');
    await expectTree(page, OPENED);
  });

  test('with Ctrl, Alt or Meta held, they are left to the browser', async ({ page, signUp }) => {
    await signUp(page, 'tree-keys-held');
    await openMoving(page);
    await page.evaluate(() => {
      const keys: KeyboardEvent[] = [];
      window.addEventListener('keydown', (event) => keys.push(event), true);
      Object.assign(window, { keys });
    });
    const row = treeRow(page, 'Sand fence');
    await row.focus();
    for (const held of ['Control', 'Alt', 'Meta']) {
      for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']) {
        await page.keyboard.press(`${held}+${key}`);
        await rowsSettled(page);
        await expectTree(page, OPENED);
        await expect(row, `${held}+${key}`).toBeFocused();
      }
    }
    const prevented = await page.evaluate(() =>
      (window as unknown as { keys: KeyboardEvent[] }).keys
        .filter((event) => event.defaultPrevented)
        .map((event) => event.key),
    );
    expect(prevented).toEqual([]);
  });

  test('Enter opens the task, and closing it returns to the row', async ({ page, signUp }) => {
    await signUp(page, 'tree-keys-enter');
    await openMoving(page);
    const row = treeRow(page, 'Buy paint');
    await row.focus();
    await page.keyboard.press('Enter');
    await expect(taskDialog(page).getByRole('textbox', { name: 'Title' })).toHaveText('Buy paint');
    await closeTask(page);
    await expect(row).toBeFocused();
    await expectTree(page, OPENED);

    // With another key held it isn't ours, nor Quasar's, which would fold the row.
    for (const held of ['Control', 'Meta', 'Shift', 'Alt']) {
      await page.keyboard.press(`${held}+Enter`);
      await rowsSettled(page);
      await expect(taskDialog(page), held).toHaveCount(0);
      await expectTree(page, OPENED);
    }

    // In a row, Enter is its control's.
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(item(page, 'Open')).toBeFocused();
  });
});

for (const [device, viewport] of [
  ['a desktop', DESKTOP],
  ['a phone', PHONE],
] as const) {
  const phone = viewport === PHONE;
  const name = (test: string) => `tree-${test}-${phone ? 'phone' : 'desktop'}`;

  test.describe(`on ${device}`, () => {
    test.use({ viewport, hasTouch: phone, isMobile: phone });
    startAtNoon();

    test('pressing a row folds it, and pressing what is in it does not', async ({
      page,
      signUp,
      context,
    }) => {
      await signUp(page, name('press'));
      await openMoving(page);
      const row = treeRow(page, 'Fix gate latch');
      await pressRow(row);
      await expectTree(page, [...OPENED.slice(0, 4), 'Renew passport']);
      await pressRow(row);
      await expectTree(page, OPENED);

      await title(row, 'Fix gate latch').click();
      await expect(taskDialog(page)).toBeVisible();
      await closeTask(page);
      await expectTree(page, OPENED);

      // Folded, so a press would unfold it.
      const fence = treeRow(page, 'Paint fence').last();
      await places(fence).click();
      await expect(page.getByRole('dialog', { name: 'Paint fence is under' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expectTree(page, OPENED);

      if (phone) {
        await holdRow(page, 'Fix gate latch');
        await expect(page.getByRole('dialog', { name: 'Fix gate latch' })).toBeVisible();
        await page.waitForTimeout(300);
      } else {
        await row.getByRole('button', { name: 'More for Fix gate latch' }).click();
        await expect(item(page, 'Open')).toBeFocused();
      }
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menuitem')).toHaveCount(0);
      await expectTree(page, OPENED);

      if (phone) return;
      const opened = context.waitForEvent('page');
      await title(row, 'Fix gate latch').click({ modifiers: ['ControlOrMeta'] });
      // The app is open in one tab at a time, so the other only says so.
      await expect(await opened).toHaveURL(/\/presets\/all\/tree\?task=/);
      await expect(taskDialog(page)).toHaveCount(0);
      await expectTree(page, OPENED);
    });

    test("a row's menu opens the task, and closing it returns to where it was", async ({
      page,
      signUp,
    }) => {
      await signUp(page, name('menu'));
      await openMoving(page);
      const row = treeRow(page, 'Renew passport');
      if (phone) await holdRow(page, 'Renew passport');
      else await rowMore(page, 'Renew passport').click();
      await expect(page.getByRole('menuitem')).toHaveText(['Open', 'Delete']);
      await item(page, 'Open').click();
      await expect(taskDialog(page)).toBeVisible();
      await closeTask(page);
      await expect(
        phone ? title(row, 'Renew passport') : rowMore(page, 'Renew passport'),
      ).toBeFocused();
    });

    test('a row and the tree are named for what they show', async ({ page, signUp }) => {
      await signUp(page, name('names'));
      const idOf = await openMoving(page);
      await expect(page.getByRole('tree', { name: 'All tasks', exact: true })).toBeVisible();
      const fence = treeRow(page, 'Paint fence').first();
      await expect(fence).toHaveAccessibleName(
        'Paint fence, waiting, 4 after, Deadline Fri, Jan 9, 2099, House, also under Fix gate latch',
      );
      // It follows its task.
      await setTaskFields(page, idOf('Paint fence'), { deadline: null, schedule: '2027-01-01' });
      await expect(fence).toHaveAccessibleName(
        'Paint fence, waiting, 4 after, Scheduled Tomorrow, House, also under Fix gate latch',
      );
      await page.goto('/presets/inbox/tree');
      await page.goto('/presets/upcoming/tree');
      await expect(page.getByRole('tree', { name: 'Upcoming', exact: true })).toBeVisible();
    });

    test('"also under" lists the places a task is in', async ({ page, signUp }) => {
      await signUp(page, name('places'));
      await openMoving(page);
      const button = places(treeRow(page, 'Paint fence').last());
      // On phones an icon, whose text is its name, and the number.
      await expect(button).toHaveText(phone ? /2$/ : 'also under Sand fence');
      await expect(button).toHaveAccessibleName(phone ? 'In 2 places' : 'also under Sand fence');
      await button.click();
      const list = page.getByRole('dialog', { name: 'Paint fence is under' });
      await expect(list.getByRole('listitem')).toHaveText(['Fix gate latch (here)', 'Sand fence']);
      await page.keyboard.press('Escape');
      await expect(list).toHaveCount(0);
      await expect(button).toBeFocused();
    });

    test('Show them goes to the first row, and Dismiss to the current one', async ({
      page,
      signUp,
    }) => {
      await signUp(page, name('show'));
      const done = { completedAt: '2026-12-31T09:00:00.000Z' };
      await openTree(page, [
        { title: 'A', fields: done },
        { title: 'B', fields: done },
      ]);
      await page.getByRole('button', { name: 'Show them' }).click();
      await expect(treeRow(page, 'A')).toBeFocused();
      await rowsSettled(page);

      const dismiss = page.getByRole('main').getByRole('button', { name: 'Dismiss' });
      await page.keyboard.press('ArrowDown');
      await expect(treeRow(page, 'B')).toBeFocused();
      await dismiss.click();
      await expect(dismiss).toHaveCount(0);
      await expect(treeRow(page, 'B')).toBeFocused();
    });

    test("a blocked task's checkbox opens the warning", async ({ page, signUp }) => {
      await signUp(page, name('blocked'));
      await openMoving(page);
      const checkbox = treeRow(page, 'Sand fence').getByRole('checkbox');
      await checkbox.focus();
      await page.keyboard.press('Space');
      const warning = page.getByRole('dialog', { name: '“Sand fence” has 1 open prerequisite' });
      await expect(warning).toBeVisible();
      await warning.getByRole('button', { name: 'Cancel' }).click();
      await expect(warning).toHaveCount(0);
      await expect(checkbox).toBeFocused();
      await expectTree(page, OPENED);

      await checkbox.click();
      await warning.getByRole('button', { name: 'Complete “Sand fence”' }).click();
      await expectTree(page, ['Buy paint', ...OPENED.slice(3)]);
    });

    test('a wide tree scrolls sideways in itself, and no title is cut off', async ({
      page,
      signUp,
    }) => {
      await signUp(page, name('wide'));
      const long = (n: number) =>
        `Step ${String(n)}: ask each of the three painters for a price that covers the gate and the shed` +
        ', with two coats, the sanding and the paint itself, and when they could start on it';
      const steps = Array.from({ length: 8 }, (_, n) => long(n));
      await openTree(
        page,
        steps.map((step, n) => ({
          title: step,
          ...(n === 0 ? {} : { after: [long(n - 1)] }),
          fields: { deadline: '2099-01-09', schedule: '2098-12-24' },
        })),
        steps.slice(0, -1),
      );
      await expect(page.getByRole('treeitem')).toHaveCount(8);
      for (const step of steps) {
        const cut = await title(treeRow(page, step), step).evaluate((link) => {
          const box = link.getBoundingClientRect();
          // What comes after it starts where it ends, and nothing around it cuts it off.
          const text = document.createRange();
          text.selectNodeContents(link);
          const row = link.closest('[role="treeitem"]')?.getBoundingClientRect();
          const end = text.getBoundingClientRect().right;
          return end > box.right + 1 || end > (row?.right ?? 0) + 1 || box.height > 40;
        });
        expect(cut, step).toBe(false);
      }
      const width = (of: 'scrollWidth' | 'clientWidth') =>
        page.evaluate((key) => document.documentElement[key], of);
      expect(await width('scrollWidth')).toBe(await width('clientWidth'));
      // The last one's end can be scrolled to.
      const last = treeRow(page, long(7));
      const right = () => last.evaluate((row) => row.getBoundingClientRect().right);
      const screen = await width('clientWidth');
      expect(await right()).toBeGreaterThan(screen + 100);
      await last.evaluate((row) => {
        row.scrollIntoView({ inline: 'end', block: 'nearest' });
      });
      expect(await right()).toBeLessThanOrEqual(screen + 1);
      expect(await page.evaluate(() => window.scrollX)).toBe(0);
    });

    test('rows and what is in them are big enough', async ({ page, signUp }) => {
      await signUp(page, name('sizes'));
      await openMoving(page);
      const least = phone ? 44 : 24;
      for (const row of await page.getByRole('treeitem').all()) {
        expect((await row.boundingBox())?.height).toBeGreaterThanOrEqual(least);
        const link = row.getByRole('link');
        for (const control of [
          row.getByRole('checkbox'),
          link,
          ...(await row.getByRole('button').all()),
        ]) {
          const area = await pressArea(control);
          const what = `${await control.evaluate((e) => e.outerHTML.slice(0, 80))} ${JSON.stringify(area)}`;
          // Where a row has two lines, its title and "⧉ 2" leave each other room.
          const shared =
            (await row.locator('.line').count()) > 1 &&
            (await control.evaluate((e) =>
              e.matches('[data-control="title"], [data-control="places"]'),
            ));
          expect(area.height, what).toBeGreaterThanOrEqual(shared ? 24 : least);
          expect(area.width, what).toBeGreaterThanOrEqual(least);
        }
      }
      // The button for a task's places makes its row no taller.
      const heightOf = async (task: string) =>
        (await treeRow(page, task).first().boundingBox())?.height;
      expect(await heightOf('Paint fence')).toBe(await heightOf('Sand fence'));
    });

    test("a press on a title's letters lands on it, also where a repeated task has a line below", async ({
      page,
      signUp,
    }) => {
      await signUp(page, name('letters'));
      await openTree(
        page,
        [
          { title: 'Buy paint' },
          { title: 'Fix gate latch' },
          // "⧉ 2" is under the start of the one, and under the middle of the other.
          { title: 'Paint fence', after: ['Buy paint', 'Fix gate latch'] },
          {
            title: 'Agree on the jagged edge by the gate',
            after: ['Buy paint', 'Fix gate latch'],
            fields: { deadline: '2099-01-09' },
          },
        ],
        ['Buy paint'],
      );
      for (const task of ['Paint fence', 'Agree on the jagged edge by the gate']) {
        const row = treeRow(page, task);
        await expect(places(row)).toBeVisible();
        const missed = await title(row, task).evaluate((link) => {
          link.scrollIntoView({ block: 'center' });
          const letters = document.createRange();
          letters.selectNodeContents(link);
          const { left, right, top, bottom } = letters.getBoundingClientRect();
          const seen: string[] = [];
          for (let x = left + 1; x < right; x += 2) {
            for (const y of [(top + bottom) / 2, bottom - 1]) {
              const hit = document.elementFromPoint(x, y);
              if (!link.contains(hit)) {
                seen.push(`${String(x - left)} px in, ${String(y - top)} px down`);
              }
            }
          }
          return seen;
        });
        expect(missed, task).toEqual([]);
      }
    });

    test('the tree says how its rows nest and which are open', async ({ page, signUp }) => {
      await signUp(page, name('roles'));
      await openMoving(page);
      await expect(page.getByRole('main')).toMatchAriaSnapshot(`
        - tree "All tasks":
          - treeitem /^Buy paint, next up, .* House$/ [expanded] [level=1]
          - treeitem /^Sand fence, waiting, .* House$/ [expanded] [level=2]
          - treeitem /^Paint fence, .* also under Fix gate latch$/ [level=3]
          - treeitem /^Fix gate latch, next up, .* House$/ [expanded] [level=1]
          - treeitem /^Paint fence, .* also under Sand fence$/ [level=2]
          - treeitem /^Renew passport, next up, Selling$/ [level=1]
      `);
      const states = await page
        .getByRole('treeitem')
        .evaluateAll((rows) =>
          rows.map((row) =>
            ['aria-level', 'aria-expanded', 'aria-posinset', 'aria-setsize'].map((attribute) =>
              row.getAttribute(attribute),
            ),
          ),
        );
      expect(states).toEqual([
        ['1', 'true', '1', '3'],
        ['2', 'true', '1', '1'],
        ['3', 'false', '1', '1'],
        ['1', 'true', '2', '3'],
        ['2', 'false', '1', '1'],
        ['1', null, '3', '3'],
      ]);
    });

    for (const colorScheme of ['dark', 'light'] as const) {
      test(`a row reads well in the ${colorScheme} theme`, async ({ page, signUp }) => {
        await page.emulateMedia({ colorScheme });
        await signUp(page, name(`contrast-${colorScheme}`));
        await addOnServer(page, [
          { title: 'Borrow sander', list: 'House' },
          { title: 'Buy paint' },
          { title: 'Sand fence', list: 'House', after: ['Buy paint'] },
          { title: 'Paint fence', after: ['Sand fence'], fields: { deadline: '2026-12-29' } },
          { title: 'Hang gate', after: ['Borrow sander'], fields: { schedule: '2026-12-31' } },
          { title: 'Sell house', after: ['Paint fence'] },
        ]);
        await page.goto('/presets/inbox/tree');
        for (const branch of ['Buy paint', 'Sand fence']) await pressArrow(treeRow(page, branch));
        const text = (row: string, words: string) => treeRow(page, row).getByText(words);
        const colorOf = (task: string) =>
          title(treeRow(page, task), task).evaluate((link) => getComputedStyle(link).color);
        expect(await colorOf('Sand fence')).not.toBe(await colorOf('Buy paint'));
        for (const words of [
          // Dimmed.
          title(treeRow(page, 'Sand fence'), 'Sand fence'),
          title(treeRow(page, 'Buy paint'), 'Buy paint'),
          text('Paint fence', 'Overdue: '),
          text('Paint fence', '1 after'),
          text('Hang gate', 'Today'),
          text('Hang gate', '1 open prerequisite'),
          text('Sand fence', 'House'),
        ]) {
          expect(await lowestContrast(words), await words.innerText()).toBeGreaterThanOrEqual(4.5);
        }
        // The dates are small and grey as on List, their icons too, and an overdue one red.
        const look = (of: Locator) =>
          of.evaluate((element) => {
            const { color, fontSize, fontWeight } = getComputedStyle(element);
            return { color, fontSize, fontWeight };
          });
        const today = { words: text('Hang gate', 'Today'), icon: dateIcon(page, 'Hang gate') };
        const overdue = {
          words: text('Paint fence', 'Overdue: '),
          icon: dateIcon(page, 'Paint fence'),
        };
        for (const { words, icon } of [today, overdue]) {
          expect((await look(words)).fontSize).toBe('12px');
          expect((await look(icon)).color).toBe((await look(words)).color);
          expect(await lowestContrast(icon)).toBeGreaterThanOrEqual(4.5);
        }
        expect((await look(overdue.words)).fontWeight).toBe('500');
        expect((await look(overdue.words)).color).not.toBe((await look(today.words)).color);
        const pageColor = await page.evaluate(() => getComputedStyle(document.body).color);
        const titleLook = await look(title(treeRow(page, 'Hang gate'), 'Hang gate'));
        expect(titleLook).toMatchObject({ color: pageColor, fontSize: '14px' });
        const onTree = { today: await look(today.words), overdue: await look(overdue.words) };

        // What says by its shape whether a task can be done now needs 3:1.
        for (const row of ['Buy paint', 'Paint fence']) {
          const circle = treeRow(page, row).getByRole('checkbox').locator('.q-icon');
          expect(await lowestContrast(circle), row).toBeGreaterThanOrEqual(3);
        }

        await page.goto('/presets/inbox/list');
        expect({
          today: await look(taskRow(page, 'Hang gate').getByText('Today')),
          overdue: await look(taskRow(page, 'Paint fence').getByText('Overdue: ')),
        }).toEqual(onTree);
      });
    }
  });
}

test("someone who may only view a task can't complete it there", async ({
  browser,
  page,
  signUp,
}) => {
  const { bob } = await shareTask(browser, page, signUp, 'tree-viewer', { role: 'Viewer' });
  await closeTask(bob);
  await bob.goto('/presets/shared/tree');
  await bob.goto('/presets/all/tree');
  const row = treeRow(bob, 'Paint fence');
  for (const viewport of [DESKTOP, PHONE]) {
    await bob.setViewportSize(viewport);
    await expect(row).toHaveAccessibleName(/^Paint fence, next up/);
    await expect(row.locator('[data-circle="next-up"]')).toBeVisible();
    await expect(row.getByRole('checkbox')).toHaveCount(0);
    if (viewport === PHONE) await title(row, 'Paint fence').click({ button: 'right' });
    else await row.getByRole('button', { name: 'More for Paint fence' }).click();
    await expect(bob.getByRole('menuitem')).toHaveText(['Open']);
    await bob.keyboard.press('Escape');
    await expect(bob.getByRole('menuitem')).toHaveCount(0);
  }
  await bob.context().close();
});

test('with too many branches open, a line above the tree says so', async ({ page, signUp }) => {
  await signUp(page, 'tree-limit');
  await page.goto('/settings/tasks');
  const setting = page.getByRole('switch', { name: 'Expand repeated tasks everywhere' });
  await setting.click();
  await expect(setting).toHaveAttribute('aria-checked', 'true');
  // Two tasks at each step, both after both of the step before: each step doubles the rows.
  const steps = Array.from({ length: 13 }, (_, n) => [`L${String(n)}`, `R${String(n)}`]);
  await openTree(
    page,
    steps.flatMap((pair, n) =>
      pair.map((step) => ({ title: step, ...(n === 0 ? {} : { after: steps[n - 1] ?? [] }) })),
    ),
  );
  const line = page
    .getByRole('status')
    .filter({ hasText: 'Too many branches are open to show them all. Fold some to see the rest.' });
  await expect(treeRow(page, 'L0')).toBeVisible();
  await expect(line).toHaveCount(0);
  for (const [left = '', right = ''] of steps.slice(0, -1)) {
    for (const step of [left, right]) await pressArrow(treeRow(page, step).first());
  }
  await expect(line).toBeVisible();
  await pressArrow(treeRow(page, 'L0'));
  await pressArrow(treeRow(page, 'R0'));
  await expect(line).toHaveCount(0);
});

/** Tasks that stand alone: "T000", "T001" and so on. */
const alone = (count: number, letter = 'T'): ServerTask[] =>
  Array.from({ length: count }, (_, n) => ({ title: `${letter}${String(n).padStart(3, '0')}` }));

/** The rows wholly between the header and the tab bar: how far from the window's top each is, by its title. */
function inSight(page: Page): Promise<Record<string, number>> {
  return page.evaluate(() => {
    const from = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
    const to = document.querySelector('footer')?.getBoundingClientRect().top ?? window.innerHeight;
    const rows = [...document.querySelectorAll('[role="treeitem"]')].map((row) => ({
      title: row.querySelector('a')?.textContent?.trim() ?? '',
      box: row.getBoundingClientRect(),
    }));
    return Object.fromEntries(
      rows
        .filter(({ box }) => box.top >= from - 1 && box.bottom <= to + 1)
        .map(({ title, box }) => [title, box.top]),
    );
  });
}

/** Scrolls until a row is about in the middle of the window, and waits for it to be there. */
async function scrollToRow(page: Page, name: string, y: number): Promise<void> {
  await expect(page.getByRole('treeitem').first()).toBeVisible();
  await page.evaluate((to) => {
    window.scrollTo(0, to);
  }, y);
  const row = treeRow(page, name);
  await row.evaluate((element) => {
    element.scrollIntoView({ block: 'center' });
  });
  await expect.poll(async () => name in (await inSight(page))).toBe(true);
  // Until Quasar has drawn the rows around it, which takes a pause of 35 ms.
  await page.waitForTimeout(200);
}

/** Every row in `before` that is still in sight is where it was, within `px`; and most of them are. */
async function expectStill(page: Page, before: Record<string, number>, px: number): Promise<void> {
  const now = await inSight(page);
  const both = Object.keys(before).filter((name) => name in now);
  expect(both.length).toBeGreaterThan(Object.keys(before).length * 0.7);
  for (const name of both) {
    // Half a pixel more, as the browser rounds where it scrolls to.
    expect(Math.abs((now[name] ?? 0) - (before[name] ?? 0)), name).toBeLessThanOrEqual(px + 0.5);
  }
}

for (const [device, viewport] of [
  ['a desktop', DESKTOP],
  ['a phone', PHONE],
] as const) {
  const phone = viewport === PHONE;
  const user = (test: string) => `tree-${test}-${phone ? 'phone' : 'desktop'}`;
  const height = phone ? 44 : 30;

  test.describe(`as rows change and the page scrolls, on ${device}`, () => {
    test.use({ viewport, hasTouch: phone, isMobile: phone });

    /** Deletes a task by its row's menu. */
    async function deleteRow(page: Page, name: string): Promise<void> {
      if (!phone) {
        await chooseInRow(page, name, 'Delete');
        return;
      }
      await holdRow(page, name);
      await item(page, 'Delete').click();
    }

    test('a ticked root leaves its open branch at the top level, with focus in it, until Undo', async ({
      page,
      signUp,
    }) => {
      await signUp(page, user('tick'));
      await openTree(
        page,
        [
          { title: 'A' },
          { title: 'B', after: ['A'] },
          { title: 'C', after: ['B'] },
          { title: 'D', after: ['A'] },
          { title: 'Z' },
        ],
        ['A', 'B'],
      );
      const whole = ['A', '  B', '    C', '  D', 'Z'];
      await expectTree(page, whole);
      await treeRow(page, 'A').getByRole('checkbox').click();
      await expectTree(page, ['B', '  C', 'D', 'Z']);
      await expect(treeRow(page, 'B')).toBeFocused();

      await undoNotice(page).getByRole('button', { name: 'Undo' }).click();
      await expectTree(page, whole);
      await expect(treeRow(page, 'B')).toHaveAttribute('aria-expanded', 'true');
    });

    test('focus goes on when a menu or the warning takes the row away', async ({
      page,
      signUp,
    }) => {
      await signUp(page, user('away'));
      const tasks = [{ title: 'A' }, { title: 'B', after: ['A'] }, { title: 'C', after: ['B'] }];
      await openTree(page, [...tasks, { title: 'Y' }, { title: 'Z' }], ['A', 'B']);
      await deleteRow(page, 'Y');
      await expectTree(page, ['A', '  B', '    C', 'Z']);
      await expect(treeRow(page, 'Z')).toBeFocused();
      await deleteRow(page, 'Z');
      await expectTree(page, ['A', '  B', '    C']);
      await expect(treeRow(page, 'C')).toBeFocused();

      await treeRow(page, 'B').getByRole('checkbox').click();
      const warning = page.getByRole('dialog', { name: '“B” has 1 open prerequisite' });
      await warning.getByRole('button', { name: 'Complete “B”' }).click();
      await expectTree(page, ['A', 'C']);
      await expect(warning).toHaveCount(0);
      await expect(treeRow(page, 'C')).toBeFocused();
    });

    test('a row that goes later, by another device, moves neither focus nor the page', async ({
      page,
      signUp,
    }) => {
      await signUp(page, user('later'));
      const recurrence = { kind: 'fixed', unit: 'day', every: 1, anchor: '2099-06-01' };
      const fields = { schedule: '2099-06-01', recurrence };
      const idOf = await openTree(page, [{ title: 'A', fields }, ...alone(60)]);
      if (phone) await holdRow(page, 'A');
      else await rowMore(page, 'A').click();
      await item(page, 'Skip this occurrence').click();
      await expect(treeRow(page, 'A')).toContainText('Jun 2, 2099');
      // Chosen before the menu has faded in, Quasar gives focus back again once its timer for that is done.
      await page.waitForTimeout(400);
      await page.evaluate(() => {
        (document.activeElement as HTMLElement | null)?.blur();
      });
      await scrollToRow(page, 'T030', 30 * height);
      const before = await inSight(page);
      await trashOnServer(page, idOf('A'));
      await expect(treeRow(page, 'T030')).toHaveAttribute('aria-posinset', '31');
      // Focus would move a moment after the row goes.
      await page.waitForTimeout(300);
      await expect(page.locator(':focus')).toHaveCount(0);
      await expectStill(page, before, 1);
    });

    /** A branch deep in a long tree, with focus in it, that another device puts under "P", just above it. */
    async function openDeep(page: Page, open: string[]) {
      const branch = Array.from({ length: 5 }, (_, n) => ({
        title: `R${String(n)}`,
        after: ['R'],
      }));
      const idOf = await openTree(
        page,
        [
          ...alone(60),
          { title: 'P' },
          { title: 'Q', after: ['P'] },
          { title: 'R' },
          ...branch,
          ...alone(60, 'U'),
        ],
        [],
      );
      await scrollToRow(page, 'P', 60 * height);
      for (const name of open) await pressArrow(treeRow(page, name));
      await scrollToRow(page, 'R', 60 * height);
      await treeRow(page, 'R3').getByRole('checkbox').focus();
      await expect.poll(() => focused(page)).toBe('R3: Complete R3');
      return idOf;
    }

    test('a branch put under an open task by another device keeps focus, its place and what is open', async ({
      page,
      signUp,
    }) => {
      await signUp(page, user('under-open'));
      const idOf = await openDeep(page, ['P', 'R']);
      const before = await inSight(page);
      await linkOnServer(page, idOf('P'), idOf('R'));
      await trashOnServer(page, idOf('T005'));
      await expect(treeRow(page, 'P')).toHaveAttribute('aria-posinset', '60');
      await expect(treeRow(page, 'R')).toHaveAttribute('aria-level', '2');
      await expect(treeRow(page, 'R3')).toHaveAttribute('aria-level', '3');
      await expect.poll(() => focused(page)).toBe('R3: Complete R3');
      await expectStill(page, before, height);
    });

    test('put under a folded task, it gives focus to that, and is still open inside', async ({
      page,
      signUp,
    }) => {
      await signUp(page, user('under-folded'));
      const idOf = await openDeep(page, ['R']);
      const { P: top = 0 } = await inSight(page);
      await linkOnServer(page, idOf('P'), idOf('R'));
      await trashOnServer(page, idOf('T005'));
      await expect(treeRow(page, 'P')).toHaveAttribute('aria-posinset', '60');
      await expect(treeRow(page, 'R')).toHaveCount(0);
      await expect(treeRow(page, 'P')).toBeFocused();
      expect(Math.abs(((await inSight(page))['P'] ?? 0) - top)).toBeLessThanOrEqual(height);
      await pressArrow(treeRow(page, 'P'));
      await expect(treeRow(page, 'R')).toHaveAttribute('aria-expanded', 'true');
      await expect(treeRow(page, 'R3')).toBeVisible();
    });

    test('rows stay put when others change several times before a frame is drawn', async ({
      page,
      signUp,
      insertSaved,
    }) => {
      const name = user('frames');
      await signUp(page, name);
      const sorts = [{ by: 'title', direction: 'asc' }] as const;
      const saved = await insertSaved(name, 'Mine', { view: { sorts: [...sorts] } });
      await addOnServer(page, alone(150));
      await page.goto(`/presets/saved-${saved}/tree`);
      const rows = (count: number) =>
        expect(page.getByRole('treeitem').first()).toHaveAttribute('aria-setsize', String(count));
      await rows(150);
      await scrollToRow(page, 'T098', 98 * height);

      // No frame is drawn until they are let go, as in a hidden tab.
      const holdFrames = () =>
        page.evaluate(() => {
          const real = window.requestAnimationFrame.bind(window);
          const waiting: FrameRequestCallback[] = [];
          window.requestAnimationFrame = (callback) => waiting.push(callback);
          Object.assign(window, {
            letGo: () => {
              window.requestAnimationFrame = real;
              for (const callback of waiting) callback(performance.now());
            },
          });
        });
      const letGo = async () => {
        await page.evaluate(() => {
          (window as unknown as { letGo: () => void }).letGo();
        });
        await page.waitForTimeout(200);
      };
      let before = await inSight(page);
      await holdFrames();
      for (const [n, title] of ['A1', 'A2', 'A3'].entries()) {
        await addOnServer(page, [{ title }]);
        await rows(151 + n);
      }
      await letGo();
      await expectStill(page, before, 1);

      // Scrolled in between, they stay where that took them.
      await holdFrames();
      await addOnServer(page, [{ title: 'A4' }]);
      await rows(154);
      await page.evaluate((by) => {
        window.scrollBy(0, by);
      }, 5 * height);
      before = await inSight(page);
      await addOnServer(page, [{ title: 'A5' }]);
      await rows(155);
      await letGo();
      await expectStill(page, before, 1);
    });

    test("closing a task's dialog gives focus to its row, which moved meanwhile", async ({
      page,
      signUp,
    }) => {
      await signUp(page, user('dialog'));
      const idOf = await openTree(
        page,
        [
          { title: 'P' },
          { title: 'Q', after: ['P'] },
          { title: 'N' },
          { title: 'R' },
          { title: 'S' },
          { title: 'Z' },
        ],
        ['P'],
      );
      // By another device, under an open task.
      await title(treeRow(page, 'R'), 'R').click();
      await expect(taskDialog(page)).toBeVisible();
      await linkOnServer(page, idOf('P'), idOf('R'));
      await expect(treeRow(page, 'R')).toHaveAttribute('aria-level', '2');
      await closeTask(page);
      await expect(title(treeRow(page, 'R'), 'R')).toBeFocused();

      // In the dialog itself, under a folded one: that has focus.
      await treeRow(page, 'S').focus();
      await page.keyboard.press('Enter');
      await expect(taskDialog(page)).toBeVisible();
      await addLink(page, 'N');
      await closeTask(page);
      await expect(treeRow(page, 'S')).toHaveCount(0);
      await expect(treeRow(page, 'N')).toBeFocused();

      // Not if the user has gone elsewhere as it closes.
      await treeRow(page, 'Z').focus();
      await page.keyboard.press('Enter');
      await expect(taskDialog(page)).toBeVisible();
      await linkOnServer(page, idOf('P'), idOf('Z'));
      await expect(treeRow(page, 'Z')).toHaveAttribute('aria-level', '2');
      await page.evaluate(() => {
        // As soon as the dialog has let go of focus.
        window.addEventListener('popstate', () => {
          setTimeout(() => document.querySelector<HTMLElement>('header button')?.focus(), 100);
        });
      });
      await closeTask(page);
      // Focus would move once the dialog has faded out.
      await page.waitForTimeout(300);
      await expect(page.locator('header button').first()).toBeFocused();
    });

    test('a row that moves keeps its focus, and the others stay', async ({
      page,
      signUp,
      insertSaved,
    }) => {
      const name = user('move');
      await signUp(page, name);
      const sorts = [{ by: 'title', direction: 'asc' }] as const;
      const saved = await insertSaved(name, 'Mine', {
        view: { showCompleted: true, sorts: [...sorts] },
      });
      const idOf = await addOnServer(page, alone(50));
      await page.goto(`/presets/saved-${saved}/tree`);
      await scrollToRow(page, 'T025', 25 * height);

      // Completed tasks come last.
      const check = treeRow(page, 'T025').getByRole('checkbox');
      await check.focus();
      let before = await inSight(page);
      await page.keyboard.press('Space');
      await expect(treeRow(page, 'T025')).toHaveAttribute('aria-posinset', '50');
      await expect(check).toBeFocused();
      await expectStill(page, before, height);

      const link = title(treeRow(page, 'T026'), 'T026');
      await link.focus();
      before = await inSight(page);
      await setTaskFields(page, idOf('T026'), { title: 'T045, renamed' });
      const renamed = treeRow(page, 'T045, renamed');
      await expect(renamed).toHaveAttribute('aria-posinset', '45');
      await expect(title(renamed, 'T045, renamed')).toBeFocused();
      await expectStill(page, before, height);
    });

    test('a row that moves too far to be drawn leaves focus with the tree, which the keys go on from', async ({
      page,
      signUp,
      insertSaved,
    }) => {
      const name = user('move-far');
      await signUp(page, name);
      const saved = await insertSaved(name, 'Mine', { view: { showCompleted: true } });
      await addOnServer(page, alone(200));
      await page.goto(`/presets/saved-${saved}/tree`);
      await scrollToRow(page, 'T025', 25 * height);
      await treeRow(page, 'T025').getByRole('checkbox').focus();
      const before = await inSight(page);
      await page.keyboard.press('Space');
      await expect(treeRow(page, 'T025')).toHaveCount(0);
      await expect(page.getByRole('tree')).toBeFocused();
      await expectStill(page, before, height);
      await page.keyboard.press('ArrowUp');
      await expect.poll(() => focused(page)).toBe('T199');
      expect(Object.keys(await inSight(page))).toContain('T199');
    });

    test('deep in a long tree, completing through the warning moves focus on and the page not', async ({
      page,
      signUp,
    }) => {
      await signUp(page, user('warning'));
      const chain = [{ title: 'A' }, { title: 'B', after: ['A'] }, { title: 'C', after: ['B'] }];
      await openTree(page, [...alone(60), ...chain, ...alone(60, 'U')]);
      await scrollToRow(page, 'A', 60 * height);
      for (const name of ['A', 'B']) await pressArrow(treeRow(page, name));
      await treeRow(page, 'B').getByRole('checkbox').click();
      const warning = page.getByRole('dialog', { name: '“B” has 1 open prerequisite' });
      await expect(warning).toBeVisible();
      const before = await inSight(page);
      await warning.getByRole('button', { name: 'Complete “B”' }).click();
      await expect(warning).toHaveCount(0);
      await expect(treeRow(page, 'B')).toHaveCount(0);
      await expect(treeRow(page, 'C')).toHaveAttribute('aria-level', '1');
      await expect(treeRow(page, 'C')).toBeFocused();
      await expectStill(page, before, height);
    });

    test('scrolled sideways, the tree stays so once its widest row is drawn no more', async ({
      page,
      signUp,
    }) => {
      await signUp(page, user('sideways'));
      await openTree(page, [{ title: 'Ask for a price '.repeat(20).trim() }, ...alone(200)]);
      await expect(treeRow(page, 'T000')).toBeVisible();
      const sideways = (to?: number) =>
        page.getByRole('tree').evaluate((tree, left) => {
          const frame = [...document.querySelectorAll('main *')].find(
            (element) => element.contains(tree) && getComputedStyle(element).overflowX === 'auto',
          );
          if (frame === undefined) throw new Error('nothing scrolls sideways');
          if (left !== null) frame.scrollLeft = left;
          return frame.scrollLeft;
        }, to ?? null);
      expect(await sideways(300)).toBe(300);
      await page.evaluate(() => {
        window.scrollTo(0, 5000);
      });
      await expect(treeRow(page, 'T000')).toHaveCount(0);
      await expect.poll(async () => Object.keys(await inSight(page)).length).toBeGreaterThan(10);
      expect(await sideways()).toBe(300);
    });

    test('a control that scrolls away has focus again once it is back', async ({
      page,
      signUp,
    }) => {
      await signUp(page, user('back'));
      await openTree(page, alone(300));
      // Far, and near enough that some of the same rows are drawn.
      for (const [name, y, away] of [
        ['T020', 20 * height, 250 * height],
        ['T070', 70 * height, 0],
      ] as const) {
        await scrollToRow(page, name, y);
        const check = treeRow(page, name).getByRole('checkbox');
        await check.evaluate((element) => {
          element.focus({ preventScroll: true });
        });
        await page.evaluate((to) => {
          window.scrollTo(0, to);
        }, away);
        await expect(treeRow(page, name)).toHaveCount(0);
        await expect(page.getByRole('tree')).toBeFocused();
        await page.evaluate((to) => {
          window.scrollTo(0, to);
        }, y - 200);
        await expect(check).toBeFocused();
        expect(Math.abs((await page.evaluate(() => window.scrollY)) - (y - 200))).toBeLessThan(5);
      }
    });

    test('some row is on screen in every frame while the page scrolls without a pause', async ({
      page,
      signUp,
    }) => {
      await signUp(page, user('scroll'));
      await openTree(page, alone(300));
      await expect(treeRow(page, 'T000')).toBeVisible();
      // Then by more than is drawn beyond the screen, as in a fast fling on a slow phone.
      for (const [by, count] of [
        [50, 60],
        [-50, 60],
        [1600, 5],
        [-1600, 5],
      ] as const) {
        const frames = await page.evaluate(
          ([step, count]) =>
            new Promise<{ y: number; rows: number }[]>((done) => {
              const seen: { y: number; rows: number }[] = [];
              const { port1, port2 } = new MessageChannel();
              // Comes once the frame has been drawn. The next one then scrolls before anything else, as
              // it does by a wheel or a finger.
              port1.onmessage = () => {
                const rows = [...document.querySelectorAll('[role="treeitem"]')].filter((row) => {
                  const box = row.getBoundingClientRect();
                  return box.bottom > 100 && box.top < window.innerHeight - 100;
                });
                seen.push({ y: window.scrollY, rows: rows.length });
                if (seen.length === count) done(seen);
                else next();
              };
              const next = () => {
                window.scrollBy(0, step);
                requestAnimationFrame(() => {
                  port2.postMessage(null);
                });
              };
              next();
            }),
          [by, count] as const,
        );
        const went = (frames.at(-1)?.y ?? 0) - (frames[0]?.y ?? 0);
        expect(Math.abs(went)).toBeGreaterThan(Math.abs(by) * (count - 1) * 0.98);
        // One frame can be empty after so long a step, while Quasar draws: without drawing where the
        // page has gone, at least three of the five are.
        const empty = frames.filter(({ rows }) => rows === 0);
        expect(empty.length, JSON.stringify(empty)).toBeLessThanOrEqual(count === 5 ? 1 : 0);
      }
    });

    test('scrolling as soon as there are rows goes as far as asked', async ({ page, signUp }) => {
      await signUp(page, user('scroll-first'));
      await addOnServer(page, alone(300));
      // While the page opens, what it shows is worked out several times.
      const went: number[] = [];
      for (let time = 0; time < 3; time++) {
        await page.goto('about:blank');
        await page.goto('/presets/all/tree', { waitUntil: 'commit' });
        went.push(
          await page.evaluate(
            () =>
              new Promise<number>((done) => {
                const { port1, port2 } = new MessageChannel();
                let steps = 0;
                const next = () => {
                  // As on a slow phone: what was worked out meanwhile comes between scroll and frame.
                  const until = performance.now() + 20;
                  while (performance.now() < until);
                  window.scrollBy(0, 150);
                  requestAnimationFrame(() => {
                    port2.postMessage(null);
                  });
                };
                // Once the frame has been drawn.
                port1.onmessage = () => {
                  if (++steps === 30) done(window.scrollY);
                  else next();
                };
                const start = () => {
                  if (document.querySelector('[role="treeitem"]') !== null) next();
                  else requestAnimationFrame(start);
                };
                start();
              }),
          ),
        );
      }
      for (const y of went) expect(Math.abs(y - 30 * 150), went.join(', ')).toBeLessThan(75);
    });

    test('a jump reaches the top, and the end but for a few rows, with rows of two heights', async ({
      page,
      signUp,
    }) => {
      await signUp(page, user('ends'));
      // On phones, a date makes a row higher.
      const fields = { deadline: '2099-01-09' };
      const tasks = alone(300).map((task, n) =>
        n >= 150 || n % 3 === 0 ? { ...task, fields } : task,
      );
      await openTree(page, tasks);
      await page.waitForTimeout(500);
      for (const to of ['end', 'top', 'end', 'top'] as const) {
        await page.evaluate((top) => {
          window.scrollTo(0, top ? 0 : document.documentElement.scrollHeight);
        }, to === 'top');
        await page.waitForTimeout(400);
        const left = await page.evaluate((top) => {
          const most = document.documentElement.scrollHeight - window.innerHeight;
          return top ? window.scrollY : most - window.scrollY;
        }, to === 'top');
        // The page grows as the rows at its end are measured, so a jump there can stop a few rows
        // short: see "Scrolling Tree" in docs/open-items.md.
        expect(left, to).toBeLessThanOrEqual(to === 'top' ? 1 : 4 * 53);
        if (to === 'top') expect(Object.keys(await inSight(page))).toContain('T000');
      }
    });

    test('a scroll just after Quasar chose which rows to draw is kept', async ({
      page,
      signUp,
    }) => {
      await signUp(page, user('scroll-kept'));
      await openTree(page, alone(300));
      await scrollToRow(page, 'T150', 150 * height);
      for (const by of [90, -90]) {
        const went = await page.evaluate(
          (step) =>
            new Promise<number>((done) => {
              const from = window.scrollY;
              const onScroll = () => {
                // Quasar's timer is for 35 ms after this. The page is busy until then, as in a slow
                // frame of a fling, and scrolls again before the frame in which Quasar moves it.
                setTimeout(() => {
                  window.scrollBy(0, step);
                  requestAnimationFrame(() => {
                    setTimeout(() => {
                      done(window.scrollY - from);
                    });
                  });
                }, 36);
                const until = performance.now() + 50;
                while (performance.now() < until);
              };
              window.addEventListener('scroll', onScroll, { once: true });
              window.scrollBy(0, step);
            }),
          by,
        );
        expect(Math.abs(went - 2 * by)).toBeLessThanOrEqual(1);
        // Until Quasar has drawn the rows around them.
        await page.waitForTimeout(200);
      }
    });
  });
}

test.describe('by keyboard, in a long tree', () => {
  test('Dismiss goes to the current row, though it is far from the page shown', async ({
    page,
    signUp,
  }) => {
    await signUp(page, 'tree-long-dismiss');
    await openTree(page, alone(200));
    await scrollToRow(page, 'T199', 200 * 30);
    await treeRow(page, 'T199').focus();
    await page.evaluate(() => {
      window.scrollTo(0, 0);
    });
    await expect(treeRow(page, 'T199')).toHaveCount(0);
    await page.getByRole('main').getByRole('button', { name: 'Dismiss' }).click();
    await expectAt(page, 'T199');
  });

  /** The row with focus is this one, and in sight. */
  async function expectAt(page: Page, name: string): Promise<void> {
    await expect.poll(() => focused(page)).toBe(name);
    await expect.poll(async () => Object.keys(await inSight(page))).toContain(name);
  }

  test('End, Home and a held Down leave focus on a row on screen', async ({ page, signUp }) => {
    await signUp(page, 'tree-long-keys');
    await openTree(page, alone(300));
    await treeRow(page, 'T000').focus();
    await page.keyboard.press('End');
    await expectAt(page, 'T299');
    await page.keyboard.press('Home');
    await expectAt(page, 'T000');
    for (let press = 0; press < 100; press++) await page.keyboard.press('ArrowDown');
    await expectAt(page, 'T100');
    for (let press = 0; press < 60; press++) await page.keyboard.press('ArrowUp');
    await expectAt(page, 'T040');
  });

  test('a key goes on from the row with focus, however far the page has scrolled', async ({
    page,
    signUp,
  }) => {
    await signUp(page, 'tree-long-away');
    await openTree(page, alone(300));
    for (const [key, to] of [
      ['ArrowDown', 'T021'],
      ['Tab', 'T020'],
      ['Enter', 'T020'],
    ] as const) {
      await scrollToRow(page, 'T020', 20 * 30);
      await treeRow(page, 'T020').focus();
      await page.evaluate(() => {
        window.scrollTo(0, 7000);
      });
      await expect(treeRow(page, 'T020')).toHaveCount(0);
      await page.keyboard.press(key);
      await expectAt(page, to);
      await expect(taskDialog(page)).toHaveCount(0);
    }
  });
});

const reverseButton = (page: Page) =>
  page.getByRole('banner').getByRole('button', { name: 'Reverse tree', exact: true });
const reverseItem = (page: Page) =>
  page.getByRole('menuitemcheckbox', { name: 'Reverse tree', exact: true });

test.describe('reversing', () => {
  startAtNoon();

  test('the button is only on Tree, pressed while reversed, and keeps focus', async ({
    page,
    signUp,
  }) => {
    await signUp(page, 'tree-reverse-button');
    await openMoving(page);
    const button = reverseButton(page);
    await expect(button).toHaveText(/Reverse$/);
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    // Drawn as an outline, then filled: told by more than colour.
    await expect(button).toHaveClass(/q-btn--outline/);
    for (const key of ['Enter', 'Space']) {
      await button.focus();
      await page.keyboard.press(key);
      const on = key === 'Enter';
      await expect(button).toHaveAttribute('aria-pressed', String(on));
      await expect(button).toHaveClass(on ? /q-btn--unelevated/ : /q-btn--outline/);
      await expect(treeRow(page, 'Sell house')).toHaveCount(on ? 1 : 0);
      await expect(button).toBeFocused();
    }
    const pages = page.getByRole('navigation', { name: 'Page' });
    await pages.getByRole('link', { name: 'List' }).click();
    await expect(page.getByRole('treeitem')).toHaveCount(0);
    await expect(button).toHaveCount(0);
  });

  test('each direction counts what it folds and keeps its own open branches, over a reload', async ({
    page,
    signUp,
  }) => {
    await signUp(page, 'tree-reverse-open');
    await openMoving(page);
    await reverseButton(page).click();
    // Nothing of what was opened the other way is open.
    await expectTree(page, ['Sell house', 'Renew passport']);
    await expect(treeRow(page, 'Sell house')).toHaveAccessibleName(/, 7 before\b/);
    await expect(treeRow(page, 'Sell house').getByText('7 before', { exact: true })).toBeVisible();
    await pressArrow(treeRow(page, 'Sell house'));
    const reversed = ['Sell house', '  Show house', 'Renew passport'];
    await expectTree(page, reversed);
    await expect(treeRow(page, 'Show house')).toHaveAccessibleName(/, 6 before\b/);

    await page.reload();
    await expectTree(page, reversed);
    await expect(reverseButton(page)).toHaveAttribute('aria-pressed', 'true');
    await reverseButton(page).click();
    await expectTree(page, OPENED);
    await reverseButton(page).click();
    await expectTree(page, reversed);
  });

  test('the rows start from the top, and Tab reaches the first one', async ({ page, signUp }) => {
    await signUp(page, 'tree-reverse-top');
    const many = Array.from({ length: 150 }, (_, n) => `T${String(n).padStart(3, '0')}`);
    await openTree(
      page,
      many.map((name) => ({ title: name })),
    );
    // A row far down is the one in use, and on screen.
    await treeRow(page, 'T000').focus();
    await page.keyboard.press('End');
    await expect(treeRow(page, 'T149')).toBeFocused();
    await rowsSettled(page);
    await reverseButton(page).click();
    await expect(reverseButton(page)).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await expect(treeRow(page, 'T000')).toBeInViewport();
    await rowsSettled(page);
    // After a click, Quasar keeps focus on an element inside the button, to show no ring.
    await expect(reverseButton(page).locator(':focus')).toHaveCount(1);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await page.getByRole('banner').getByRole('link', { name: 'Notifications' }).focus();
    for (let presses = 0; presses < 20 && (await focused(page)) === null; presses++) {
      await page.keyboard.press('Tab');
    }
    expect(await focused(page)).toBe('T000');
  });

  for (const [where, viewport] of [
    ['a phone', PHONE],
    ['a narrow window', { width: 700, height: 720 }],
  ] as const) {
    test(`on ${where}, it is a ticked item in ⋯, above Sort`, async ({ page, signUp }) => {
      await page.setViewportSize(viewport);
      await signUp(page, `tree-reverse-menu-${String(viewport.width)}`);
      await openMoving(page);
      await expect(reverseButton(page)).toHaveCount(0);
      const more = page.getByRole('banner').getByRole('button', { name: 'More' });
      await more.click();
      const item = reverseItem(page);
      await expect(item).toHaveAttribute('aria-checked', 'false');
      const top = async (of: Locator) => (await of.boundingBox())?.y ?? Number.NaN;
      expect(await top(item)).toBeLessThan(await top(page.getByRole('menuitem', { name: 'Sort' })));
      if (viewport === PHONE) {
        expect((await item.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      }
      // As the other ticked items: the menu stays.
      await item.click();
      await expect(item).toHaveAttribute('aria-checked', 'true');
      await expect(treeRow(page, 'Sell house')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(item).toBeHidden();
      await expect(more).toBeFocused();

      await page.goto('/presets/all/list');
      await more.click();
      await expect(page.getByRole('menuitem', { name: 'Sort' })).toBeVisible();
      await expect(item).toHaveCount(0);
    });
  }
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`the Reverse button reads well, pressed or not, in the ${colorScheme} theme`, async ({
    page,
    signUp,
  }) => {
    await page.emulateMedia({ colorScheme });
    await signUp(page, `tree-reverse-${colorScheme}`);
    await page.goto('/presets/all/tree');
    const button = reverseButton(page);
    const text = button.getByText('Reverse', { exact: true });
    expect(await lowestContrast(text)).toBeGreaterThanOrEqual(4.5);
    expect(await lowestContrast(button, 'edge')).toBeGreaterThanOrEqual(3);
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    // Once the fill has come, and what the click left on the button has gone.
    await button.blur();
    await page.mouse.move(0, 0);
    await expect.poll(() => lowestContrast(text)).toBeGreaterThanOrEqual(4.5);
    await expect.poll(() => lowestContrast(button, 'fill')).toBeGreaterThanOrEqual(3);
  });
}
