import type { Page } from '@playwright/test';
import {
  addLink,
  addOnServer,
  closeTask,
  expect,
  expectTree,
  linkOnServer,
  openTask,
  pressArrow,
  quickFilters,
  showCompleted,
  test,
  treeRow,
} from './fixtures.ts';

// Thursday 31 December 2026, noon in the account's zone (the browser's, set at sign-up).
const TODAY = '2026-12-31';
const DONE = { completedAt: `${TODAY}T09:00:00.000Z` };

test.use({ timezoneId: 'Europe/London' });

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date(`${TODAY}T12:00:00Z`) });
});

/** Opens a preset on the Tree page, by default All tasks. */
async function openTree(page: Page, preset = 'all'): Promise<void> {
  await page.goto(`/presets/${preset}/tree`);
}

/** Folds or unfolds the task's first row. */
const press = (page: Page, title: string) => pressArrow(treeRow(page, title).first());

const reverse = (page: Page) =>
  page.getByRole('banner').getByRole('button', { name: 'Reverse tree', exact: true });

const hint = (page: Page) =>
  page.getByRole('main').getByText('None of these tasks wait on each other.');

test.describe('Tree view', () => {
  test('Expand a task', async ({ page, signUp }) => {
    await signUp(page, 'tree-expand');
    // Given "A" before "B"
    await addOnServer(page, [{ title: 'A' }, { title: 'B', after: ['A'] }]);
    await openTree(page);
    await expectTree(page, ['A']);

    // When the user expands "A"
    await press(page, 'A');

    // Then "B" is shown under "A"
    await expectTree(page, ['A', '  B']);
  });

  test('Reverse the tree', async ({ page, signUp }) => {
    await signUp(page, 'tree-reverse');
    // Given "A" before "B"
    await addOnServer(page, [{ title: 'A' }, { title: 'B', after: ['A'] }]);
    await openTree(page);
    await expectTree(page, ['A']);

    // When the user reverses the tree
    await reverse(page).click();

    // Then "B" is a root and "A" is under it
    await expectTree(page, ['B']);
    await press(page, 'B');
    await expectTree(page, ['B', '  A']);
  });

  test('Several prerequisites', async ({ page, signUp }) => {
    await signUp(page, 'tree-several');
    // Given "A" before "C", and "B" before "C"
    await addOnServer(page, [{ title: 'A' }, { title: 'B' }, { title: 'C', after: ['A', 'B'] }]);
    await openTree(page);

    // When the user expands "A" and "B"
    await press(page, 'A');
    await press(page, 'B');

    // Then "C" is shown under each
    await expectTree(page, ['A', '  C', 'B', '  C']);
  });

  test("Completed prerequisites don't hide a root", async ({ page, signUp }) => {
    await signUp(page, 'tree-completed-before');
    // Given "A" before "B", and "A" is completed
    await addOnServer(page, [
      { title: 'A', fields: DONE },
      { title: 'B', after: ['A'] },
    ]);
    await openTree(page);

    // Then "B" is a root
    await expectTree(page, ['B']);
  });

  test('Loop tasks are roots', async ({ page, signUp }) => {
    await signUp(page, 'tree-loop');
    // Given "alice" can see a flagged loop between "A" and "B"
    const idOf = await addOnServer(page, [{ title: 'A' }, { title: 'B', after: ['A'] }]);
    await linkOnServer(page, idOf('B'), idOf('A'));
    await openTree(page);

    // Then "A" and "B" are both roots, marked as part of the loop
    await expectTree(page, ['A', 'B']);
    for (const title of ['A', 'B']) {
      await expect(treeRow(page, title).getByText('In a loop')).toBeVisible();
      await expect(treeRow(page, title)).toHaveAccessibleName(`${title}, waiting, In a loop`);
    }
  });

  test('Tasks between matching tasks are shown dimmed', async ({ page, signUp }) => {
    await signUp(page, 'tree-dimmed');
    // Given "Buy paint" before "Sand fence" before "Paint fence"
    // And the preset matches "Buy paint" and "Paint fence" but not "Sand fence"
    await addOnServer(page, [
      { title: 'Buy paint' },
      { title: 'Sand fence', after: ['Buy paint'], list: 'House' },
      { title: 'Paint fence', after: ['Sand fence'] },
    ]);
    await openTree(page, 'inbox');
    await expectTree(page, ['Buy paint']);

    // When the user expands "Buy paint" and then "Sand fence"
    await press(page, 'Buy paint');
    await press(page, 'Sand fence');

    // Then "Sand fence" is shown under "Buy paint", dimmed and marked as outside the filter
    // And "Paint fence" is shown under "Sand fence"
    await expectTree(page, ['Buy paint', '  Sand fence', '    Paint fence']);
    const title = (name: string) => treeRow(page, name).getByRole('link', { name });
    await expect(title('Sand fence')).toHaveCSS('font-style', 'italic');
    await expect(title('Paint fence')).toHaveCSS('font-style', 'normal');
    await expect(treeRow(page, 'Sand fence')).toHaveAccessibleName(/, outside the filter$/);
    await expect(treeRow(page, 'Paint fence')).not.toHaveAccessibleName(/outside the filter/);
  });

  test('A blocked root shows its open prerequisites', async ({ page, signUp }) => {
    await signUp(page, 'tree-blocked-root');
    // Given "A" before "B", and the preset matches "B" but not "A"
    await addOnServer(page, [
      { title: 'A', list: 'House' },
      { title: 'B', after: ['A'] },
    ]);
    await openTree(page, 'inbox');

    // Then "B" is a root
    await expectTree(page, ['B']);
    // And "B" shows "1 open prerequisite"
    await expect(treeRow(page, 'B').getByText('1 open prerequisite')).toBeVisible();
  });

  test('Next up folds blocked tasks under what they wait on', async ({ page, signUp }) => {
    await signUp(page, 'tree-next-up');
    // Given "Buy paint" before "Paint fence", both due today
    const fields = { deadline: TODAY };
    await addOnServer(page, [
      { title: 'Buy paint', fields },
      { title: 'Paint fence', after: ['Buy paint'], fields },
    ]);

    // When the user selects Today on the Tree page
    await openTree(page, 'today');

    // Then "Buy paint" is a root, and "Paint fence" isn't
    await expectTree(page, ['Buy paint']);
    // And expanding "Buy paint" shows "Paint fence" under it
    await press(page, 'Buy paint');
    await expectTree(page, ['Buy paint', '  Paint fence']);
  });

  test('Next up hides a task blocked from outside the preset', async ({ page, signUp }) => {
    await signUp(page, 'tree-blocked-outside');
    // Given "Buy paint" before "Paint fence", and only "Paint fence" is scheduled for today
    await addOnServer(page, [
      { title: 'Buy paint' },
      { title: 'Paint fence', after: ['Buy paint'], fields: { schedule: TODAY } },
    ]);

    // When the user selects Today on the Tree page
    await openTree(page, 'today');

    // Then "Paint fence" is not shown
    await expect(page.getByRole('button', { name: 'Show them' })).toBeVisible();
    await expect(page.getByRole('treeitem')).toHaveCount(0);
  });

  test("Preferred links don't nest", async ({ page, signUp }) => {
    await signUp(page, 'tree-preferred');
    // Given "Buy paint" is a preferred prerequisite of "Paint fence", both incomplete
    await addOnServer(page, [{ title: 'Buy paint' }, { title: 'Paint fence' }]);
    await openTask(page, 'Paint fence');
    await addLink(page, 'Buy paint', 'prerequisite', 'Preferred');
    await closeTask(page);
    await openTree(page);

    // Then both are roots
    await expectTree(page, ['Buy paint', 'Paint fence']);
    // And "Paint fence" shows "ideally after Buy paint"
    await expect(treeRow(page, 'Paint fence').getByText('Ideally after Buy paint')).toBeVisible();
  });

  test('Sorts order each level', async ({ page, signUp }) => {
    await signUp(page, 'tree-sorts');
    // Given "A" before "D", and "A" before "C", and an unrelated task "B"
    await addOnServer(page, [
      { title: 'B' },
      { title: 'A' },
      { title: 'D', after: ['A'] },
      { title: 'C', after: ['A'] },
    ]);
    await openTree(page);
    await expectTree(page, ['B', 'A']);

    // When the user sorts by title and expands "A"
    await page.getByRole('banner').getByRole('button', { name: /^Sort/ }).click();
    const menu = page.getByRole('dialog', { name: 'Sort', exact: true });
    await menu.getByRole('button', { name: 'Title', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await press(page, 'A');

    // Then the roots are "A", then "B"
    // And under "A" are "C", then "D"
    await expectTree(page, ['A', '  C', '  D', 'B']);
  });

  /** "A" before "C", and "B" before "C", and "C" before "D". */
  const REPEATED = [
    { title: 'A' },
    { title: 'B' },
    { title: 'C', after: ['A', 'B'] },
    { title: 'D', after: ['C'] },
  ];

  test('Expanding a repeated task expands only that place by default', async ({ page, signUp }) => {
    await signUp(page, 'tree-one-place');
    // Given "A" before "C", and "B" before "C", and "C" before "D"
    await addOnServer(page, REPEATED);
    await openTree(page);
    // And the user expanded "A" and "B"
    await press(page, 'A');
    await press(page, 'B');

    // When the user expands "C" under "A"
    await press(page, 'C');

    // Then "D" is shown under "C" under "A"
    // And "C" under "B" stays collapsed
    await expectTree(page, ['A', '  C', '    D', 'B', '  C']);
  });

  test('Expanding a repeated task everywhere', async ({ page, signUp }) => {
    await signUp(page, 'tree-everywhere');
    // Given the setting to expand repeated tasks everywhere is on
    await page.goto('/settings/tasks');
    const setting = page.getByRole('switch', { name: 'Expand repeated tasks everywhere' });
    await setting.click();
    await expect(setting).toHaveAttribute('aria-checked', 'true');
    // And "A" before "C", and "B" before "C", and "C" before "D"
    await addOnServer(page, REPEATED);
    await openTree(page);
    // And the user expanded "A" and "B"
    await press(page, 'A');
    await press(page, 'B');

    // When the user expands "C" under "A"
    await press(page, 'C');

    // Then "D" is shown under "C" under both "A" and "B"
    await expectTree(page, ['A', '  C', '    D', 'B', '  C', '    D']);
  });

  test('A repeated task says where else it is', async ({ page, signUp }) => {
    await signUp(page, 'tree-elsewhere');
    // Given "A" before "C", and "B" before "C"
    await addOnServer(page, [{ title: 'A' }, { title: 'B' }, { title: 'C', after: ['A', 'B'] }]);
    await openTree(page);

    // When the user expands "A"
    await press(page, 'A');

    // Then "C" under "A" says it is also under "B"
    await expectTree(page, ['A', '  C', 'B']);
    await expect(treeRow(page, 'C').getByText('also under B')).toBeVisible();
  });

  test('Expanded branches are remembered', async ({ page, signUp }) => {
    await signUp(page, 'tree-remembered');
    await addOnServer(page, [{ title: 'A' }, { title: 'B', after: ['A'] }]);
    await openTree(page);
    // Given the user expanded "A"
    await press(page, 'A');
    await expectTree(page, ['A', '  B']);

    // When they leave the tree and come back
    const pages = page.getByRole('navigation', { name: 'Page' });
    await pages.getByRole('link', { name: 'List' }).click();
    await expect(page.getByRole('treeitem')).toHaveCount(0);
    await pages.getByRole('link', { name: 'Tree' }).click();

    // Then "A" is still expanded
    await expectTree(page, ['A', '  B']);
    // (and once the app starts again)
    await page.reload();
    await expectTree(page, ['A', '  B']);
  });

  test('An expanded branch stays open when the task above it is completed', async ({
    page,
    signUp,
  }) => {
    await signUp(page, 'tree-stays-open');
    // Given "A" before "B" before "C", and the user expanded "A" and "B"
    await addOnServer(page, [
      { title: 'A' },
      { title: 'B', after: ['A'] },
      { title: 'C', after: ['B'] },
    ]);
    await openTree(page);
    await press(page, 'A');
    await press(page, 'B');
    await expectTree(page, ['A', '  B', '    C']);

    // When the user completes "A"
    await treeRow(page, 'A').getByRole('checkbox', { name: 'Complete A' }).click();

    // Then "B" is a root, still expanded, with "C" under it
    await expectTree(page, ['B', '  C']);
  });

  test('Showing completed tasks moves no unfinished one', async ({ page, signUp }) => {
    await signUp(page, 'tree-show-completed');
    // Given "A" before "B", and "A" is completed
    await addOnServer(page, [
      { title: 'A', fields: DONE },
      { title: 'B', after: ['A'] },
    ]);
    await openTree(page);
    await expectTree(page, ['B']);

    // When the user turns on showing completed tasks
    await showCompleted(page);

    // Then "A" and "B" are both roots
    await expectTree(page, ['B', 'A']);
  });

  test('Reversing is remembered', async ({ page, signUp }) => {
    await signUp(page, 'tree-reverse-remembered');
    await addOnServer(page, [{ title: 'A' }, { title: 'B', after: ['A'] }]);
    await openTree(page);
    await expectTree(page, ['A']);
    // Given the user reversed the tree
    await reverse(page).click();
    await expectTree(page, ['B']);

    // When they switch to another preset on the Tree page (by its address: switching a preset to
    // the Tree page by the switcher changes the page it remembers)
    await openTree(page, 'inbox');

    // Then its tree is reversed too, and neither preset says it is changed
    await expect(page.getByRole('heading', { name: 'Inbox', level: 1 })).toBeVisible();
    await expectTree(page, ['B']);
    await expect(reverse(page)).toHaveAttribute('aria-pressed', 'true');
    await expect(quickFilters(page).getByText('Changed')).toHaveCount(0);
    const sidebar = page.getByRole('navigation', { name: 'Navigation' });
    await expect(sidebar.getByRole('link', { name: 'All tasks', exact: true })).toBeVisible();
    await expect(sidebar.getByText('changed', { exact: true })).toHaveCount(0);
  });

  test('Nothing to nest', async ({ page, signUp }) => {
    await signUp(page, 'tree-nothing');
    // Given "A" and "B" aren't linked
    await addOnServer(page, [{ title: 'A' }, { title: 'B' }]);

    // When the user opens the tree
    await openTree(page);

    // Then both are roots, and a hint says that they don't wait on each other
    await expectTree(page, ['A', 'B']);
    await expect(hint(page)).toBeVisible();
    // And once the user dismisses it, it doesn't come back
    await page.getByRole('main').getByRole('button', { name: 'Dismiss' }).click();
    await expect(hint(page)).toHaveCount(0);
    await page.reload();
    await expectTree(page, ['A', 'B']);
    await expect(hint(page)).toHaveCount(0);
  });

  test('Completed tasks hidden by default', async ({ page, signUp }) => {
    await signUp(page, 'tree-completed');
    // Given "A" is completed
    await addOnServer(page, [{ title: 'A', fields: DONE }, { title: 'B' }]);
    await openTree(page);

    // Then "A" is not shown in the tree
    await expectTree(page, ['B']);
    // And when the user turns on showing completed tasks, "A" is shown
    await showCompleted(page);
    await expectTree(page, ['B', 'A']);
    await expect(treeRow(page, 'A')).toHaveAccessibleName('A, completed');
  });
});
