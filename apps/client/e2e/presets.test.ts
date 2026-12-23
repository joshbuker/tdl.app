import type { Page } from '@playwright/test';
import { acceptInvitation, addTask, createList, expect, invite, test } from './fixtures.ts';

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

// Preset pages beyond the scenarios (see presets.acceptance.test.ts).
test.describe('preset pages', () => {
  test('a preset remembers its page', async ({ page, signUp }) => {
    await signUp(page, 'presets-remember');
    await page
      .getByRole('navigation', { name: 'Page' })
      .getByRole('link', { name: 'Calendar' })
      .click();
    await expect(page).toHaveURL('/presets/inbox/calendar');

    // The app opens on Inbox (Today is a placeholder), on the page Inbox last used.
    await page.goto('/');
    await expect(page).toHaveURL('/presets/inbox/calendar');
    await expect(page.getByText("Calendar isn't built yet. Plan 5 builds it.")).toBeVisible();
  });

  test("an address that names no preset or page isn't found", async ({ page, signUp }) => {
    await signUp(page, 'presets-unknown');
    for (const path of ['/presets/someday/list', '/presets/inbox/board']) {
      await page.goto(path);
      await expect(page.getByRole('alert')).toHaveText("This doesn't exist, or you can't see it.");
    }
  });

  test("a shared list's header says who shares it", async ({ browser, page, signUp }) => {
    const bobContext = await browser.newContext();
    const bob = await bobContext.newPage();
    await signUp(bob, 'presets-shared-bob');
    await signUp(page, 'presets-shared-alice', { givenName: 'Alice', familyName: 'Smith' });
    await createList(page, 'House');
    await expect(page.getByText('Shared by')).toHaveCount(0);
    await invite(page, 'presets-shared-bob', 'Viewer');
    await acceptInvitation(bob, 'presets-shared-alice');

    await expect(bob.getByRole('heading', { name: 'House', level: 1 })).toBeVisible();
    // The short label: no username in the header.
    await expect(bob.getByText('Shared by Alice Smith', { exact: true })).toBeVisible();
    await bobContext.close();
  });

  test('an empty Inbox says what belongs there, ready for a new task', async ({ page, signUp }) => {
    await signUp(page, 'presets-empty');
    await expect(
      page.getByText('Your Inbox is empty. New tasks land here until you sort them into lists.'),
    ).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'New task' })).toBeFocused();

    // Moving to another empty preset focuses it again.
    await createList(page, 'House');
    await expect(page.getByText('This list has no tasks yet.')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'New task' })).toBeFocused();
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`the New task field visibly shows focus in the ${scheme} theme`, async ({
      page,
      signUp,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await signUp(page, `presets-focus-${scheme}`);
      const newTask = page.getByRole('textbox', { name: 'New task' });
      const field = newTask.locator('xpath=ancestor::label[1]');
      await newTask.blur();
      await expect(newTask).not.toBeFocused();
      const unfocused = await field.screenshot({ animations: 'disabled' });
      await newTask.focus();
      await expect(newTask).toBeFocused();
      const focused = await field.screenshot({ animations: 'disabled' });
      // Screenshots hide the caret, so what changes is the field's own focus style: at least a line
      // across the whole field, not only the colour of its icon.
      const box = await field.boundingBox();
      expect(await differingPixels(page, unfocused, focused)).toBeGreaterThanOrEqual(
        box?.width ?? Infinity,
      );
    });
  }

  test('completed tasks are hidden, saying how many, and Reset shows them', async ({
    page,
    signUp,
  }) => {
    await signUp(page, 'presets-filtered');
    await addTask(page, 'Buy milk');
    await page.getByRole('checkbox', { name: 'Complete Buy milk' }).click();

    await expect(page.getByRole('link', { name: 'Buy milk', exact: true })).toHaveCount(0);
    await expect(
      page.getByRole('status').filter({ hasText: '1 task here is hidden.' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'More' }).click();
    const showCompleted = page.getByRole('menuitemcheckbox', { name: 'Show completed tasks' });
    await expect(showCompleted).toHaveAttribute('aria-checked', 'false');
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Reset' }).click();
    await expect(page.getByRole('checkbox', { name: 'Complete Buy milk' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await page.getByRole('button', { name: 'More' }).click();
    await expect(showCompleted).toHaveAttribute('aria-checked', 'true');
    // Hiding them again hides "Buy milk" again.
    await showCompleted.click();
    await expect(showCompleted).toHaveAttribute('aria-checked', 'false');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('link', { name: 'Buy milk', exact: true })).toHaveCount(0);
  });
});
