import { newId, type Id } from '@tdl/domain';
import { createClock, PROTOCOL_HEADER, PROTOCOL_VERSION, type Operation } from '@tdl/sync';
import type { Page } from '@playwright/test';
import {
  addTaskOnServer,
  createDialog,
  expect,
  expectTitle,
  openTask,
  searchDialog,
  searchField,
  searchResults,
  taskDialog,
  test,
  undoNotice,
} from './fixtures.ts';

const PHONE = { width: 390, height: 844 };

/**
 * Adds tasks to the user's default list through the server, as another device would. More than
 * 100 arrive in one sync, which the app indexes for search when it's idle.
 */
async function pushTasks(page: Page, tasks: { title: string; notes?: string }[]): Promise<void> {
  const me = (await (await page.request.get('/api/me')).json()) as { defaultListId: Id };
  const clock = createClock('e2e-seed', () => Date.now());
  const op = (taskId: Id, change: Pick<Operation, 'meta' | 'content'>): Operation => ({
    id: newId(),
    action: newId(),
    hlc: clock.tick(),
    record: { type: 'task', id: taskId },
    ...change,
  });
  const ops = tasks.flatMap(({ title, notes }) => {
    const taskId = newId();
    return [
      op(taskId, { meta: { kind: 'createTask', listId: me.defaultListId }, content: null }),
      op(taskId, { meta: null, content: { field: 'title', value: title, replaces: null } }),
      ...(notes === undefined
        ? []
        : [op(taskId, { meta: null, content: { field: 'notes', value: notes, replaces: null } })]),
    ];
  });
  const response = await page.request.post('/api/sync/push', {
    headers: { [PROTOCOL_HEADER]: PROTOCOL_VERSION },
    data: { ops },
  });
  expect(response.status()).toBe(200);
}

test('choosing a task opens it, and Back returns to the search with its text', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'search-back');
  await addTaskOnServer(page, 'Paint fence');
  await addTaskOnServer(page, 'Buy milk');
  await page.keyboard.press('/');
  await searchField(page).fill('paint');
  // The arrow keys move through the options; Enter chooses.
  const first = searchResults(page).getByRole('option', { name: /^Paint fence/ });
  await expect(first).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowDown');
  await expect(first).toHaveAttribute('aria-selected', 'false');
  await page.keyboard.press('ArrowUp');
  await expect(first).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');

  await expect(searchDialog(page)).toBeHidden();
  await expectTitle(taskDialog(page).getByRole('textbox', { name: 'Title' }), 'Paint fence');
  await taskDialog(page).getByRole('button', { name: 'Back' }).click();
  await expect(taskDialog(page)).toBeHidden();
  await expect(searchField(page)).toHaveValue('paint');
  await expect(page).toHaveURL(/\/presets\/inbox\/list\?search=paint$/);

  // The browser's Back too, and Escape closes search, back to the page.
  await first.click();
  await expect(taskDialog(page)).toBeVisible();
  await page.goBack();
  await expect(searchField(page)).toHaveValue('paint');
  await page.keyboard.press('Escape');
  await expect(searchDialog(page)).toBeHidden();
  await expect(page).toHaveURL(/\/presets\/inbox\/list$/);
});

test('reloading with search open reopens the same search over the same page, and Back closes it', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'search-reload');
  await addTaskOnServer(page, 'Paint fence');
  await page.keyboard.press('/');
  await searchField(page).fill('fence');
  await expect(page).toHaveURL(/\/presets\/inbox\/list\?search=fence$/);

  await page.reload();
  await expect(searchField(page)).toHaveValue('fence');
  await expect(searchResults(page).getByRole('option', { name: /^Paint fence/ })).toBeVisible();
  await page.goBack();
  await expect(searchDialog(page)).toBeHidden();
  await expect(page).toHaveURL(/\/presets\/inbox\/list$/);
});

test('a search made while many new tasks are indexed is redone once they are', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'search-indexing');
  await pushTasks(page, [
    { title: 'Paint fence', notes: 'white paint' },
    ...Array.from({ length: 150 }, (_, i) => ({ title: `Task ${String(i)}` })),
  ]);
  // Indexing waits a while, so the search is made before it's done.
  await page.addInitScript(() => {
    window.requestIdleCallback = (callback) => window.setTimeout(callback, 1000);
  });
  // Opened as the app starts, before the tasks are indexed: the title scan can't match a typo, so
  // only redoing the search once the index is built finds the task.
  await page.goto('/presets/inbox/list?search=pant%20fense');
  await expect(searchResults(page).getByRole('option', { name: /^Paint fence/ })).toBeVisible();
});

test('a notes match shows the part of the notes that matched', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'search-notes');
  await addTaskOnServer(page, 'Sell old brushes');
  await openTask(page, 'Sell old brushes');
  await taskDialog(page)
    .getByRole('textbox', { name: 'Notes' })
    .fill('Also the **old** paint tins');
  await taskDialog(page).getByRole('button', { name: 'Close' }).click();
  await expect(taskDialog(page)).toBeHidden();

  await page.keyboard.press('/');
  await searchField(page).fill('tins');
  const option = searchResults(page).getByRole('option', { name: /^Sell old brushes/ });
  await expect(option).toContainText('Also the old paint tins');
  await expect(option.locator('mark')).toHaveText(['tins']);
});

test('"Add task ‹text›" opens the create dialog with the text, and done tasks can be included', async ({
  page,
  signUpByRequest,
}) => {
  await signUpByRequest(page, 'search-add');
  await page.keyboard.press('/');
  await searchField(page).fill('Call plumber');
  await expect(searchResults(page).getByRole('group', { name: 'Tasks' })).toContainText(
    'No matching tasks',
  );
  await searchResults(page)
    .getByRole('option', { name: /^Add task “Call plumber”/ })
    .click();
  const name = createDialog(page).getByRole('textbox', { name: 'Task name' });
  await expectTitle(name, 'Call plumber');
  await name.press('Enter');
  await expectTitle(name, '');
  await page.keyboard.press('Escape');
  await expect(createDialog(page)).toBeHidden();

  // Completed, it's left out until Include done is on.
  await page
    .getByRole('main')
    .getByRole('checkbox', { name: /Call plumber/ })
    .click();
  await expect(undoNotice(page)).toBeVisible();
  await page.keyboard.press('/');
  await searchField(page).fill('plumber');
  const option = searchResults(page).getByRole('option', { name: /^Call plumber/ });
  await expect(option).toHaveCount(0);
  await searchDialog(page).getByRole('checkbox', { name: 'Include done' }).click();
  await expect(option).toBeVisible();
});

test('the palette over task detail completes the open task', async ({ page, signUpByRequest }) => {
  await signUpByRequest(page, 'search-complete');
  await addTaskOnServer(page, 'Paint fence');
  await openTask(page, 'Paint fence');
  await page.keyboard.press('Control+k');
  await searchField(page).fill('complete');
  await searchResults(page).getByRole('option', { name: 'Complete task', exact: true }).click();
  await expect(searchDialog(page)).toBeHidden();
  await expect(taskDialog(page)).toBeVisible();
  await expect(undoNotice(page)).toContainText('Paint fence');
  // Without a task open, there's no Complete.
  await taskDialog(page).getByRole('button', { name: 'Close' }).click();
  await page.keyboard.press('Control+k');
  await searchField(page).fill('complete');
  await expect(searchResults(page).getByRole('option', { name: 'Complete task' })).toHaveCount(0);
});

test.describe('on a phone', () => {
  test.use({ viewport: PHONE });

  test('the Search tab opens search full screen, recent tasks only, no shortcuts', async ({
    page,
    signUpByRequest,
  }) => {
    await signUpByRequest(page, 'search-phone');
    await addTaskOnServer(page, 'Paint fence');
    await openTask(page, 'Paint fence');
    await taskDialog(page).getByRole('button', { name: 'Close' }).click();
    await expect(taskDialog(page)).toBeHidden();

    await page
      .getByRole('navigation', { name: 'Tabs' })
      .getByRole('tab', { name: 'Search' })
      .click();
    await expect(searchField(page)).toBeFocused();
    await expect(page).toHaveURL(/\?search=$/);
    const box = await searchDialog(page).boundingBox();
    expect(box?.width).toBe(PHONE.width);
    expect(box?.height).toBe(PHONE.height);
    await expect(searchResults(page).getByRole('group', { name: 'Recent' })).toBeVisible();
    await expect(searchResults(page).getByRole('group', { name: 'Recent commands' })).toHaveCount(
      0,
    );

    await searchField(page).fill('search');
    const option = searchResults(page).getByRole('option', { name: /^Search tasks/ });
    await expect(option).toBeVisible();
    await expect(option.locator('kbd')).toHaveCount(0);

    await searchDialog(page).getByRole('button', { name: 'Close search' }).click();
    await expect(searchDialog(page)).toBeHidden();
    await expect(page).toHaveURL(/\/presets\/inbox\/list$/);
  });
});
