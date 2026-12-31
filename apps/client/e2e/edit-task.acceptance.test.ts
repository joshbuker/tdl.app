import {
  addLink,
  addTask,
  closeTask,
  expect,
  expectTitle,
  openNewTask,
  openTask,
  openTaskId,
  setTaskFields,
  taskDialog,
  test,
  untilOnServer,
} from './fixtures.ts';

test.describe('Edit a task', () => {
  test("Progress of a task's prerequisites", async ({ page, signUp }) => {
    test.slow();
    await signUp(page, 'edit-progress');
    // Given "Kitchen remodel done" has 12 prerequisites, directly or through others, and 7 of
    // them are done: Step 01 … Step 10 directly; Step 11 and Step 12 before Step 01, and
    // Step 11 before Step 02 too (reached two ways, counted once).
    const step = (n: number): string => `Step ${String(n).padStart(2, '0')}`;
    for (let n = 1; n <= 12; n += 1) await addTask(page, step(n));
    await openNewTask(page, 'Kitchen remodel done');
    for (let n = 1; n <= 10; n += 1) await addLink(page, step(n));
    const prerequisites = taskDialog(page).getByRole('region', { name: 'Prerequisites' });
    const choose = async (name: string): Promise<void> => {
      await prerequisites.getByRole('link', { name, exact: true }).click();
      await expectTitle(taskDialog(page).getByRole('textbox', { name: 'Title' }), name);
    };
    await choose(step(1));
    await addLink(page, step(11));
    await addLink(page, step(12));
    await taskDialog(page).getByRole('button', { name: 'Back to Kitchen remodel done' }).click();
    await choose(step(2));
    await addLink(page, step(11));
    await closeTask(page);
    for (let n = 4; n <= 10; n += 1) {
      await page.getByRole('checkbox', { name: `Complete ${step(n)}` }).click();
    }

    // When the user opens "Kitchen remodel done"
    await openTask(page, 'Kitchen remodel done');

    // Then it shows 7 of 12 done, and how many of the rest are next up: Step 03, Step 11 and
    // Step 12 (Step 01 and Step 02 wait for them)
    await expect(taskDialog(page).getByText('7 of 12 done · 3 next up')).toBeVisible();
  });

  test('Order of the dates', async ({ page, signUp, contentChanges }) => {
    await page.clock.setFixedTime(new Date('2026-11-16T12:00:00Z'));
    await signUp(page, 'edit-date-order');
    const id = await openNewTask(page, 'Write report');
    await untilOnServer(contentChanges, id);
    const dates = taskDialog(page).getByRole('button', {
      name: /^(Schedule|Prioritize|Deadline):/,
    });
    const inOrder = [/^Schedule/, /^Prioritize/, /^Deadline/];
    const expectOrder = async (): Promise<void> => {
      await expect(dates).toHaveCount(inOrder.length);
      for (const [index, name] of inOrder.entries()) {
        await expect(dates.nth(index)).toHaveAccessibleName(name);
      }
    };

    // While they are unset, on a phone they are in the "+ Add" menu
    await page.setViewportSize({ width: 390, height: 844 });
    await taskDialog(page).getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByRole('menuitem')).toHaveText([/Schedule$/, /Prioritize$/, /Deadline$/]);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menuitem')).toHaveCount(0);

    // Given a task with a schedule, a prioritize date and a deadline, when the user opens it
    await setTaskFields(page, id, {
      schedule: '2026-11-17',
      prioritizeDate: '2026-11-18',
      deadline: '2026-11-19',
    });

    // Then the schedule comes first, then the prioritize date, then the deadline: the chips on
    // phones, and the rows on wide screens
    await expectOrder();
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(taskDialog(page).getByRole('region', { name: 'Dates' })).toBeVisible();
    await expectOrder();
  });

  test('Implied deadline is shown', async ({ page, signUp, contentChanges }) => {
    // Today is Monday 2026-11-16.
    await page.clock.setFixedTime(new Date('2026-11-16T12:00:00Z'));
    await signUp(page, 'edit-implied');
    // Given "A" is a prerequisite of "B", and "B" is due Friday
    const b = await openNewTask(page, 'B');
    await untilOnServer(contentChanges, b);
    await setTaskFields(page, b, { deadline: '2026-11-20' });
    await closeTask(page);
    await openNewTask(page, 'A');
    await addLink(page, 'B', 'postrequisite');

    // When the user opens "A"
    const dates = taskDialog(page).getByRole('region', { name: 'Dates' });

    // Then "A" shows an implied deadline of Friday, from "B", which can't be edited
    await expect(dates.getByText('Friday')).toBeVisible();
    await expect(dates.getByRole('link', { name: 'B', exact: true })).toBeVisible();
    await expect(dates.getByText('Implied')).toBeVisible();
    await expect(dates.getByRole('button', { name: /^Deadline/ })).toHaveAccessibleName(
      'Deadline: not set',
    );
    await expect(dates.getByRole('button', { name: /implied/i })).toHaveCount(0);
  });

  test('Rename a task', async ({ page, signUp }) => {
    await signUp(page, 'edit-rename');
    // Given a task "Buy milk"
    await openNewTask(page, 'Buy milk');

    // When the user changes its title to "Buy oat milk"
    const title = taskDialog(page).getByRole('textbox', { name: 'Title' });
    await title.fill('Buy oat milk');
    await title.press('Enter');
    await taskDialog(page).getByRole('button', { name: 'Close' }).click();
    await expect(taskDialog(page)).toBeHidden();

    // Then the task is shown as "Buy oat milk" everywhere
    const list = page.getByRole('main');
    await expect(list.getByRole('link', { name: 'Buy oat milk', exact: true })).toBeVisible();
    await expect(list.getByRole('link', { name: 'Buy milk', exact: true })).toHaveCount(0);
  });

  test('Edit notes', async ({ page, signUp, contentChanges }) => {
    await signUp(page, 'edit-notes');
    const taskId = await openNewTask(page, 'Paint fence');

    // When the user types notes on a task and pauses
    await taskDialog(page).getByRole('textbox', { name: 'Notes' }).fill('Two coats, **white**');

    // Then the notes are saved: they reach the server without the dialog closing
    await expect
      .poll(
        async () =>
          (await contentChanges(taskId)).map((change) => (change as { field: string }).field),
        { timeout: 15_000 },
      )
      .toContain('notes');
    await expect(taskDialog(page)).toBeVisible();
  });

  test('Navigate to a linked task', async ({ page, signUp }) => {
    await signUp(page, 'edit-navigate');
    await addTask(page, 'A');
    const bId = await openNewTask(page, 'B');
    await addLink(page, 'A');

    // Given "A" is a prerequisite of "B" and "B" is open
    // When the user chooses "A" from the prerequisites
    const prerequisites = taskDialog(page).getByRole('region', { name: 'Prerequisites' });
    await prerequisites.getByRole('link', { name: 'A', exact: true }).click();

    // Then "A" is shown, over the same page, with its address
    await expectTitle(taskDialog(page).getByRole('textbox', { name: 'Title' }), 'A');
    expect(openTaskId(page)).not.toBe(bId);
    await expect(page).toHaveURL(/\/presets\/inbox\/list\?task=[0-9a-f-]+$/);
  });

  test('Go back along the chain', async ({ page, signUp }) => {
    await signUp(page, 'edit-back');
    // Given "A" is a prerequisite of "B", and "B" is a prerequisite of "C"
    await addTask(page, 'A');
    await addTask(page, 'B');
    await openNewTask(page, 'C');
    await addLink(page, 'B');
    const dialog = taskDialog(page);
    const title = dialog.getByRole('textbox', { name: 'Title' });
    const choose = async (name: string): Promise<void> => {
      await dialog
        .getByRole('region', { name: 'Prerequisites' })
        .getByRole('link', { name, exact: true })
        .click();
      await expectTitle(title, name);
    };
    await choose('B');
    await addLink(page, 'A');

    // And "C" is open, and the user chose "B" and then "A"
    await choose('A');

    // When the user chooses Back
    await dialog.getByRole('button', { name: 'Back to B' }).click();

    // Then "B" is shown, and choosing Back again shows "C"
    await expectTitle(title, 'B');
    await dialog.getByRole('button', { name: 'Back to C' }).click();
    await expectTitle(title, 'C');
    // Back shows only once the user has moved to a linked task.
    await expect(dialog.getByRole('button', { name: /^Back/ })).toHaveCount(0);
  });

  test('Closing returns to the page', async ({ page, signUp }) => {
    // 32 tasks, each through the create dialog.
    test.slow();
    await signUp(page, 'edit-close');
    // A list long enough to scroll. Inbox, which has every task.
    for (let i = 1; i <= 30; i += 1) await addTask(page, `Task ${String(i).padStart(2, '0')}`);
    await addTask(page, 'A');
    await openNewTask(page, 'B');
    await addLink(page, 'A');
    await taskDialog(page).getByRole('button', { name: 'Close' }).click();
    await expect(taskDialog(page)).toBeHidden();
    const listUrl = page.url();

    // Given the user opened "B" from the list and then chose its prerequisite "A"
    const row = page.getByRole('main').getByRole('link', { name: 'B', exact: true });
    await row.scrollIntoViewIfNeeded();
    const scrolled = await page.evaluate(() => window.scrollY);
    expect(scrolled).toBeGreaterThan(0);
    await openTask(page, 'B');
    await taskDialog(page)
      .getByRole('region', { name: 'Prerequisites' })
      .getByRole('link', { name: 'A', exact: true })
      .click();
    await expectTitle(taskDialog(page).getByRole('textbox', { name: 'Title' }), 'A');

    // When the user closes the task detail
    await taskDialog(page).getByRole('button', { name: 'Close' }).click();

    // Then the list is shown as it was
    await expect(taskDialog(page)).toBeHidden();
    await expect(page).toHaveURL(listUrl);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrolled);
    await expect(row).toBeInViewport();
  });

  test('Done linked tasks stay visible', async ({ page, signUp }) => {
    await signUp(page, 'edit-done-links');
    // Given "A" and "B" are prerequisites of "C", and "A" is done
    await addTask(page, 'A');
    await addTask(page, 'B');
    await openNewTask(page, 'C');
    await addLink(page, 'A');
    await addLink(page, 'B');
    await taskDialog(page).getByRole('button', { name: 'Close' }).click();
    await page.getByRole('checkbox', { name: 'Complete A' }).click();

    // When the user opens "C"
    await openTask(page, 'C');

    // Then both are listed under Prerequisites, with "A" crossed out
    const prerequisites = taskDialog(page).getByRole('region', { name: 'Prerequisites' });
    const a = prerequisites.getByRole('link', { name: 'A', exact: true });
    const b = prerequisites.getByRole('link', { name: 'B', exact: true });
    await expect(a).toHaveCSS('text-decoration-line', 'line-through');
    await expect(b).not.toHaveCSS('text-decoration-line', 'line-through');
    await expect(prerequisites.getByRole('img', { name: 'Done', exact: true })).toHaveCount(1);
  });
});
