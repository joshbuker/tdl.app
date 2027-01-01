import type { CDPSession, Locator, Page } from '@playwright/test';
import {
  addLink,
  closeTask,
  createDialog,
  createList,
  createTag,
  deleteOpenTask,
  expect,
  expectTitle,
  hidePage,
  linkDialog,
  logIn,
  lowestContrast,
  openCreateDialog,
  openInbox,
  openNewTask,
  openTask,
  openTaskId,
  openTrash,
  searchField,
  searchResults,
  setTaskFields,
  shareTask,
  tagOption,
  tagPicker,
  taskDialog,
  test,
  trashRow,
  undoNotice,
  untilOnServer,
  waitForApplied,
} from './fixtures.ts';

// The title's box in the create dialog beyond the scenarios (see
// natural-language-entry.acceptance.test.ts): typing, cells, undo and phone keyboards.

// Thursday 24 December 2026, noon in the account's zone (the browser's, set at sign-up).
const THURSDAY = new Date('2026-12-24T12:00:00Z');

test.use({ timezoneId: 'Europe/London', permissions: ['clipboard-read', 'clipboard-write'] });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(THURSDAY);
});

const box = (page: Page): Locator => createDialog(page).getByRole('textbox', { name: 'Task name' });
const cells = (page: Page): Locator => box(page).locator('mark');
const options = (page: Page): Locator => createDialog(page).getByRole('option');
/** What they say, without their icons. */
const titles = (page: Page): Locator => options(page).locator('.ellipsis');
const menu = (page: Page): Locator => createDialog(page).getByRole('listbox');
const chip = (page: Page, name: RegExp): Locator =>
  createDialog(page).getByRole('button', { name });

/**
 * Waits until a row of the menu is chosen or not, and its background has finished fading to match:
 * contrast is read against it.
 */
async function expectChosen(row: Locator, chosen: boolean): Promise<void> {
  await expect(row).toHaveAttribute('aria-selected', String(chosen));
  await expect.poll(() => row.evaluate((element) => element.getAnimations().length)).toBe(0);
}

/** Opens an empty create dialog, closing the one that's open, and types in it. */
async function fresh(page: Page, text: string): Promise<void> {
  if (await createDialog(page).isVisible()) {
    // The first Escape only closes the menu, when it's open.
    if (await menu(page).isVisible()) {
      await page.keyboard.press('Escape');
      await expect(menu(page)).toBeHidden();
    }
    await page.keyboard.press('Escape');
    await expect(createDialog(page)).toBeHidden();
  }
  await openCreateDialog(page);
  await page.keyboard.type(text);
}

async function keys(page: Page, ...pressed: string[]): Promise<void> {
  for (const key of pressed) await page.keyboard.press(key);
}

/** The box has exactly this text, with exactly these words in cells. */
async function expectBox(page: Page, text: string, inCells: string[]): Promise<void> {
  await expectTitle(box(page), text);
  await expect(cells(page)).toHaveText(inCells);
}

/** Where the caret is in the box's text. */
function caret(page: Page): Promise<number | null> {
  return box(page).evaluate((element) => {
    const selection = getSelection();
    if (selection?.focusNode == null || !element.contains(selection.focusNode)) return null;
    const range = document.createRange();
    range.selectNodeContents(element);
    range.setEnd(selection.focusNode, selection.focusOffset);
    return range.toString().length;
  });
}

/** What a phone's keyboard or an input method does: a word that's still being made up. */
async function compose(keyboard: CDPSession, text: string): Promise<void> {
  await keyboard.send('Input.imeSetComposition', {
    text,
    selectionStart: text.length,
    selectionEnd: text.length,
  });
}

/** Selects from `start` to `end` in the box, as Android's keyboard does before replacing a word. */
async function select(page: Page, start: number, end: number): Promise<void> {
  await box(page).evaluate(
    (element, [from, to]) => {
      const place = (index: number): [Node, number] => {
        const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        let left = index;
        while (texts.nextNode()) {
          const { length } = texts.currentNode.textContent ?? '';
          if (left <= length) return [texts.currentNode, left];
          left -= length;
        }
        return [element, 0];
      };
      getSelection()?.setBaseAndExtent(...place(from), ...place(to));
    },
    [start, end] as const,
  );
}

/** Until the dialog shows what was done to it, and whatever that set moving in it has stopped. */
async function settled(page: Page, dialog = createDialog(page)): Promise<void> {
  await dialog.evaluate(async (element) => {
    const drawn = () => new Promise((resolve) => requestAnimationFrame(resolve));
    await drawn();
    await drawn();
    const moving = element.getAnimations({ subtree: true });
    await Promise.allSettled(moving.map(({ finished }) => finished));
    await drawn();
  });
}

/** Presses as a hand does, with time before letting go, when what's pressed must still be there. */
async function press(page: Page, target: Locator, dialog = createDialog(page)): Promise<void> {
  await settled(page, dialog);
  const before = await target.boundingBox();
  if (before === null) throw new Error('what to press is not shown');
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await settled(page, dialog);
  expect(await target.boundingBox()).toEqual(before);
  await page.mouse.up();
}

for (const [device, width, height, add] of [
  ['desktop', 1280, 720, 'Add'],
  ['phone', 390, 844, 'Save task'],
] as const) {
  test.describe(`Details typed in a title, on ${device}`, () => {
    test.use({ viewport: { width, height }, hasTouch: device === 'phone' });

    test('a dismissed word counts again once typed in, and undo goes back step by step', async ({
      page,
      signUpByRequest,
    }) => {
      const T = 'Call tomorrow';
      await signUpByRequest(page, `title-dismiss-${device}`);
      await fresh(page, T);
      await cells(page).click();
      await expectBox(page, T, []);
      await keys(page, 'End', 'Backspace');
      await expectBox(page, 'Call tomorro', []);
      await page.keyboard.type('w');
      await expectBox(page, T, ['tomorrow']);
      await keys(page, 'Control+z');
      await expectBox(page, 'Call tomorro', []);
      await keys(page, 'Control+z');
      await expectBox(page, T, []);
      await keys(page, 'Control+z');
      await expectBox(page, T, ['tomorrow']);
      await keys(page, 'Control+Shift+z');
      await expectBox(page, T, []);
      await keys(page, 'Control+y');
      await expectBox(page, 'Call tomorro', []);

      // One of two r's, deleted and typed again.
      await fresh(page, T);
      await cells(page).click();
      await keys(page, 'End', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'Backspace');
      await expectBox(page, 'Call tomorow', []);
      await page.keyboard.type('r');
      await expectBox(page, T, ['tomorrow']);
      expect(await caret(page)).toBe(10);

      // Typing elsewhere, or a letter after it that goes again, leaves it text.
      await fresh(page, T);
      await cells(page).click();
      await keys(page, 'End');
      await page.keyboard.type('x');
      await keys(page, 'Backspace');
      await expectBox(page, T, []);
      await page.keyboard.type(' ok');
      await expectBox(page, `${T} ok`, []);
      await keys(page, 'Home');
      await page.keyboard.type('Re');
      await expectBox(page, `Re${T} ok`, []);
    });

    test('Backspace and Delete at a cell dismiss it first', async ({ page, signUpByRequest }) => {
      const T = 'Call tomorrow';
      await signUpByRequest(page, `title-backspace-${device}`);
      await fresh(page, T);
      await keys(page, 'Backspace');
      await expectBox(page, T, []);
      expect(await caret(page)).toBe(13);
      await keys(page, 'Backspace');
      await expectBox(page, 'Call tomorro', []);
      await page.keyboard.type('w');
      await expectBox(page, T, ['tomorrow']);
      await keys(page, 'Backspace', 'Control+z');
      await expectBox(page, T, ['tomorrow']);

      await fresh(page, T);
      await keys(page, 'ArrowLeft', 'ArrowLeft', 'Backspace');
      await expectBox(page, T, []);
      expect(await caret(page)).toBe(11);
      await keys(page, 'Backspace');
      await expectBox(page, 'Call tomorow', []);

      const toCell = ['Home', ...Array<string>(5).fill('ArrowRight')];
      await fresh(page, T);
      await keys(page, ...toCell, 'Delete');
      await expectBox(page, T, []);
      await keys(page, 'Delete');
      await expectBox(page, 'Call omorrow', []);
      await fresh(page, T);
      await keys(page, ...toCell, 'Backspace');
      await expectBox(page, 'Calltomorrow', []);

      // Ordinary text, a selection and a whole word go at once.
      await fresh(page, `${T} ok`);
      await keys(page, 'Backspace', 'Backspace', 'Backspace');
      await expectBox(page, T, ['tomorrow']);
      await keys(page, 'Control+a', 'Backspace');
      await expectBox(page, '', []);
      await fresh(page, T);
      await keys(page, 'Control+Backspace');
      await expectBox(page, 'Call ', []);
    });

    test('one date at a time: the last one that is not dismissed', async ({
      page,
      signUpByRequest,
    }) => {
      await signUpByRequest(page, `title-one-date-${device}`);
      const doctor = 'Call doctor about Tuesday appointment';
      await fresh(page, doctor);
      await expectBox(page, doctor, ['Tuesday']);
      await page.keyboard.type(' tomorrow');
      await expectBox(page, `${doctor} tomorrow`, ['tomorrow']);
      await cells(page).click();
      await expectBox(page, `${doctor} tomorrow`, ['Tuesday']);
      await cells(page).click();
      await expectBox(page, `${doctor} tomorrow`, []);
      // Deleted instead of dismissed.
      await fresh(page, `${doctor} tomorrow`);
      await keys(page, 'Control+Backspace');
      await expectBox(page, `${doctor} `, ['Tuesday']);

      await fresh(page, 'Read tomorrow and tomorrow');
      await expect(cells(page)).toHaveCount(1);
      // The last one: nothing follows it.
      expect(await cells(page).evaluate((cell) => cell.nextSibling)).toBeNull();
      await cells(page).click();
      await expect(cells(page)).toHaveText(['tomorrow']);
      expect(await cells(page).evaluate((cell) => cell.nextSibling?.textContent)).toBe(
        ' and tomorrow',
      );
    });

    test('other cells stay as one is dismissed, and undo brings all of it back', async ({
      page,
      signUpByRequest,
    }) => {
      await signUpByRequest(page, `title-others-${device}`);
      await createList(page, 'Home');
      await createTag(page, 'phone');
      const text = 'Call plumber tomorrow at 3pm #Home @phone';
      await fresh(page, text);
      await expectBox(page, text, ['tomorrow at 3pm', '#Home', '@phone']);
      await cells(page).nth(1).click();
      await keys(page, 'End');
      await page.keyboard.type(' x');
      await expectBox(page, `${text} x`, ['tomorrow at 3pm', '@phone']);
      await keys(page, 'Control+a', 'Backspace');
      await expectBox(page, '', []);
      await keys(page, 'Control+z');
      await expectBox(page, `${text} x`, ['tomorrow at 3pm', '@phone']);

      // It is still plain text.
      await keys(page, 'Control+a', 'Control+c');
      const copied = await page.evaluate(async () => {
        const [item] = await navigator.clipboard.read();
        return { types: item?.types, text: await navigator.clipboard.readText() };
      });
      expect(copied).toEqual({ types: ['text/plain'], text: `${text} x` });
    });

    test('a press on the field puts focus in the box, and adding never takes it away', async ({
      page,
      signUpByRequest,
    }) => {
      await signUpByRequest(page, `title-press-${device}`);
      await fresh(page, 'Call');
      const field = await box(page).boundingBox();
      if (field === null) throw new Error('the box is not shown');
      for (const [x, y, typed] of [
        [field.x + field.width - 3, field.y + 3, ' the'],
        [field.x + field.width - 3, field.y + field.height - 2, ' plumber'],
      ] as const) {
        await createDialog(page).getByRole('textbox', { name: 'Notes' }).click();
        await expect(box(page)).not.toBeFocused();
        await page.mouse.click(x, y);
        await expect(box(page)).toBeFocused();
        await page.keyboard.type(typed);
      }
      await expectTitle(box(page), 'Call the plumber');

      await box(page).evaluate((element) => {
        element.addEventListener('blur', () => {
          element.dataset.blurred = 'yes';
        });
      });
      await keys(page, 'Enter');
      await expectTitle(box(page), '');
      await page.keyboard.type('Buy milk');
      await expectTitle(box(page), 'Buy milk');
      expect(await box(page).getAttribute('data-blurred')).toBeNull();
    });

    test('words being composed are read as they come, and drawn at their end', async ({
      page,
      signUpByRequest,
    }) => {
      await signUpByRequest(page, `title-compose-${device}`);
      await createList(page, 'Home');
      await openInbox(page);
      const keyboard = await page.context().newCDPSession(page);
      await fresh(page, 'Sweep ');
      await compose(keyboard, '#');
      await expect(titles(page)).toHaveText(['Home', 'Inbox']);
      await compose(keyboard, '#Ho');
      await expect(titles(page)).toHaveText(['Home', 'Create list “Ho”']);
      await expectBox(page, 'Sweep #Ho', []);
      await options(page).first().click();
      await expectBox(page, 'Sweep #Home ', ['#Home']);
      // What's typed after a pick is drawn, and is typing again: a step of its own to undo.
      await page.keyboard.type('tomorrow');
      await expectBox(page, 'Sweep #Home tomorrow', ['#Home', 'tomorrow']);
      await page.keyboard.type(' ');
      await compose(keyboard, 'at 5pm');
      await expectBox(page, 'Sweep #Home tomorrow at 5pm', ['#Home', 'tomorrow']);
      await keyboard.send('Input.insertText', { text: 'at 5pm' });
      await expectBox(page, 'Sweep #Home tomorrow at 5pm', ['#Home', 'tomorrow at 5pm']);

      // The chips and saving follow, though the cell waits for the end of the word.
      await fresh(page, 'Call ');
      await compose(keyboard, 'tomorrow');
      await expect(chip(page, /^Date: Tomorrow/)).toBeVisible();
      await expect(cells(page)).toHaveCount(0);
      await keyboard.send('Input.insertText', { text: 'tomorrow' });
      await expectBox(page, 'Call tomorrow', ['tomorrow']);
      expect(await caret(page)).toBe(13);

      // Added in the middle of a word: all of it is there, and the box is empty.
      await fresh(page, 'Buy milk ');
      await compose(keyboard, 'today');
      await createDialog(page).getByRole('button', { name: add, exact: true }).click();
      await expectTitle(box(page), '');
      await expect(box(page)).toBeFocused();
      await page.keyboard.type('Eggs');
      await expectTitle(box(page), 'Eggs');
      await keys(page, 'Escape');
      await expect(createDialog(page)).toBeHidden();
      await openTask(page, 'Buy milk');
    });

    test('text pasted while a word is being composed shows at once, and stays', async ({
      page,
      signUpByRequest,
    }) => {
      await signUpByRequest(page, `title-compose-paste-${device}`);
      const keyboard = await page.context().newCDPSession(page);
      await fresh(page, 'Buy ');
      await compose(keyboard, 'oat');
      await expectBox(page, 'Buy oat', []);
      await box(page).evaluate((element) => {
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', ' milk tomorrow');
        const paste = { clipboardData, bubbles: true, cancelable: true };
        element.dispatchEvent(new ClipboardEvent('paste', paste));
      });
      await expectBox(page, 'Buy oat milk tomorrow', ['tomorrow']);
      expect(await caret(page)).toBe(21);
      await page.keyboard.type(' ok');
      await expectBox(page, 'Buy oat milk tomorrow ok', ['tomorrow']);
      await keys(page, 'Control+z', 'Control+z');
      await expectBox(page, 'Buy oat milk tomorrow', ['tomorrow']);
      await keys(page, 'Control+z');
      await expectBox(page, 'Buy oat', []);
    });

    test('what is selected stays selected as the window or the box loses focus and gets it back', async ({
      page,
      signUpByRequest,
    }) => {
      await signUpByRequest(page, `title-selected-${device}`);
      const selected = () => page.evaluate(() => getSelection()?.toString());
      await fresh(page, 'Buy oat milk');
      // Another window comes to the front, and this one again: the box stays the page's own focus.
      const leaveAndReturn = () =>
        box(page).evaluate((element) => {
          element.dispatchEvent(new FocusEvent('blur'));
          element.dispatchEvent(new FocusEvent('focus'));
        });
      await select(page, 4, 7);
      await leaveAndReturn();
      expect(await selected()).toBe('oat');
      await keys(page, 'ArrowLeft', 'ArrowRight');
      expect(await caret(page)).toBe(5);
      await leaveAndReturn();
      expect(await caret(page)).toBe(5);

      // By keyboard, to the notes and back.
      await select(page, 4, 7);
      await keys(page, 'Tab');
      await expect(createDialog(page).getByRole('textbox', { name: 'Notes' })).toBeFocused();
      await keys(page, 'Shift+Tab');
      await expect(box(page)).toBeFocused();
      expect(await selected()).toBe('oat');
      await page.keyboard.type('soy');
      await expectTitle(box(page), 'Buy soy milk');
    });

    test('a word is selected, deleted and typed anew, as Android corrects one', async ({
      page,
      signUpByRequest,
    }) => {
      await signUpByRequest(page, `title-correct-${device}`);
      const keyboard = await page.context().newCDPSession(page);
      await fresh(page, 'Call tomorrow');
      await select(page, 5, 13);
      await page.evaluate(() => document.execCommand('delete'));
      await expectBox(page, 'Call ', []);
      await keyboard.send('Input.insertText', { text: 'today' });
      await expectBox(page, 'Call today', ['today']);
      expect(await caret(page)).toBe(10);

      // A suggestion that replaces the word straight away.
      await keyboard.send('Input.imeSetComposition', {
        text: 'monday',
        selectionStart: 6,
        selectionEnd: 6,
        replacementStart: 5,
        replacementEnd: 10,
      });
      await keyboard.send('Input.insertText', { text: 'monday ' });
      await expectBox(page, 'Call monday ', ['monday']);
      expect(await caret(page)).toBe(12);
    });

    test('a click on any letter of a cell dismisses it, and beside it only places the caret', async ({
      page,
      signUpByRequest,
    }) => {
      await signUpByRequest(page, `title-click-${device}`);
      for (const at of ['first', 'last', 'beside'] as const) {
        await fresh(page, 'Nap sat');
        const cell = await cells(page).boundingBox();
        if (cell === null) throw new Error('no cell');
        const x = { first: cell.x + 9, last: cell.x + cell.width - 9, beside: cell.x + 90 }[at];
        await keys(page, 'Home');
        await page.mouse.click(x, cell.y + cell.height / 2);
        await expectBox(page, 'Nap sat', at === 'beside' ? ['sat'] : []);
        if (at === 'beside') expect(await caret(page)).toBe(7);
      }

      // A selection made by dragging over it dismisses nothing.
      await fresh(page, 'Nap sat');
      const cell = await cells(page).boundingBox();
      if (cell === null) throw new Error('no cell');
      await page.mouse.move(cell.x - 20, cell.y + 10);
      await page.mouse.down();
      await page.mouse.move(cell.x + cell.width - 9, cell.y + 10, { steps: 4 });
      await page.mouse.up();
      await expectBox(page, 'Nap sat', ['sat']);
    });

    test('a long title wraps over three lines, then scrolls with the caret', async ({
      page,
      signUpByRequest,
    }) => {
      await signUpByRequest(page, `title-long-${device}`);
      await createTag(page, 'a tag with quite a long name');
      const words = 'Paint the old wooden fence behind the house and the shed ';
      await fresh(page, `Today ${words}@a tag with quite a long name ${words}${words}tomorrow`);
      await expect(cells(page)).toHaveText(['@a tag with quite a long name', 'tomorrow']);
      const seen = () =>
        box(page).evaluate((element) => {
          const view = element.getBoundingClientRect();
          const selection = getSelection();
          const line = selection?.getRangeAt(0).getClientRects()[0];
          const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight);
          return {
            lines: Math.round(view.height / lineHeight),
            scrolls: element.scrollHeight > element.clientHeight,
            sideways: element.scrollWidth > element.clientWidth,
            caretShows:
              line !== undefined && line.top >= view.top - 1 && line.bottom <= view.bottom + 1,
          };
        });
      const fine = { lines: 3, scrolls: true, sideways: false, caretShows: true };
      await expect.poll(seen).toEqual(fine);

      // Scrolled to its end, a click dismisses the cell it's in, and nothing moves.
      const text = (await box(page).textContent()) ?? '';
      await cells(page).last().click();
      await expect(cells(page)).toHaveText(['Today', '@a tag with quite a long name']);
      await expectTitle(box(page), text);
      expect(await caret(page)).toBeGreaterThan(text.length - 9);
      await expect.poll(seen).toEqual(fine);

      // Typing in the middle, with cells before and after it, keeps the caret there.
      await keys(page, 'Control+Home');
      for (let i = 0; i < 10; i++) await keys(page, 'ArrowRight');
      await page.keyboard.type('xyz');
      expect(await caret(page)).toBe(13);
      await expectTitle(box(page), `${text.slice(0, 10)}xyz${text.slice(10)}`);
      await expect.poll(seen).toEqual(fine);
      await keys(page, 'Control+z', 'Control+End');
      await expect.poll(seen).toEqual(fine);
      // Undone from the end, where the change was comes into view.
      await keys(page, 'Control+Shift+z');
      expect(await caret(page)).toBe(13);
      await expect.poll(seen).toEqual(fine);
    });

    test('a cell that wraps stays within the box, wherever it breaks', async ({
      page,
      signUpByRequest,
    }) => {
      await signUpByRequest(page, `title-wrap-${device}`);
      await createList(page, 'Home Garage');
      const start = device === 'phone' ? 'Paint ' : 'Paint the old wooden fence behind the ';
      await fresh(page, `${start}house #Home Garage by next friday at 5pm`);
      await expect(cells(page)).toHaveText(['#Home Garage', 'by next friday at 5pm']);
      await select(page, start.length, start.length);
      let wrapped = 0;
      // One letter at a time, so that each place in the cells comes to the line's end.
      for (let letters = 0; letters < 60; letters++) {
        await page.keyboard.type('i');
        const [lines, past] = await box(page).evaluate((element) => {
          const { left } = element.getBoundingClientRect();
          const right = left + element.clientWidth; // without its scrollbar
          const pieces = [...element.querySelectorAll('mark')].map((cell) => [
            ...cell.getClientRects(),
          ]);
          const outside = pieces
            .flat()
            .filter((piece) => piece.left < left - 0.5 || piece.right > right + 0.5);
          return [Math.max(...pieces.map(({ length }) => length)), outside.length];
        });
        expect(past, `after ${letters + 1} letters`).toBe(0);
        if (lines > 1) wrapped++;
      }
      expect(wrapped).toBeGreaterThan(10);
    });

    test('pasted and dropped text is plain, on one line, and one undo step', async ({
      page,
      signUpByRequest,
    }) => {
      await signUpByRequest(page, `title-paste-${device}`);
      await fresh(page, 'Buy milk');
      await page.evaluate(() =>
        navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob(['<h1>big</h1><b>bold</b> tomorrow'], { type: 'text/html' }),
            'text/plain': new Blob(['big\r\nbold tomorrow'], { type: 'text/plain' }),
          }),
        ]),
      );
      await select(page, 4, 4);
      await keys(page, 'Control+v');
      await expectBox(page, 'Buy big bold tomorrowmilk', []);
      expect(await caret(page)).toBe(21);
      await page.keyboard.type(' ');
      await expectBox(page, 'Buy big bold tomorrow milk', ['tomorrow']);
      expect(await box(page).evaluate((element) => element.querySelector('h1, b, br'))).toBeNull();
      await keys(page, 'Control+z', 'Control+z');
      await expectBox(page, 'Buy milk', []);

      // Over a selection.
      await keys(page, 'Control+a', 'Control+v');
      await expectBox(page, 'big bold tomorrow', ['tomorrow']);
      await keys(page, 'Control+a', 'Control+x');
      await expectBox(page, '', []);
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('big bold tomorrow');
      await keys(page, 'Control+z');
      await expectBox(page, 'big bold tomorrow', ['tomorrow']);

      // Dropped from elsewhere, at its start.
      const at = await box(page).boundingBox();
      if (at === null) throw new Error('the box is not shown');
      await box(page).evaluate(
        (element, [clientX, clientY]) => {
          const dataTransfer = new DataTransfer();
          dataTransfer.setData('text/html', '<b>Go</b>');
          dataTransfer.setData('text/plain', 'Go\n');
          const drop = { dataTransfer, clientX, clientY, bubbles: true, cancelable: true };
          element.dispatchEvent(new DragEvent('drop', drop));
        },
        [at.x + 1, at.y + at.height / 2] as const,
      );
      await expectBox(page, 'Go big bold tomorrow', ['tomorrow']);
      await keys(page, 'Control+z');
      await expectBox(page, 'big bold tomorrow', ['tomorrow']);
    });

    test('text dragged within the box moves, as one undo step', async ({
      page,
      signUpByRequest,
    }) => {
      await signUpByRequest(page, `title-drag-${device}`);
      await fresh(page, 'milk Buy today');
      await select(page, 0, 5);
      const at = await box(page).boundingBox();
      const cell = await cells(page).boundingBox();
      if (at === null || cell === null) throw new Error('no cell');
      const y = at.y + at.height / 2;
      for (let i = 0; i < 2; i++) {
        await page.mouse.move(at.x + 10, y);
        await page.mouse.down();
        await page.mouse.move(cell.x - 20, y, { steps: 5 });
        await page.mouse.move(cell.x - 3, y, { steps: 5 });
        await page.mouse.up();
        await expectBox(page, 'Buy milk today', ['today']);
        await box(page).focus();
        await keys(page, 'Control+z');
        await expectBox(page, 'milk Buy today', ['today']);
        await select(page, 0, 5);
      }
    });

    test('Ctrl+Z is the title’s alone, and an added title does not come back', async ({
      page,
      signUpByRequest,
    }) => {
      await signUpByRequest(page, `title-undo-${device}`);
      await createList(page, 'Home');
      await fresh(page, 'Buy milk #Ho');
      await keys(page, 'ArrowDown', 'ArrowUp', 'Enter');
      await expectBox(page, 'Buy milk #Home ', ['#Home']);
      await keys(page, 'Control+z');
      await expectBox(page, 'Buy milk #Ho', []);
      await keys(page, 'Control+Shift+z');
      await expectBox(page, 'Buy milk #Home ', ['#Home']);
      await keys(page, 'Enter');
      await expectTitle(box(page), '');

      const added = page.getByRole('main').getByRole('link', { name: 'Buy milk', exact: true });
      await expect(added).toBeVisible();
      await keys(page, 'Control+z', 'Control+z');
      await expectTitle(box(page), '');
      await page.keyboard.type('Buy eggs');
      await keys(page, 'Control+z', 'Control+z', 'Control+z', 'Control+z');
      await expectTitle(box(page), '');
      await expect(added).toBeVisible();
      await expect(page.getByText('Undo', { exact: true }).first()).toBeVisible();
    });

    test('the menu by keyboard and by touch', async ({ page, signUpByRequest }) => {
      await signUpByRequest(page, `title-menu-${device}`);
      for (const list of ['Home', 'Home Garage']) {
        await createList(page, list);
        await openInbox(page);
      }
      await fresh(page, 'Sweep #Ho');
      await expect(titles(page)).toHaveText(['Home', 'Home Garage', 'Create list “Ho”']);
      const chosen = menu(page).getByRole('option', { selected: true });
      await expect(chosen).toHaveAccessibleName('Home');
      const id = await chosen.getAttribute('id');
      expect(await box(page).getAttribute('aria-activedescendant')).toBe(id);
      await expect(box(page)).toHaveAttribute(
        'aria-controls',
        (await menu(page).getAttribute('id')) ?? '',
      );
      await keys(page, 'ArrowDown', 'ArrowDown');
      await expect(chosen).toHaveAccessibleName('Create list “Ho”');
      await keys(page, 'ArrowUp', 'Tab');
      await expectBox(page, 'Sweep #Home Garage ', ['#Home Garage']);
      await expect(menu(page)).toBeHidden();
      await expect(box(page)).toBeFocused();

      // By press, which leaves focus in the title.
      await fresh(page, 'Sweep #gar');
      if (device === 'phone') await options(page).first().tap();
      else await options(page).first().click();
      await expect(box(page)).toBeFocused();
      await page.keyboard.type('now');
      await expectBox(page, 'Sweep #Home Garage now', ['#Home Garage', 'now']);

      // With nothing chosen, Tab goes to the notes, and Enter adds.
      await fresh(page, 'Sweep #Home');
      await expect(titles(page)).toHaveText(['Home', 'Home Garage']);
      await expect(chosen).toHaveCount(0);
      await keys(page, 'Tab');
      await expect(createDialog(page).getByRole('textbox', { name: 'Notes' })).toBeFocused();
      await expect(menu(page)).toBeHidden();
      await keys(page, 'Shift+Tab');
      await expect(box(page)).toBeFocused();
      expect(await caret(page)).toBe(11);
      await expect(menu(page)).toBeVisible();

      // Escape closes the menu alone, the list still counts, and the next closes the dialog.
      await keys(page, 'Escape');
      await expect(menu(page)).toBeHidden();
      await expectBox(page, 'Sweep #Home', ['#Home']);
      await settled(page);
      await expect(createDialog(page)).toBeVisible();
      await keys(page, 'Escape');
      await expect(createDialog(page)).toBeHidden();

      // Android's Back sends the menu this (boot/back-button.ts).
      await fresh(page, 'Sweep #Ho');
      await page
        .locator('[data-back-layer="name-menu"]')
        .evaluate((element) => element.dispatchEvent(new CustomEvent('close-name-menu')));
      await expect(menu(page)).toBeHidden();
      await expect(createDialog(page)).toBeVisible();
    });

    test('a name that two lists have waits for a choice, however the task is added', async ({
      page,
      signUpByRequest,
    }) => {
      await signUpByRequest(page, `title-shared-${device}`);
      for (let i = 0; i < 2; i++) {
        await createList(page, 'Home');
        await openInbox(page);
      }
      await fresh(page, 'Sweep #Home floor');
      await expect(menu(page)).toBeHidden();
      await createDialog(page).getByRole('button', { name: add, exact: true }).click();
      await expect(options(page)).toHaveCount(2);
      await expect(box(page)).toBeFocused();
      expect(await caret(page)).toBe(11);
      await expectBox(page, 'Sweep #Home floor', []);

      // Escape leaves it as text, and then the task is added.
      await keys(page, 'Escape');
      await expect(menu(page)).toBeHidden();
      await keys(page, 'Enter');
      await expectTitle(box(page), '');

      await page.keyboard.type('Mop #Home floor');
      await keys(page, 'Enter');
      await expect(options(page)).toHaveCount(2);
      await keys(page, 'Enter');
      await expect(options(page)).toHaveCount(2);
      await keys(page, 'ArrowDown', 'Enter');
      await expectBox(page, 'Mop #Home floor', ['#Home']);
      await expect(chip(page, /^List: Home$/)).toBeVisible();
    });

    test('a press outside the title works while the menu is open, and moves nothing', async ({
      page,
      signUpByRequest,
    }) => {
      await signUpByRequest(page, `title-press-menu-${device}`);
      await createList(page, 'Garage');
      await openInbox(page);
      const dialog = createDialog(page);
      const save = dialog.getByRole('button', { name: add, exact: true });

      await fresh(page, 'Sweep floor #Garage');
      await expect(menu(page)).toBeVisible();
      await press(page, save);
      await expectTitle(box(page), '');
      await expect(box(page)).toBeFocused();
      await expect(menu(page)).toBeHidden();

      // Matching tasks take the menu's place, which makes the dialog higher or lower.
      await fresh(page, 'Sweep floor #Garage');
      await press(page, chip(page, /^Date/));
      await expect(page.getByRole('dialog', { name: 'Schedule', exact: true })).toBeVisible();
      await keys(page, 'Escape');
      await expect(chip(page, /^Date/)).toBeFocused();
      await expect(menu(page)).toBeHidden();

      const notes = dialog.getByRole('textbox', { name: 'Notes' });
      await fresh(page, 'Mop #Garage');
      await press(page, notes);
      await expect(notes).toBeFocused();
      await expect(menu(page)).toBeHidden();

      await fresh(page, 'Mop #Garage');
      if (device === 'phone') {
        await press(page, dialog.getByRole('button', { name: 'More', exact: true }));
        await expect(
          page.getByRole('menuitemcheckbox', { name: 'Keep open for the next task' }),
        ).toBeVisible();
        await keys(page, 'Escape');
        await expect(
          page.getByRole('menuitemcheckbox', { name: 'Keep open for the next task' }),
        ).toBeHidden();
      } else {
        const keepOpen = dialog.getByRole('checkbox', { name: 'Keep open for the next task' });
        await expect(keepOpen).toBeChecked();
        await press(page, keepOpen);
        await expect(keepOpen).not.toBeChecked();
        await expect(menu(page)).toBeHidden();
        await box(page).focus();
        await expect(menu(page)).toBeVisible();
        await press(page, dialog.getByRole('button', { name: 'Cancel' }));
        await expect(dialog).toBeHidden();
      }

      // A cell too, which closes the menu of the name beside it.
      await fresh(page, 'Mop tomorrow #Garage');
      await expect(menu(page)).toBeVisible();
      await press(page, cells(page).first());
      await expectBox(page, 'Mop tomorrow #Garage', ['#Garage']);
      await expect(menu(page)).toBeHidden();
    });

    test('a press on Add with the menu open, let go elsewhere, or on a name that two lists have', async ({
      page,
      signUpByRequest,
    }) => {
      await signUpByRequest(page, `title-press-shared-${device}`);
      for (const title of ['Garage', 'Home', 'Home']) {
        await createList(page, title);
        await openInbox(page);
      }
      const save = createDialog(page).getByRole('button', { name: add, exact: true });

      // Let go elsewhere, nothing is pressed, and the menu goes all the same.
      await fresh(page, 'Mop #Garage');
      const at = await save.boundingBox();
      if (at === null) throw new Error('the button is not shown');
      await page.mouse.move(at.x + 5, at.y + 5);
      await page.mouse.down();
      await expect(menu(page)).toBeVisible();
      await page.mouse.move(at.x - 60, at.y + 5);
      await page.mouse.up();
      await expect(menu(page)).toBeHidden();
      await expectTitle(box(page), 'Mop #Garage');

      // A name that two lists have waits for a choice: nothing is added.
      await fresh(page, 'Mop #Home');
      await press(page, save);
      await expect(options(page)).toHaveCount(2);
      await settled(page);
      await expect(menu(page)).toBeVisible();
      await expect(box(page)).toBeFocused();
      await expectTitle(box(page), 'Mop #Home');
      await options(page).first().click();
      await expectBox(page, 'Mop #Home ', ['#Home']);
    });

    test('a new list and tag come with the task, and one Undo takes back all three', async ({
      page,
      signUpByRequest,
    }) => {
      await signUpByRequest(page, `title-new-${device}`);
      await fresh(page, 'Sweep #Garage');
      await keys(page, 'ArrowDown', 'Enter');
      await page.keyboard.type('@tools');
      await keys(page, 'ArrowDown', 'Tab');
      await expectBox(page, 'Sweep #Garage @tools ', ['#Garage', '@tools']);
      await expect(chip(page, /^List: Garage$/)).toBeVisible();
      await expect(page.locator('[data-chosen-tag] .ellipsis')).toHaveText('tools');
      await keys(page, 'Enter');
      await expectTitle(box(page), '');
      await keys(page, 'Escape');
      await expect(createDialog(page)).toBeHidden();

      if (device === 'phone') {
        await page.getByRole('tab', { name: 'Browse' }).click();
      }
      const garage = page.getByRole('link', { name: /^Garage/ });
      const tools = page.getByRole('link', { name: /^tools/ });
      await expect(garage).toBeVisible();
      await expect(tools).toBeVisible();
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      await expect(garage).toHaveCount(0);
      await expect(tools).toHaveCount(0);
    });

    test('a chip’s ✕ leaves the words in the title and gives focus to it', async ({
      page,
      signUpByRequest,
    }) => {
      await signUpByRequest(page, `title-chip-${device}`);
      await createTag(page, 'phone');
      await openInbox(page);
      await fresh(page, 'Call');
      await chip(page, /^Date: /).click();
      const picker = page.getByRole('dialog', { name: 'Schedule', exact: true });
      await picker.getByRole('button', { name: '28 December 2026', exact: true }).click();
      await keys(page, 'Escape');
      // The picker gives focus back to its chip once it has gone.
      await expect(chip(page, /^Date: Monday$/)).toBeFocused();
      await box(page).focus();
      await page.keyboard.type(' tomorrow @phone');
      await expect(chip(page, /^Date: Tomorrow$/)).toBeVisible();

      const keep = chip(page, /^Keep “tomorrow” in the title$/);
      const size = await keep.boundingBox();
      expect(Math.min(size?.width ?? 0, size?.height ?? 0)).toBeGreaterThanOrEqual(24);
      await keep.press('Enter');
      await expect(box(page)).toBeFocused();
      await expectBox(page, 'Call tomorrow @phone', ['@phone']);
      // What was picked shows again.
      await expect(chip(page, /^Date: Monday$/)).toBeVisible();

      await chip(page, /^Keep “@phone” in the title$/).press('Space');
      await expect(box(page)).toBeFocused();
      await expectBox(page, 'Call tomorrow @phone', []);
      await expect(page.locator('[data-chosen-tag]')).toHaveCount(0);

      // The picker opens on what shows, typed or picked.
      await fresh(page, 'Call saturday');
      await chip(page, /^Date: Saturday$/).click();
      await expect(
        picker.getByRole('button', { name: '26 December 2026', exact: true }),
      ).toHaveAttribute('aria-pressed', 'true');
    });

    test('details alone are no title', async ({ page, signUpByRequest }) => {
      await signUpByRequest(page, `title-required-${device}`);
      await fresh(page, 'tomorrow');
      await keys(page, 'Enter');
      await expect(createDialog(page).getByText('This is required.')).toBeVisible();
      await expect(box(page)).toHaveAttribute('aria-invalid', 'true');
      await expect(box(page)).toHaveAccessibleDescription(/This is required/);
      await expectBox(page, 'tomorrow', ['tomorrow']);
      // As text it is one.
      await cells(page).click();
      await expect(createDialog(page).getByText('This is required.')).toBeHidden();
      await keys(page, 'Enter');
      await expectTitle(box(page), '');
    });
  });
}

test('what comes from the palette counts, and what a converted subtask was called does not', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'title-carried');
  await page.keyboard.press('/');
  await searchField(page).fill('Call plumber tomorrow');
  await searchResults(page)
    .getByRole('option', { name: /^Add task “Call plumber tomorrow”/ })
    .click();
  await expectBox(page, 'Call plumber tomorrow', ['tomorrow']);
  await keys(page, 'Escape');
  await expect(createDialog(page)).toBeHidden();

  await openNewTask(page, 'Pack for trip');
  await taskDialog(page).getByRole('button', { name: 'Add subtask' }).click();
  await page.keyboard.type('Read Tomorrow Never Dies');
  await keys(page, 'Enter', 'Escape');
  await taskDialog(page).getByRole('button', { name: 'More for Read Tomorrow Never Dies' }).click();
  await page.getByRole('menuitem', { name: 'Convert to task', exact: true }).click();
  await expectBox(page, 'Read Tomorrow Never Dies', []);
  await expect(box(page)).toBeFocused();
  await page.keyboard.type(' monday');
  await expectBox(page, 'Read Tomorrow Never Dies monday', ['monday']);
});

/**
 * Enlarges the text as Android's font size does: the computed size grows, but an `em` doesn't.
 * Chromium only does so in a mobile context.
 */
async function enlargeText(page: Page, percent: number): Promise<void> {
  await page.addStyleTag({ content: `* { text-size-adjust: ${percent}% !important; }` });
}

test.describe('With the larger text of a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('the create dialog shows three whole lines of a long title', async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'title-larger-text');
    const words = 'Paint the old wooden fence behind the house and the shed ';
    await fresh(page, words.repeat(3));
    const seen = () =>
      box(page).evaluate((element) => {
        const { fontSize, lineHeight } = getComputedStyle(element);
        return {
          fontSize: Number.parseFloat(fontSize),
          lines: element.clientHeight / Number.parseFloat(lineHeight),
        };
      });
    const normal = await seen();
    expect(normal.lines).toBeCloseTo(3, 1);
    for (const percent of [130, 200]) {
      await enlargeText(page, percent);
      const { fontSize, lines } = await seen();
      expect(fontSize).toBeCloseTo((normal.fontSize * percent) / 100, 1);
      expect(lines).toBeCloseTo(3, 1);
    }
    await page.addStyleTag({ content: ':root { font-size: 200% !important; }' });
    expect((await seen()).lines).toBeCloseTo(3, 1);
  });

  test('in task detail, the menu is whole above the keyboard', async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'detail-larger-text');
    for (const title of ['Garage', 'Garden', 'House', 'Shed']) {
      await createList(page, title);
      await openInbox(page);
    }
    // Four lines.
    await openNewTask(page, 'Paint the old wooden fence behind the house and shed');
    await enlargeText(page, 200);
    // What Android's keyboard leaves of the window.
    await page.setViewportSize({ width: 390, height: 527 });
    await typeOn(page, ' #');
    await expect(openMenu(page).getByRole('option')).toHaveCount(5);
    await settled(page, taskDialog(page));
    const shows = async (): Promise<void> => {
      const at = await openMenu(page).boundingBox();
      // Below the caret's line, which still shows.
      expect(at?.y).toBeGreaterThan(80);
      expect((at?.y ?? Infinity) + (at?.height ?? 0)).toBeLessThanOrEqual(527);
    };
    await expect(shows).toPass();
  });
});

test('at 320 px with larger text nothing scrolls sideways', async ({ page, signUpByRequest }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await signUpByRequest(page, 'title-narrow');
  await createList(page, 'Home');
  await openInbox(page);
  await page.addStyleTag({ content: ':root { font-size: 150% !important; }' });
  await fresh(
    page,
    'Call the plumber tomorrow at 3pm for 2 hours #Home @averyveryverylongnewtagname',
  );
  await expect(options(page)).toHaveCount(1);
  const wide = await createDialog(page).evaluate((dialog) =>
    [document.documentElement, ...dialog.querySelectorAll('*')]
      .filter(
        (element) =>
          element.scrollWidth > element.clientWidth + 1 &&
          !['hidden', 'visible'].includes(getComputedStyle(element).overflowX) &&
          !element.matches('.scroll-x'),
      )
      .map((element) => element.className),
  );
  expect(wide).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  // The menu and the box are whole on the screen.
  for (const part of [menu(page), box(page)]) {
    const at = await part.boundingBox();
    expect(at?.x).toBeGreaterThanOrEqual(0);
    expect((at?.x ?? 0) + (at?.width ?? 0)).toBeLessThanOrEqual(320);
    expect(at?.y).toBeGreaterThanOrEqual(0);
  }
});

for (const colorScheme of ['dark', 'light'] as const) {
  test(`cells, the menu and the chips read well in the ${colorScheme} theme`, async ({
    page,
    signUpByRequest,
  }) => {
    await page.emulateMedia({ colorScheme });
    await signUpByRequest(page, `title-contrast-${colorScheme}`);
    await createList(page, 'Home');
    await openInbox(page);
    await fresh(page, 'Call tomorrow #H');
    for (const text of [
      cells(page),
      box(page),
      options(page).first().getByText('Home'),
      options(page).last().getByText('Create list'),
    ]) {
      expect(await lowestContrast(text)).toBeGreaterThanOrEqual(4.5);
    }
    await keys(page, 'ArrowDown');
    await expectChosen(options(page).last(), true);
    expect(
      await lowestContrast(options(page).last().getByText('Create list')),
    ).toBeGreaterThanOrEqual(4.5);
    await keys(page, 'ArrowUp', 'Enter');
    for (const text of [
      chip(page, /^Date: /).locator('.ellipsis'),
      chip(page, /^List: /).locator('.ellipsis'),
      chip(page, /^Keep “tomorrow”/),
    ]) {
      expect(await lowestContrast(text)).toBeGreaterThanOrEqual(4.5);
    }
  });
}

for (const colorScheme of ['dark', 'light'] as const) {
  test(`a shared list's names read well in the ${colorScheme} theme`, async ({
    browser,
    page,
    signUpByRequest,
  }) => {
    const name = `shared-contrast-${colorScheme}`;
    // The theme is set before the app first loads, on both people's pages.
    const themed = async (of: Page, username: string): Promise<void> => {
      await of.emulateMedia({ colorScheme });
      await signUpByRequest(of, username);
    };
    const { bob } = await shareTask(browser, page, themed, name);
    await openInbox(bob);
    await openCreateDialog(bob);
    await bob.keyboard.type('Paint fence');
    const beside = createDialog(bob).getByRole('listitem').getByText('House', { exact: true });
    expect.soft(await lowestContrast(beside), 'list beside a task').toBeGreaterThanOrEqual(4.5);
    await bob.keyboard.type(' #Ho');
    const row = options(bob).filter({ hasText: 'House' });
    const owner = row.getByText(`${name}-alice Tester`);
    await expectChosen(row, true);
    expect.soft(await lowestContrast(owner), 'owner, chosen row').toBeGreaterThanOrEqual(4.5);
    await keys(bob, 'ArrowDown');
    await expectChosen(row, false);
    expect.soft(await lowestContrast(owner), 'owner').toBeGreaterThanOrEqual(4.5);
    await bob.context().close();
  });
}

test.describe('Details typed in a title, on a wide touch screen', () => {
  test.use({ viewport: { width: 1280, height: 720 }, hasTouch: true });

  test('a tap outside the title works while the menu is open', async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'title-tap-wide');
    await createList(page, 'Garage');
    await openInbox(page);
    await fresh(page, 'Sweep floor #Garage');
    await expect(menu(page)).toBeVisible();
    await createDialog(page).getByRole('button', { name: 'Add', exact: true }).tap();
    await expectTitle(box(page), '');
    await page.keyboard.type('Sweep floor #Garage');
    await expect(menu(page)).toBeVisible();
    await chip(page, /^Date/).tap();
    await expect(page.getByRole('dialog', { name: 'Schedule', exact: true })).toBeVisible();
  });
});

// The same box in task detail, where a title that's there already is edited.

const openTitle = (page: Page): Locator => taskDialog(page).getByRole('textbox', { name: 'Title' });
/** The line under the title that says what saving it will change. */
const saving = (page: Page): Locator => taskDialog(page).getByRole('group', { name: 'On saving:' });
const keep = (page: Page, text: string): Locator =>
  saving(page).getByRole('button', { name: `Keep “${text}” in the title` });
const openMenu = (page: Page): Locator =>
  taskDialog(page).getByRole('listbox', { name: /^(Lists|Tags)$/ });
/** The error notice of a title that wasn't saved as the dialog closed. */
const notSaved = (page: Page): Locator =>
  page.getByRole('alert').filter({ hasText: /The new title of “.+” wasn't saved\./ });
/** The list's button, or on phones its chip. */
const inList = (page: Page, name: string): Locator =>
  taskDialog(page).getByRole('button', { name: `List: ${name}` });
/** The schedule's row, or on phones its chip, which is only there once it's set. */
const scheduled = (page: Page, when: string): Locator =>
  taskDialog(page).getByRole('button', { name: `Schedule: ${when}` });

/** Types at the end of the open task's title, once the dialog has stopped moving. */
async function typeOn(page: Page, text: string): Promise<void> {
  await settled(page, taskDialog(page));
  await openTitle(page).focus();
  await page.keyboard.press('End');
  await page.keyboard.type(text);
}

/** The open task's title reads exactly this, with exactly these words in cells. */
async function expectOpenTitle(page: Page, text: string, inCells: string[]): Promise<void> {
  await expectTitle(openTitle(page), text);
  await expect(openTitle(page).locator('mark')).toHaveText(inCells);
}

/** Nothing was saved: a save would have shown its notice by the time the page has drawn. */
async function expectNotSavedYet(page: Page): Promise<void> {
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 100))),
  );
  await expect(undoNotice(page)).toHaveCount(0);
}

/**
 * From now on, what a tap clicks is what is under it 30 ms after it was let go: on Android its mouse
 * events came 16 ms after `touchend`, and the page can have moved by then. Chromium here mostly sends
 * them too soon for that.
 */
async function sendClicksLate(page: Page): Promise<void> {
  await page.evaluate(() => {
    const send = (event: TouchEvent): void => {
      const [touch] = event.changedTouches;
      if (touch === undefined) return;
      // The browser then sends none of its own.
      event.preventDefault();
      const { clientX, clientY } = touch;
      setTimeout(() => {
        const target = document.elementFromPoint(clientX, clientY);
        for (const type of ['mousedown', 'mouseup', 'click']) {
          target?.dispatchEvent(
            new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY }),
          );
        }
      }, 30);
    };
    window.addEventListener('touchend', send, { capture: true, passive: false });
  });
}

/** Opens a new task once its own Undo notice has gone, so the next notice is the title's. */
async function openQuietTask(page: Page, title: string): Promise<string> {
  const id = await openNewTask(page, title);
  // Any change without Undo applies what is held.
  await expect(undoNotice(page)).toHaveCount(0, { timeout: 10_000 });
  return id;
}

test.describe('In task detail', () => {
  test.beforeEach(async ({ page }) => {
    // Running, as Vue only gives an event that comes up from the title to what is around it when that
    // was there before it, by the clock.
    await page.clock.install({ time: THURSDAY });
  });

  for (const [device, width, height] of [
    ['desktop', 1280, 720],
    ['phone', 390, 844],
  ] as const) {
    test.describe(`Editing a title in task detail, on ${device}`, () => {
      test.use({ viewport: { width, height }, hasTouch: device === 'phone' });

      test('a line says what saving will change, and its ✕ keeps the words without saving', async ({
        page,
        signUpByRequest,
      }) => {
        await signUpByRequest(page, `detail-line-${device}`);
        await createList(page, 'Garage');
        await openInbox(page);
        await openQuietTask(page, 'Sweep floor');
        await expect(saving(page)).toHaveCount(0);

        await typeOn(page, ' tomorrow #Garage');
        await expectOpenTitle(page, 'Sweep floor tomorrow #Garage', ['tomorrow', '#Garage']);
        await expect(saving(page)).toContainText('On saving:');
        await expect(saving(page)).toContainText('Tomorrow');
        await expect(saving(page)).toContainText('Move to Garage');
        for (const text of ['tomorrow', '#Garage']) {
          const at = await keep(page, text).boundingBox();
          expect(at?.width).toBeGreaterThanOrEqual(24);
          expect(at?.height).toBeGreaterThanOrEqual(24);
        }

        // Pressed: the focus is in the box, and nothing is saved.
        if (device === 'phone') await keep(page, 'tomorrow').tap();
        else await keep(page, 'tomorrow').click();
        await expectOpenTitle(page, 'Sweep floor tomorrow #Garage', ['#Garage']);
        await expect(openTitle(page)).toBeFocused();
        await expectNotSavedYet(page);

        // Reached with Tab, and the line goes with its last ✕.
        await page.keyboard.press('Tab');
        await expect(keep(page, '#Garage')).toBeFocused();
        await expectNotSavedYet(page);
        await page.keyboard.press('Enter');
        await expect(saving(page)).toHaveCount(0);
        await expect(openTitle(page)).toBeFocused();
        await expectNotSavedYet(page);
        await expectOpenTitle(page, 'Sweep floor tomorrow #Garage', []);

        // Leaving saves it, as the text it is.
        await page.keyboard.press('Tab');
        await expect(undoNotice(page)).toContainText('Renamed to “Sweep floor tomorrow #Garage”');
        await expect(inList(page, 'Inbox')).toBeVisible();
      });

      test('picking from the menu saves nothing yet, and Enter saves all with one Undo', async ({
        page,
        signUpByRequest,
      }) => {
        await signUpByRequest(page, `detail-menu-${device}`);
        await createList(page, 'Garage');
        await createTag(page, 'phone');
        await openInbox(page);
        await openQuietTask(page, 'Sweep floor');

        await typeOn(page, ' tomorrow @ph');
        await expect(openMenu(page)).toBeVisible();
        if (device === 'phone') await openMenu(page).getByRole('option').first().tap();
        else await openMenu(page).getByRole('option').first().click();
        await expectOpenTitle(page, 'Sweep floor tomorrow @phone ', ['tomorrow', '@phone']);
        await expect(openTitle(page)).toBeFocused();
        await expectNotSavedYet(page);
        await page.keyboard.type('#Gar');
        await expect(openMenu(page)).toBeVisible();
        await page.keyboard.press('Enter');
        await expectOpenTitle(page, 'Sweep floor tomorrow @phone #Garage ', [
          'tomorrow',
          '@phone',
          '#Garage',
        ]);
        await expectNotSavedYet(page);

        await page.keyboard.press('Enter');
        await expectOpenTitle(page, 'Sweep floor', []);
        await expect(openTitle(page)).toBeFocused();
        await expect(undoNotice(page)).toContainText('Changed “Sweep floor”');
        await expect(inList(page, 'Garage')).toBeVisible();
        await expect(scheduled(page, 'Tomorrow')).toBeVisible();
        await expect(taskDialog(page).getByRole('button', { name: 'Tags: phone' })).toBeVisible();

        await undoNotice(page).getByRole('button', { name: 'Undo' }).click();
        await expect(inList(page, 'Inbox')).toBeVisible();
        await expect(scheduled(page, 'Tomorrow')).toHaveCount(0);
        await expect(taskDialog(page).getByRole('button', { name: 'Tags: phone' })).toHaveCount(0);
        await expectOpenTitle(page, 'Sweep floor', []);
      });

      test('hiding the tab saves the title and its details', async ({ page, signUpByRequest }) => {
        await signUpByRequest(page, `detail-hidden-${device}`);
        await openInbox(page);
        await openNewTask(page, 'Sweep floor');
        await typeOn(page, ' well tomorrow');
        await expectOpenTitle(page, 'Sweep floor well tomorrow', ['tomorrow']);
        await hidePage(page);
        await expect(scheduled(page, 'Tomorrow')).toBeVisible();
        await expectOpenTitle(page, 'Sweep floor well', []);
        await page.reload();
        await expectOpenTitle(page, 'Sweep floor well', []);
        await expect(scheduled(page, 'Tomorrow')).toBeVisible();
      });

      test('a page closed right after typing keeps all of it', async ({
        page,
        signUpByRequest,
      }) => {
        await signUpByRequest(page, `detail-reload-${device}`);
        await openInbox(page);
        await openNewTask(page, 'Sweep floor');
        await typeOn(page, ' well tomorrow');
        await page.reload();
        await expectOpenTitle(page, 'Sweep floor well', []);
        await expect(scheduled(page, 'Tomorrow')).toBeVisible();
      });

      test('Escape closes the menu, then drops the typing, then closes the dialog', async ({
        page,
        signUpByRequest,
      }) => {
        await signUpByRequest(page, `detail-escape-${device}`);
        await createList(page, 'Garage');
        await openInbox(page);
        await openQuietTask(page, 'Sweep floor');
        await typeOn(page, ' tomorrow #Gar');
        await expect(openMenu(page)).toBeVisible();

        await page.keyboard.press('Escape');
        await expect(openMenu(page)).toHaveCount(0);
        await expectOpenTitle(page, 'Sweep floor tomorrow #Gar', ['tomorrow']);

        await page.keyboard.press('Escape');
        await expectOpenTitle(page, 'Sweep floor', []);
        await expect(saving(page)).toHaveCount(0);
        await expect(openTitle(page)).toBeFocused();
        await expect(taskDialog(page)).toBeVisible();

        await page.keyboard.press('Escape');
        await expect(taskDialog(page)).toBeHidden();
        await expectNotSavedYet(page);
        await openTask(page, 'Sweep floor');

        // From a ✕ in the line too, which goes with the typing.
        await typeOn(page, ' tomorrow');
        await page.keyboard.press('Tab');
        await expect(keep(page, 'tomorrow')).toBeFocused();
        await page.keyboard.press('Escape');
        await expectOpenTitle(page, 'Sweep floor', []);
        await expect(openTitle(page)).toBeFocused();
      });

      test('a refused repeat keeps the typing with its reason, and closing says so', async ({
        page,
        signUpByRequest,
      }) => {
        await signUpByRequest(page, `detail-refused-${device}`);
        await openInbox(page);
        await openNewTask(page, 'Buy a broom');
        await closeTask(page);
        await openNewTask(page, 'Sweep floor');
        await addLink(page, 'Buy a broom');
        await expect(undoNotice(page)).toHaveCount(0, { timeout: 10_000 });

        await typeOn(page, ' well every monday');
        await page.keyboard.press('Enter');
        const reason = "This task is linked to other tasks, so it can't repeat.";
        await expect(taskDialog(page).getByRole('alert')).toContainText(reason);
        await expectOpenTitle(page, 'Sweep floor well every monday', ['every monday']);
        await expectNotSavedYet(page);

        await closeTask(page);
        await expect(notSaved(page)).toContainText('“Sweep floor”');
        await expect(notSaved(page)).toContainText(reason);
        await openTask(page, 'Sweep floor');
        await expect(
          taskDialog(page).getByRole('button', { name: /^Schedule: .*Mon/ }),
        ).toHaveCount(0);
      });

      test('a name that several lists have waits for a choice, on leaving and on closing', async ({
        page,
        signUpByRequest,
      }) => {
        await signUpByRequest(page, `detail-shared-${device}`);
        await createList(page, 'Home');
        await createList(page, 'Home');
        await openInbox(page);
        await openQuietTask(page, 'Sweep floor');
        await typeOn(page, ' #Home');
        await expect(openMenu(page).getByRole('option')).toHaveCount(2);

        // Enter asks which, also when the menu had been left.
        await page.keyboard.press('Enter');
        await expect(openMenu(page)).toBeVisible();
        await taskDialog(page).getByRole('textbox', { name: 'Notes' }).focus();
        await expect(openMenu(page)).toHaveCount(0);
        await expect(taskDialog(page).getByRole('alert')).toContainText('pick one from the menu');
        await expectNotSavedYet(page);
        await openTitle(page).focus();
        await page.keyboard.press('Home');
        await expect(openMenu(page)).toHaveCount(0);
        await page.keyboard.press('Enter');
        await expect(openMenu(page)).toBeVisible();

        await closeTask(page);
        await expect(notSaved(page)).toContainText('pick one from the menu');
        await openTask(page, 'Sweep floor');
        await expect(inList(page, 'Inbox')).toBeVisible();
      });

      test('Ctrl+Z never brings back a cell for old words', async ({
        page,
        signUpByRequest,
        contentChanges,
      }) => {
        await signUpByRequest(page, `detail-undo-${device}`);
        await openInbox(page);
        const id = await openQuietTask(page, 'Sweep floor');
        await untilOnServer(contentChanges, id);
        await typeOn(page, ' tomorrow');
        await page.keyboard.press('Enter');
        await expectOpenTitle(page, 'Sweep floor', []);
        await keys(page, 'Control+z', 'Control+z');
        await expectOpenTitle(page, 'Sweep floor', []);
        await expect(saving(page)).toHaveCount(0);

        // An old word that is typed in and undone, or pasted over and undone, is still an old one.
        await setTaskFields(page, id, { title: 'Read Tomorrow' });
        await expectOpenTitle(page, 'Read Tomorrow', []);
        await keys(page, 'End', 'ArrowLeft', 'x');
        await expectTitle(openTitle(page), 'Read Tomorroxw');
        await keys(page, 'Control+z');
        await expectOpenTitle(page, 'Read Tomorrow', []);
        await page.evaluate(() => navigator.clipboard.writeText('Read Friday'));
        await keys(page, 'Control+a', 'Control+v');
        await expectOpenTitle(page, 'Read Friday', ['Friday']);
        await keys(page, 'Control+z');
        await expectOpenTitle(page, 'Read Tomorrow', []);

        // Nor does it bring back a cell that was saved.
        await page.evaluate(() => navigator.clipboard.writeText('Read Tomorrow'));
        await keys(page, 'Control+a', 'Delete', 'Control+v');
        await expectOpenTitle(page, 'Read Tomorrow', ['Tomorrow']);
        await keys(page, 'Enter');
        await expectOpenTitle(page, 'Read', []);
        await expect(scheduled(page, 'Tomorrow')).toBeVisible();
        await keys(page, 'Control+z');
        await expectOpenTitle(page, 'Read', []);
      });

      test('an old date in a title stays text whatever is typed, pasted or undone', async ({
        page,
        signUpByRequest,
        contentChanges,
      }) => {
        await signUpByRequest(page, `detail-old-${device}`);
        await openInbox(page);
        const id = await openQuietTask(page, 'Read');
        await untilOnServer(contentChanges, id);
        await setTaskFields(page, id, { title: 'Raed Tomorrow and Tomorrow' });
        await expectOpenTitle(page, 'Raed Tomorrow and Tomorrow', []);

        await openTitle(page).focus();
        await keys(page, 'Home', 'ArrowRight', 'Delete', 'Delete');
        await page.keyboard.type('ea');
        await expectOpenTitle(page, 'Read Tomorrow and Tomorrow', []);
        await keys(page, 'Control+z', 'Control+z', 'Control+z', 'Control+Shift+z');
        await expect(openTitle(page).locator('mark')).toHaveCount(0);

        // Pasted over all of it: only what differs is new.
        await page.evaluate(() => navigator.clipboard.writeText('Red Tomorrow and Tomorrow'));
        await keys(page, 'Control+a', 'Control+v');
        await expectOpenTitle(page, 'Red Tomorrow and Tomorrow', []);
        await keys(page, 'Control+z');
        await expect(openTitle(page).locator('mark')).toHaveCount(0);
        await keys(page, 'Escape');
        await expectOpenTitle(page, 'Raed Tomorrow and Tomorrow', []);
      });

      test('a press on the label puts the focus in the title', async ({
        page,
        signUpByRequest,
      }) => {
        await signUpByRequest(page, `detail-label-${device}`);
        await openInbox(page);
        await openNewTask(page, 'Sweep floor');
        await settled(page, taskDialog(page));
        const label = taskDialog(page).locator('.q-field__label', { hasText: 'Title' });
        const at = await label.boundingBox();
        if (at === null) throw new Error('no label');
        await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
        await expect(openTitle(page)).toBeFocused();
        await page.keyboard.type('!');
        await expectOpenTitle(page, 'Sweep floor!', []);
      });

      test('a title typed just before opening a linked task is saved to its own', async ({
        page,
        signUpByRequest,
      }) => {
        await signUpByRequest(page, `detail-linked-${device}`);
        await openInbox(page);
        await openNewTask(page, 'Buy a broom');
        await closeTask(page);
        await openNewTask(page, 'Sweep floor');
        await addLink(page, 'Buy a broom');
        await typeOn(page, ' tomorrow');
        await taskDialog(page).getByRole('link', { name: 'Buy a broom' }).click();
        await expectOpenTitle(page, 'Buy a broom', []);
        await expect(undoNotice(page)).toContainText('Changed “Sweep floor”');
        await expect(scheduled(page, 'Tomorrow')).toHaveCount(0);
        await page.goBack();
        await expectOpenTitle(page, 'Sweep floor', []);
        await expect(scheduled(page, 'Tomorrow')).toBeVisible();
      });
    });
  }

  test('a press below the title is on what it began on, and leaving saves after it', async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'detail-press-below');
    await createTag(page, 'garden');
    await openInbox(page);
    await openQuietTask(page, 'Sweep floor');
    for (const [typed, direction] of [
      [' friday @garden', 'prerequisite'],
      [' tomorrow ', 'postrequisite'],
    ] as const) {
      await typeOn(page, typed);
      await expect(saving(page)).toBeVisible();
      const add = taskDialog(page).getByRole('button', { name: `Add ${direction}` });
      await press(page, add, taskDialog(page));
      await expect(linkDialog(page, direction)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(linkDialog(page, direction)).toBeHidden();
      await expectOpenTitle(page, 'Sweep floor', []);
    }
    await expect(scheduled(page, 'Tomorrow')).toBeVisible();
  });

  for (const [how, isTap, press] of [
    [
      'a held mouse press',
      false,
      async (target: Locator) => {
        await target.hover();
        await target.page().mouse.down();
        await target.page().waitForTimeout(120);
        await target.page().mouse.up();
      },
    ],
    ['a click', false, (target: Locator) => target.click()],
    ['a tap', true, (target: Locator) => target.tap()],
  ] as const) {
    test.describe(`What is pressed right after typing in a title, with ${how}`, () => {
      test.use({
        viewport: isTap ? { width: 390, height: 844 } : { width: 1280, height: 720 },
        hasTouch: isTap,
      });
      const slug = how.replaceAll(' ', '-');
      const done = (page: Page) => taskDialog(page).getByRole('checkbox', { name: 'Completed' });
      const undo = (page: Page) => undoNotice(page).getByRole('button', { name: 'Undo' });

      test('completes the occurrence of a repeat just typed, with Undo', async ({
        page,
        signUpByRequest,
      }) => {
        await signUpByRequest(page, `after-repeat-${slug}`);
        await openQuietTask(page, 'Sweep floor');
        await typeOn(page, ' every friday');
        await expect(saving(page)).toBeVisible();
        await press(done(page));
        await expect(undoNotice(page)).toContainText('next is');
        await expect(scheduled(page, 'Fri, Jan 1, 2027 · Every Fri')).toBeVisible();
        await expect(done(page)).not.toBeChecked();
        await undo(page).click();
        await expect(scheduled(page, 'Tomorrow · Every Fri')).toBeVisible();
        await expectOpenTitle(page, 'Sweep floor', []);
      });

      test('has the tag, the list and the date just typed', async ({ page, signUpByRequest }) => {
        await signUpByRequest(page, `after-details-${slug}`);
        await createTag(page, 'garden');
        await createList(page, 'Garage');
        await openInbox(page);
        await openQuietTask(page, 'Sweep floor');

        await typeOn(page, ' @garden ');
        await expect(saving(page)).toBeVisible();
        const tags = taskDialog(page).getByRole('button', { name: /^Tags(: |$)/ });
        await press(tags.last());
        await expect(tagOption(page, 'garden')).toBeChecked();
        await tagOption(page, 'garden').click();
        await page.keyboard.press('Escape');
        // Focus goes back once a picker has faded, which would end typing begun before that.
        await expect(tags.last()).toBeFocused();
        await expect(taskDialog(page).getByRole('button', { name: 'Tags: garden' })).toHaveCount(0);
        await undo(page).click();
        await expect(taskDialog(page).getByRole('button', { name: 'Tags: garden' })).toBeVisible();

        await typeOn(page, ' #Garage ');
        await expect(saving(page)).toBeVisible();
        await press(inList(page, 'Inbox'));
        const lists = page.getByRole(isTap ? 'dialog' : 'list', { name: 'Move to a list' });
        await expect(lists.getByText('Inbox', { exact: true })).toBeVisible();
        await expect(lists.getByText('Garage')).toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect(inList(page, 'Garage')).toBeFocused();

        await typeOn(page, ' tomorrow');
        await page.keyboard.press('Enter');
        await expect(scheduled(page, 'Tomorrow')).toBeVisible();
        await typeOn(page, ' next friday at 5pm');
        await expect(saving(page)).toBeVisible();
        await press(scheduled(page, 'Tomorrow'));
        const picker = page.getByRole('dialog', { name: 'Schedule', exact: true });
        await expect(picker.getByRole('button', { name: /^Time: 5:00\sPM/ })).toBeVisible();
      });

      test('still happens when the title is refused, which says why', async ({
        page,
        signUpByRequest,
      }) => {
        await signUpByRequest(page, `after-refused-${slug}`);
        await openNewTask(page, 'Paint walls');
        await closeTask(page);
        await openQuietTask(page, 'Sweep floor');
        await addLink(page, 'Paint walls', 'postrequisite');
        await typeOn(page, ' every friday');
        await expect(saving(page)).toBeVisible();
        await press(done(page));
        await expect(done(page)).toBeChecked();
        await expect(taskDialog(page).getByRole('alert')).toContainText("so it can't repeat");
        await expectOpenTitle(page, 'Sweep floor every friday', ['every friday']);
        await undo(page).click();
        await expect(done(page)).not.toBeChecked();
      });
    });
  }

  test.describe('Pressed while a slow save runs, before moving to a linked task', () => {
    const inDialog = (page: Page, name: string): Locator =>
      taskDialog(page).getByRole('button', { name, exact: true });
    const checkbox = (page: Page): Locator =>
      taskDialog(page).getByRole('checkbox', { name: 'Completed' });

    /** First is open: it comes before Second, which comes before Third. Returns First's ID. */
    async function openFirst(
      page: Page,
      kind: 'Required' | 'Preferred' = 'Required',
    ): Promise<string> {
      for (const title of ['Third', 'Second']) {
        await openNewTask(page, title);
        if (title === 'Second') await addLink(page, 'Third', 'postrequisite');
        await closeTask(page);
      }
      const first = await openQuietTask(page, 'First');
      await addLink(page, 'Second', 'postrequisite', kind);
      await expect(undoNotice(page)).toHaveCount(0, { timeout: 10_000 });
      return first;
    }

    /** Presses something on First with its title still to be saved, then moves to Second. */
    async function pressThenLeave(page: Page, press: () => Promise<void>): Promise<void> {
      await page.evaluate(() => {
        const send = Reflect.get(Worker.prototype, 'postMessage') as (
          this: Worker,
          message: unknown,
        ) => void;
        Worker.prototype.postMessage = function (message: unknown) {
          setTimeout(() => {
            send.call(this, message);
          }, 400);
        };
      });
      await typeOn(page, ' tomorrow');
      await press();
      await taskDialog(page).getByRole('link', { name: 'Second' }).click();
      await expectOpenTitle(page, 'Second', []);
    }

    async function repeatFirst(
      page: Page,
      first: string,
      contentChanges: (id: string) => Promise<unknown[]>,
    ): Promise<void> {
      await untilOnServer(contentChanges, first);
      // As changes from two devices can leave it: the app doesn't let a linked task repeat.
      const recurrence = { kind: 'fixed', unit: 'day', every: 1, anchor: '2026-12-24' };
      await setTaskFields(page, first, { schedule: '2026-12-24', recurrence });
      await expect(inDialog(page, 'Remove links')).toBeVisible({ timeout: 10_000 });
    }

    test("Remove links removes the first task's", async ({
      page,
      signUpByRequest,
      contentChanges,
    }) => {
      await signUpByRequest(page, 'left-remove-links');
      await repeatFirst(page, await openFirst(page), contentChanges);
      await pressThenLeave(page, () => inDialog(page, 'Remove links').click());
      await expect(undoNotice(page)).toContainText('Removed 1 link', { timeout: 10_000 });
      await expect(taskDialog(page).getByRole('link', { name: 'First' })).toHaveCount(0);
      await expect(taskDialog(page).getByRole('link', { name: 'Third' })).toBeVisible();
    });

    test('Stop repeating stops the first task', async ({
      page,
      signUpByRequest,
      contentChanges,
    }) => {
      await signUpByRequest(page, 'left-stop-repeating');
      await repeatFirst(page, await openFirst(page), contentChanges);
      await pressThenLeave(page, () => inDialog(page, 'Stop repeating').click());
      await expect(undoNotice(page)).toContainText('“First” stopped repeating', {
        timeout: 10_000,
      });
    });

    test('both tasks can be completed', async ({ page, signUpByRequest }) => {
      await signUpByRequest(page, 'left-complete');
      // Completing Second warns of nothing.
      await openFirst(page, 'Preferred');
      await pressThenLeave(page, () => checkbox(page).click());
      await checkbox(page).click();
      await expect(checkbox(page)).toBeChecked({ timeout: 10_000 });
      await taskDialog(page).getByRole('link', { name: 'First' }).click();
      await expectOpenTitle(page, 'First', []);
      await expect(checkbox(page)).toBeChecked();
    });

    test('a list picked moves the first task, and a picker never opens over the second', async ({
      page,
      signUpByRequest,
    }) => {
      await signUpByRequest(page, 'left-pickers');
      await createList(page, 'Garage');
      await openInbox(page);
      await openFirst(page);
      await pressThenLeave(page, async () => {
        await inList(page, 'Inbox').click();
        await page.getByRole('menuitem', { name: 'Garage' }).click();
        await inDialog(page, 'Tags: not set').click();
        await inDialog(page, 'Schedule: not set').click();
      });
      await expect(undoNotice(page)).toContainText('Moved “First” to', { timeout: 10_000 });
      await expect(inList(page, 'Inbox')).toBeVisible();
      await expect(tagPicker(page)).toHaveCount(0);
      await expect(page.getByRole('dialog', { name: 'Schedule', exact: true })).toHaveCount(0);
    });
  });

  test.describe('on a touch screen', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

    for (const [when, isLate] of [
      ['as this browser sends it', false],
      ['late, as Android sends it', true],
    ] as const) {
      test(`a tap below the open menu presses what it was on, its click ${when}`, async ({
        page,
        signUpByRequest,
      }) => {
        await signUpByRequest(page, `detail-tap-menu-${isLate ? 'late' : 'soon'}`);
        await createTag(page, 'garden');
        await openInbox(page);
        if (isLate) await sendClicksLate(page);
        await openQuietTask(page, 'Sweep floor');

        await typeOn(page, ' friday @garden');
        await expect(openMenu(page)).toBeVisible();
        await keep(page, 'friday').tap();
        await expectOpenTitle(page, 'Sweep floor friday @garden', ['@garden']);
        await expect(openTitle(page)).toBeFocused();
        await expectNotSavedYet(page);

        // With the menu open, and closed: leaving the title saves it, and then the line under it goes.
        for (const [direction, typed] of [
          ['prerequisite', ' @garden'],
          ['postrequisite', ' @garden'],
          ['prerequisite', ' tomorrow '],
        ] as const) {
          await page.keyboard.press('End');
          await page.keyboard.type(typed);
          await expect(openMenu(page)).toHaveCount(typed === ' tomorrow ' ? 0 : 1);
          await expect(saving(page)).toBeVisible();
          await taskDialog(page)
            .getByRole('button', { name: `Add ${direction}` })
            .tap();
          await expect(linkDialog(page, direction)).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(linkDialog(page, direction)).toBeHidden();
          await openTitle(page).focus();
        }
      });
    }
  });

  for (const [name, lists, inCells] of [
    ['a list', ['Garage'], ['#Garage']],
    // It waits for a choice, but a title that can't be typed in has no menu to choose from.
    ['a name that two lists have,', ['Garage', 'Garage'], []],
  ] as const) {
    test(`${name} typed before the task is trashed on another device is refused, saying why`, async ({
      browser,
      page,
      signUpByRequest,
      contentChanges,
    }) => {
      test.slow();
      const username = `detail-trashed-${lists.length}`;
      await signUpByRequest(page, username);
      for (const title of lists) {
        await createList(page, title);
        await openInbox(page);
      }
      const id = await openQuietTask(page, 'Sweep floor');
      await untilOnServer(contentChanges, id);
      // Typed, not picked from the menu.
      await typeOn(page, ' #Garage');
      await expectOpenTitle(page, 'Sweep floor #Garage', [...inCells]);

      const other = await browser.newContext({ timezoneId: 'Europe/London' });
      const otherPage = await other.newPage();
      await logIn(otherPage, username);
      await openTask(otherPage, 'Sweep floor');
      await deleteOpenTask(otherPage);
      await waitForApplied(otherPage);
      const inTrash = taskDialog(page).getByRole('status').filter({ hasText: 'In the Trash' });
      await expect(inTrash).toBeVisible({ timeout: 10_000 });

      const reason = 'This task is in the Trash';
      if (lists.length > 1) {
        // Hiding the page saves nothing either, and says why. The next typing would clear that.
        await hidePage(page);
        await expect(taskDialog(page).getByRole('alert')).toContainText(reason);
        await expectOpenTitle(page, 'Sweep floor #Garage', []);
      }
      await page.keyboard.press('Tab');
      await expect(taskDialog(page).getByRole('alert')).toContainText(reason);
      await expectOpenTitle(page, 'Sweep floor #Garage', [...inCells]);
      await expectNotSavedYet(page);
      await closeTask(page);
      await expect(notSaved(page)).toContainText(reason);

      for (const device of [page, otherPage]) {
        await openTrash(device);
        await expect(trashRow(device, 'Sweep floor')).toHaveCount(1);
        await expect(trashRow(device, 'Sweep floor #Garage')).toHaveCount(0);
      }
      await other.close();
    });
  }

  test('a task the user can only read recognizes nothing, and its title can be copied', async ({
    browser,
    page,
    signUpByRequest,
  }) => {
    test.slow();
    const { bob } = await shareTask(browser, page, signUpByRequest, 'detail-viewer', {
      title: 'Paint fence',
      role: 'Viewer',
    });
    await bob.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await setTaskFields(page, openTaskId(page), { title: 'Paint fence tomorrow' });
    await expectOpenTitle(bob, 'Paint fence tomorrow', []);
    await expect(openTitle(bob)).toHaveAttribute('aria-readonly', 'true');
    await openTitle(bob).click();
    await keys(bob, 'End', 'x', 'Backspace', 'Control+v');
    await expectOpenTitle(bob, 'Paint fence tomorrow', []);
    await expect(saving(bob)).toHaveCount(0);

    // All of the title, and nothing else of the page.
    await keys(bob, 'Control+a', 'Control+c');
    expect(await bob.evaluate(() => getSelection()?.toString())).toBe('Paint fence tomorrow');
    expect(await bob.evaluate(() => navigator.clipboard.readText())).toBe('Paint fence tomorrow');
    await bob.context().close();
  });

  test("in a list shared by someone else, a title can't name a new list", async ({
    browser,
    page,
    signUpByRequest,
  }) => {
    test.slow();
    const { bob } = await shareTask(browser, page, signUpByRequest, 'detail-editor');
    await typeOn(bob, ' #Shed');
    await expectOpenTitle(bob, 'Paint fence #Shed', []);
    await expect(openMenu(bob)).toHaveCount(0);
    await typeOn(page, ' #Shed');
    await expect(openMenu(page).getByRole('option')).toHaveText([/Create list “Shed”/]);
    await bob.context().close();
  });

  for (const colorScheme of ['dark', 'light'] as const) {
    test(`the line under a title being edited reads well in the ${colorScheme} theme`, async ({
      page,
      signUpByRequest,
    }) => {
      await page.emulateMedia({ colorScheme });
      await signUpByRequest(page, `detail-contrast-${colorScheme}`);
      await openInbox(page);
      await openNewTask(page, 'Sweep floor');
      await typeOn(page, ' tomorrow');
      for (const text of [
        openTitle(page).locator('mark'),
        saving(page).getByText('On saving:'),
        saving(page).getByText('Tomorrow'),
        keep(page, 'tomorrow'),
      ]) {
        expect(await lowestContrast(text)).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
});
