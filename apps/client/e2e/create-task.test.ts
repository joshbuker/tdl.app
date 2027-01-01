import type { Page } from '@playwright/test';
import {
  addTaskOnServer,
  createDialog,
  createListOnServer,
  expect,
  expectTitle,
  linkCandidates,
  linkDialog,
  openCreateDialog,
  openNewTaskOnServer,
  taskDialog,
  test,
  undoNotice,
} from './fixtures.ts';

/** How many pixels differ between two PNG screenshots of the same size, counted in the page. */
async function differingPixels(page: Page, a: Buffer, b: Buffer): Promise<number> {
  return page.evaluate(
    async ([first, second]) => {
      const pixels = async (base64: string): Promise<Uint8ClampedArray> => {
        const image = new Image();
        image.src = `data:image/png;base64,${base64}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext('2d');
        if (context === null) throw new Error('No 2D canvas');
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height).data;
      };
      const [x, y] = await Promise.all([pixels(first), pixels(second)]);
      let count = 0;
      for (let i = 0; i < x.length; i += 4) {
        if (x[i] !== y[i] || x[i + 1] !== y[i + 1] || x[i + 2] !== y[i + 2]) count += 1;
      }
      return count;
    },
    [a.toString('base64'), b.toString('base64')] as const,
  );
}

test.describe('the create dialog', () => {
  test('Enter on an empty title adds nothing, and says a title is required', async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'create-blank');
    await openCreateDialog(page);
    const dialog = createDialog(page);
    const name = dialog.getByRole('textbox', { name: 'Task name' });

    await name.fill('   ');
    await name.press('Enter');

    await expect(dialog.getByText('This is required.')).toBeVisible();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('main').getByRole('link')).toHaveCount(0);
  });

  test('Tab or Shift+Enter moves to the notes, which are added with the title', async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'create-notes');
    await openCreateDialog(page);
    const dialog = createDialog(page);
    const name = dialog.getByRole('textbox', { name: 'Task name' });
    const notes = dialog.getByRole('textbox', { name: 'Notes' });

    await name.fill('Call plumber');
    await name.press('Shift+Enter');
    await expect(notes).toBeFocused();
    await expectTitle(name, 'Call plumber');
    await name.focus();
    await name.press('Tab');
    await expect(notes).toBeFocused();

    await notes.fill('Ask about the leak\nunder the sink');
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expectTitle(name, '');
    await expect(notes).toHaveValue('');
    await expect(name).toBeFocused();
    await page.keyboard.press('Escape');

    await page.getByRole('link', { name: 'Call plumber', exact: true }).click();
    await expect(page.getByRole('group', { name: 'Notes' })).toContainText('Ask about the leak');
  });

  test('q opens it, unless typing; Escape closes it without adding', async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'create-shortcut');
    await page.locator('body').click();
    await page.keyboard.press('q');
    const dialog = createDialog(page);
    const name = dialog.getByRole('textbox', { name: 'Task name' });
    await expect(name).toBeFocused();
    // Typed into the dialog, "q" is typing.
    await page.keyboard.type('Buy q-tips');
    await expectTitle(name, 'Buy q-tips');

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    // Focus goes back where it was before the dialog opened.
    await expect(page.getByRole('main').getByRole('link')).toHaveCount(0);
    await page.keyboard.press('q');
    await expectTitle(name, '');
  });

  test('the list chip picks another list', async ({ page, signUpByRequest }) => {
    await signUpByRequest(page, 'create-pick-list');
    await createListOnServer(page, 'Groceries');
    await page.goto('/presets/inbox/list');
    await openCreateDialog(page);
    const dialog = createDialog(page);
    await dialog.getByRole('textbox', { name: 'Task name' }).fill('Buy milk');

    await dialog.getByRole('button', { name: 'List: Inbox' }).click();
    await page.getByRole('menuitem', { name: 'Groceries' }).click();
    await expect(dialog.getByRole('button', { name: 'List: Groceries' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await page.keyboard.press('Escape');

    await expect(page.getByRole('link', { name: 'Buy milk', exact: true })).toHaveCount(0);
    await page.getByRole('navigation').getByRole('link', { name: 'Groceries' }).click();
    await expect(page.getByRole('link', { name: 'Buy milk', exact: true })).toBeVisible();
  });

  test('possible duplicates: open ones first, done ones marked, and a count of the rest', async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'create-matches');
    await openCreateDialog(page);
    const dialog = createDialog(page);
    const name = dialog.getByRole('textbox', { name: 'Task name' });
    for (const title of ['Paint fence', 'Paint shed', 'Paint door', 'Paint gate', 'Paint wall']) {
      await name.fill(title);
      await name.press('Enter');
    }
    await page.keyboard.press('Escape');
    await page.getByRole('checkbox', { name: 'Complete Paint fence' }).click();

    await page.setViewportSize({ width: 390, height: 500 });
    await openCreateDialog(page);
    await name.fill('paint');
    const matches = dialog.getByRole('list', { name: 'Existing tasks' });
    // On phones, at most three, then how many more.
    await expect(matches.getByRole('button')).toHaveCount(3);
    await expect(dialog.getByText('+2 more')).toBeVisible();

    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(matches.getByRole('button')).toHaveCount(5);
    await expect(matches.getByRole('button').last()).toHaveAccessibleName('Paint fence, completed');
  });

  test('on phones, a sheet with the list chip, ⋯ and the up-arrow save', async ({
    page,
    signUpByRequest,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signUpByRequest(page, 'create-phone');
    await openCreateDialog(page);
    const dialog = createDialog(page);
    await expect(dialog.getByRole('button', { name: 'List: Inbox' })).toBeVisible();

    // ⋯ holds Keep open, the same setting as in Settings.
    await dialog.getByRole('button', { name: 'More' }).click();
    const keepOpen = page.getByRole('menuitemcheckbox', { name: 'Keep open for the next task' });
    await expect(keepOpen).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');

    await dialog.getByRole('textbox', { name: 'Task name' }).fill('Buy milk');
    await dialog.getByRole('button', { name: 'Save task', exact: true }).click();
    await expectTitle(dialog.getByRole('textbox', { name: 'Task name' }), '');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('link', { name: 'Buy milk', exact: true })).toBeVisible();
  });

  test('closing gives focus back to + Add task, which opened it', async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'create-focus-back');
    await addTaskOnServer(page, 'Buy milk');
    const sidebarAdd = page
      .getByRole('navigation', { name: 'Navigation' })
      .getByRole('button', { name: 'Add task', exact: true });

    await sidebarAdd.click();
    await expect(createDialog(page).getByRole('textbox', { name: 'Task name' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(createDialog(page)).toBeHidden();

    await expect(sidebarAdd).toBeFocused();
  });

  test('opened from an empty list, closing with Escape focuses the first task', async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'create-focus-empty');
    const emptyAdd = page.getByRole('main').getByRole('button', { name: 'Add task', exact: true });
    await expect(emptyAdd).toBeFocused();

    await emptyAdd.click();
    const name = createDialog(page).getByRole('textbox', { name: 'Task name' });
    await name.fill('Buy milk');
    await name.press('Enter');
    await expectTitle(name, '');
    // The first task replaces the empty state, and its + Add task with it.
    await expect(emptyAdd).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(createDialog(page)).toBeHidden();

    await expect(page.getByRole('link', { name: 'Buy milk', exact: true })).toBeFocused();
  });

  test('opened from an empty list, closing after adding focuses the first task', async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'create-focus-close');
    await page.goto('/settings/tasks');
    await page.getByRole('switch', { name: 'Keep the create dialog open' }).click();
    await page.goto('/presets/inbox/list');
    const emptyAdd = page.getByRole('main').getByRole('button', { name: 'Add task', exact: true });
    await expect(emptyAdd).toBeFocused();

    await emptyAdd.click();
    const name = createDialog(page).getByRole('textbox', { name: 'Task name' });
    await name.fill('Buy milk');
    await name.press('Enter');
    await expect(createDialog(page)).toBeHidden();

    await expect(page.getByRole('link', { name: 'Buy milk', exact: true })).toBeFocused();
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`the title visibly shows focus in the ${scheme} theme`, async ({
      page,
      signUpByRequest,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await signUpByRequest(page, `create-focus-${scheme}`);
      await openCreateDialog(page);
      const dialog = createDialog(page);
      const name = dialog.getByRole('textbox', { name: 'Task name' });
      const field = name.locator('xpath=ancestor::label[1]');
      await dialog.getByRole('textbox', { name: 'Notes' }).focus();
      await expect(name).not.toBeFocused();
      const unfocused = await field.screenshot({ animations: 'disabled' });
      await name.focus();
      await expect(name).toBeFocused();
      const focused = await field.screenshot({ animations: 'disabled' });
      // Screenshots hide the caret, so what changes is the field's own focus style: at least a line
      // across the whole field.
      const box = await field.boundingBox();
      expect(await differingPixels(page, unfocused, focused)).toBeGreaterThanOrEqual(
        box?.width ?? Infinity,
      );
    });
  }

  test('from task detail: linking a match, then closing gives focus back to + Add', async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'create-link-focus');
    await addTaskOnServer(page, 'Buy paint');
    await openNewTaskOnServer(page, 'Paint fence');
    const addAfter = taskDialog(page).getByRole('button', { name: 'Add postrequisite' });

    await addAfter.click();
    const dialog = linkDialog(page, 'postrequisite');
    await expect(dialog.getByText('Add postrequisite to “Paint fence”')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Add as new' })).toBeVisible();
    const name = dialog.getByRole('textbox', { name: 'Task name' });
    await name.fill('paint');
    // The task itself is offered too, but can't be chosen.
    await expect(
      linkCandidates(dialog).getByRole('button', {
        name: "Paint fence, can't be linked: Can't link a task to itself",
      }),
    ).toBeDisabled();
    await linkCandidates(dialog).getByRole('button', { name: 'Buy paint', exact: true }).click();
    await expect(undoNotice(page)).toContainText('Linked the tasks');
    // Kept open for the next, where the task just linked is now already linked.
    await expectTitle(name, '');
    await expect(name).toBeFocused();
    await name.fill('Buy');
    await expect(
      linkCandidates(dialog).getByRole('button', {
        name: "Buy paint, can't be linked: Already linked",
      }),
    ).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    await expect(addAfter).toBeFocused();
    await expect(
      taskDialog(page)
        .getByRole('region', { name: 'Postrequisites' })
        .getByRole('link', { name: 'Buy paint' }),
    ).toBeVisible();
  });

  test('the notice says when the page hides the new task, and Undo still works', async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'create-hidden');
    await page.goto('/presets/inbox/list');
    await page.getByRole('banner').getByRole('button', { name: 'More' }).click();
    await page.getByRole('menuitemcheckbox', { name: /scheduled later/i }).click();
    await page.keyboard.press('Escape');
    await openCreateDialog(page);
    const dialog = createDialog(page);
    const name = dialog.getByRole('textbox', { name: 'Task name' });

    await name.fill('Buy milk');
    await name.press('Enter');
    await expect(undoNotice(page)).toContainText('Added “Buy milk”');
    await expect(undoNotice(page)).not.toContainText('A filter hides it here');

    await name.fill('Call plumber');
    await dialog.getByRole('button', { name: /^Date/ }).click();
    const picker = page.getByRole('dialog', { name: 'Schedule', exact: true });
    await picker.getByRole('textbox', { name: 'Type a date' }).fill('in 3 days');
    await page.keyboard.press('Enter');
    await expect(picker).toBeHidden();
    await name.press('Enter');
    await expect(undoNotice(page)).toContainText('Added “Call plumber”. A filter hides it here.');

    await undoNotice(page).getByRole('button', { name: 'Undo' }).click();
    await expect(undoNotice(page)).toHaveCount(0);
  });

  test("a task that will be linked can't repeat, and a recurring task offers no + Add", async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'create-link-repeat');
    await openNewTaskOnServer(page, 'Take out trash');

    // The create dialog opened to link a new task has no Repeat, and refuses a typed one.
    await taskDialog(page).getByRole('button', { name: 'Add prerequisite' }).click();
    const dialog = linkDialog(page, 'prerequisite');
    // The chips show once a title is typed.
    await dialog.getByRole('textbox', { name: 'Task name' }).fill('Buy bags');
    await dialog.getByRole('button', { name: /^Date/ }).click();
    let picker = page.getByRole('dialog', { name: 'Schedule', exact: true });
    await expect(picker).toBeVisible();
    await expect(picker.getByRole('button', { name: /^Repeat/ })).toHaveCount(0);
    await picker.getByRole('textbox', { name: 'Type a date' }).fill('every monday');
    await expect(picker.getByText("A linked task can't repeat.")).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    // Once the task repeats, task detail offers no + Add prerequisite or postrequisite.
    await taskDialog(page)
      .getByRole('button', { name: /^Schedule/ })
      .click();
    picker = page.getByRole('dialog', { name: 'Schedule', exact: true });
    await expect(picker.getByRole('button', { name: /^Repeat/ })).toBeVisible();
    await picker.getByRole('textbox', { name: 'Type a date' }).fill('every monday');
    await expect(picker.getByText(/Every Mon/)).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(picker).toBeHidden();
    await expect(
      taskDialog(page).getByRole('button', { name: /^Schedule: .*Every Mon/ }),
    ).toBeVisible();
    await expect(taskDialog(page).getByRole('button', { name: 'Add prerequisite' })).toHaveCount(0);
    await expect(taskDialog(page).getByRole('button', { name: 'Add postrequisite' })).toHaveCount(
      0,
    );
  });

  test('Required or Preferred: kept for the next task and for an existing match, and Required again when reopened', async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'create-link-kind');
    await addTaskOnServer(page, 'Borrow ladder');
    await openNewTaskOnServer(page, 'Paint fence');
    const add = taskDialog(page).getByRole('button', { name: 'Add prerequisite' });
    await add.click();
    const dialog = linkDialog(page);
    const name = dialog.getByRole('textbox', { name: 'Task name' });
    const kinds = dialog.getByRole('radiogroup', { name: 'Kind of link' });
    const required = kinds.getByRole('radio', { name: 'Required' });
    const preferred = kinds.getByRole('radio', { name: 'Preferred' });
    await expect(required).toBeChecked();

    // One stop for Tab, before the title; the arrow keys choose.
    await expect(name).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(required).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(preferred).toBeFocused();
    await expect(preferred).toBeChecked();
    await page.keyboard.press('Tab');
    await expect(name).toBeFocused();

    await name.fill('Buy paint');
    await name.press('Enter');
    await expectTitle(name, '');
    await expect(preferred).toBeChecked();
    await name.fill('Borrow');
    await linkCandidates(dialog).getByRole('button', { name: 'Borrow ladder' }).click();
    await expectTitle(name, '');
    await expect(preferred).toBeChecked();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    const rows = taskDialog(page)
      .getByRole('region', { name: 'Prerequisites' })
      .getByRole('listitem');
    await expect(rows.filter({ hasText: 'Preferred' })).toHaveCount(2);

    await add.click();
    await expect(required).toBeChecked();
  });

  test("a new task that isn't linked has no kind of link, nor has a converted subtask", async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'create-no-kind');
    await openCreateDialog(page);
    await expect(createDialog(page).getByRole('radio')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(createDialog(page)).toBeHidden();

    await openNewTaskOnServer(page, 'Pack for trip');
    await taskDialog(page).getByRole('button', { name: 'Add subtask' }).click();
    const subtask = taskDialog(page).getByRole('textbox', { name: 'New subtask' });
    await subtask.fill('Buy adapter');
    await subtask.press('Enter');
    await taskDialog(page).getByRole('button', { name: 'More for Buy adapter' }).click();
    await page.getByRole('menuitem', { name: 'Convert to task' }).click();
    await expectTitle(
      createDialog(page).getByRole('textbox', { name: 'Task name' }),
      'Buy adapter',
    );
    await expect(createDialog(page).getByRole('radio')).toHaveCount(0);
  });

  test('on a phone, a tap chooses Preferred, is big enough, and leaves the title focused', async ({
    browser,
    signUpByRequest,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });
    const page = await context.newPage();
    await signUpByRequest(page, 'create-kind-tap');
    await openNewTaskOnServer(page, 'Paint fence');
    await taskDialog(page).getByRole('button', { name: 'Add prerequisite' }).tap();
    const dialog = linkDialog(page);
    const name = dialog.getByRole('textbox', { name: 'Task name' });
    await expect(name).toBeFocused();
    // The title has focus as the sheet's opening ends, which may still be a frame away.
    await dialog.evaluate((sheet) =>
      Promise.all(sheet.getAnimations({ subtree: true }).map((animation) => animation.finished)),
    );
    const preferred = dialog.getByRole('radio', { name: 'Preferred' });
    const box = await preferred.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(24);
    expect(box?.width).toBeGreaterThanOrEqual(24);

    await preferred.tap();

    await expect(preferred).toBeChecked();
    await expect(name).toBeFocused();
    expect((await preferred.boundingBox())?.y).toBe(box?.y);
    await context.close();
  });
});
