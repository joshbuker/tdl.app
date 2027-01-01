import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { newId } from '@tdl/domain';
import { PROTOCOL_VERSION } from '@tdl/sync';
import {
  advancedFilter,
  chooseIn,
  expect,
  pressArrow,
  quickFilters,
  searchField,
  taskDialog,
  test,
  treeRow,
} from './fixtures.ts';

// The README's pictures, of the real app with a made-up person's tasks. Not a test: see
// playwright.screenshots.config.ts.

const DIR = fileURLToPath(new URL('../../../docs/screenshots/', import.meta.url));
const DESKTOP = { width: 1280, height: 720 };
const PHONE = { width: 390, height: 844 };

/** The day `days` from today, where the browser is. */
function day(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${String(date.getFullYear())}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

const LISTS = {
  kitchen: { title: 'Kitchen remodel', color: '#ff9800', icon: 'hammer-screwdriver' },
  work: { title: 'Work', color: '#42a5f5', icon: 'briefcase' },
  trip: { title: 'Trip to Japan', color: '#ec407a', icon: 'airplane' },
  health: { title: 'Health', color: '#66bb6a', icon: 'heart-pulse' },
};
const TAGS = {
  phone: { title: 'Phone', color: '#ab47bc' },
  errand: { title: 'Errand', color: '#26a69a' },
  waiting: { title: 'Waiting on someone', color: '#ffa726' },
  quick: { title: 'Quick', color: '#ffee58' },
};

interface DemoTask {
  title: string;
  list: keyof typeof LISTS;
  tags?: (keyof typeof TAGS)[];
  fields?: Record<string, string>;
  /** Titles of the tasks that come first. */
  after?: string[];
  subtasks?: [title: string, checked: boolean][];
}

const MEASURE = 'Measure the kitchen';
const PLUMBER = 'Call the plumber about moving the sink';
const FLOOR = 'Choose the flooring';
const CABINETS = 'Order cabinets';
const INSTALL = 'Install cabinets';

const TASKS: DemoTask[] = [
  {
    title: MEASURE,
    list: 'kitchen',
    tags: ['quick'],
    fields: { schedule: day(0), duration: 'PT30M' },
  },
  {
    title: PLUMBER,
    list: 'kitchen',
    tags: ['phone'],
    fields: { schedule: day(0), duration: 'PT15M' },
  },
  { title: FLOOR, list: 'kitchen', fields: { deadline: day(9) } },
  {
    title: CABINETS,
    list: 'kitchen',
    tags: ['errand'],
    fields: {
      deadline: day(6),
      duration: 'PT1H',
      notes:
        'Delivery takes **four weeks**, so this holds up everything after it.\n\n' +
        '- Soft-close drawers\n- Matte white fronts\n- Ask whether handles are included',
    },
    after: [MEASURE, PLUMBER],
    subtasks: [
      ['Compare three quotes', true],
      ['Pick the finish', true],
      ['Confirm the delivery date', false],
    ],
  },
  { title: INSTALL, list: 'kitchen', after: [CABINETS, FLOOR] },
  { title: 'Paint the walls', list: 'kitchen', after: [INSTALL] },
  {
    title: 'Send the quarterly report',
    list: 'work',
    fields: { deadline: day(0), duration: 'PT1H' },
    after: ['Review the sales numbers'],
  },
  {
    title: 'Review the sales numbers',
    list: 'work',
    fields: { schedule: day(0), duration: 'PT45M' },
  },
  { title: 'Book a room for the workshop', list: 'work', tags: ['quick'] },
  {
    title: 'Ask Sam for the slides',
    list: 'work',
    tags: ['waiting'],
    fields: { schedule: day(0), deadline: day(1) },
  },
  {
    title: 'Renew passport',
    list: 'trip',
    tags: ['errand'],
    fields: { schedule: day(0), deadline: day(12) },
  },
  { title: 'Book flights to Tokyo', list: 'trip', after: ['Renew passport'] },
  { title: 'Reserve the ryokan in Hakone', list: 'trip', after: ['Book flights to Tokyo'] },
  { title: 'Go for a run', list: 'health', fields: { schedule: day(0), duration: 'PT40M' } },
  {
    title: 'Book a dentist appointment',
    list: 'health',
    tags: ['phone', 'quick'],
    fields: { schedule: day(0), duration: 'PT10M' },
  },
];

/** Stores all of it on the server in one go, as another device would. Gives each task's ID by its title. */
async function fill(page: Page): Promise<Map<string, string>> {
  const ops: Record<string, unknown>[] = [];
  const action = crypto.randomUUID();
  const start = String(Date.now()).padStart(15, '0');
  const add = (type: string, id: string, change: { meta?: unknown; content?: unknown }): void => {
    const hlc = `${start}:${String(ops.length).padStart(6, '0')}:demo-device`;
    const { meta = null, content = null } = change;
    ops.push({ id: crypto.randomUUID(), action, hlc, record: { type, id }, meta, content });
  };
  const create = (
    type: string,
    meta: Record<string, string>,
    fields: Record<string, unknown>,
  ): string => {
    // In the order they are made, as the app's own are: tasks made at the same moment sort by it.
    const id = newId();
    add(type, id, { meta });
    for (const [field, value] of Object.entries(fields)) {
      add(type, id, { content: { field, value, replaces: null } });
    }
    return id;
  };

  const lists = new Map(
    Object.entries(LISTS).map(([key, l]) => [key, create('list', { kind: 'createList' }, l)]),
  );
  const tags = new Map(
    Object.entries(TAGS).map(([key, tag]) => [key, create('tag', { kind: 'createTag' }, tag)]),
  );
  const idOf = (ids: Map<string, string>, key: string): string => {
    const id = ids.get(key);
    if (id === undefined) throw new Error(`nothing called ${key}`);
    return id;
  };
  const tasks = new Map<string, string>();
  for (const { title, list, fields } of TASKS) {
    const meta = { kind: 'createTask', listId: idOf(lists, list) };
    tasks.set(title, create('task', meta, { title, ...fields }));
  }
  for (const task of TASKS) {
    const taskId = idOf(tasks, task.title);
    for (const tag of task.tags ?? []) {
      create('tagging', { kind: 'createTagging', taskId, tagId: idOf(tags, tag) }, {});
    }
    for (const first of task.after ?? []) {
      const link = { prerequisiteId: idOf(tasks, first), postrequisiteId: taskId };
      create('link', { kind: 'createLink', ...link }, { kind: 'hard' });
    }
    for (const [index, [title, checked]] of (task.subtasks ?? []).entries()) {
      const position = `a${String(index)}`;
      create('subtask', { kind: 'createSubtask', taskId }, { title, position, checked });
    }
  }
  const reply = await page.request.post('/api/sync/push', {
    data: { ops },
    headers: { origin: new URL(page.url()).origin, 'tdl-protocol': PROTOCOL_VERSION },
  });
  const { results } = (await reply.json()) as { results: { status: string }[] };
  expect(results.filter((result) => result.status !== 'accepted')).toEqual([]);
  return tasks;
}

/** Waits until nothing moves, then takes the picture. */
async function shoot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${DIR}${name}.png`, animations: 'disabled', caret: 'hide' });
}

const rows = (page: Page) => page.getByRole('main').locator('[data-task-id]');

test.use({ deviceScaleFactor: 2, viewport: DESKTOP });

for (const theme of ['dark', 'light'] as const) {
  test(`${theme} pictures`, async ({ page, signUp, insertSaved }) => {
    await page.emulateMedia({ colorScheme: theme });
    await signUp(page, `demo-${theme}`, { givenName: 'Robin', familyName: 'Ellis' });
    const tasks = await fill(page);
    await insertSaved(`demo-${theme}`, 'Quick wins', {
      view: {
        filterAdvanced: {
          match: 'all',
          items: [{ field: 'duration', op: 'atMost', duration: 'PT15M' }],
        },
      },
    });
    await insertSaved(`demo-${theme}`, 'Ready to start', { view: { showBlocked: false } });
    await page.goto('/presets/today/list');
    await expect(rows(page).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ready to start' })).toBeVisible();
    await shoot(page, `today-${theme}`);
    if (theme === 'light') return;

    await page.goto('/presets/all/list');
    await expect(rows(page).first()).toBeVisible();
    await page.goto(`/presets/all/list?task=${tasks.get(CABINETS) ?? ''}`);
    await expect(taskDialog(page)).toBeVisible();
    await shoot(page, 'task-dark');
    await page.goto('/presets/all/list?search=');
    await searchField(page).fill('book');
    await shoot(page, 'search-dark');

    await page.goto('/presets/all/tree');
    for (const title of [MEASURE, CABINETS, INSTALL, PLUMBER, 'Renew passport']) {
      await pressArrow(treeRow(page, title).first());
    }
    await page.mouse.move(0, 0);
    await shoot(page, 'tree-dark');

    await page.setViewportSize(PHONE);
    await page.goto('/presets/today/list');
    await expect(rows(page).first()).toBeVisible();
    await shoot(page, 'phone-today-dark');
    await page.goto(`/presets/today/list?task=${tasks.get(CABINETS) ?? ''}`);
    await expect(taskDialog(page)).toBeVisible();
    await shoot(page, 'phone-task-dark');
    await page.goto('/browse');
    await expect(page.getByRole('main').getByText(LISTS.trip.title)).toBeVisible();
    await shoot(page, 'phone-browse-dark');

    await page.setViewportSize(DESKTOP);
    await page.goto('/presets/all/list');
    await quickFilters(page).getByRole('button', { name: 'Add filter' }).click();
    await page.getByRole('button', { name: 'Advanced filter…' }).click();
    const builder = advancedFilter(page);
    const press = (name: string) => builder.getByRole('button', { name, exact: true });
    await press('Add condition').click();
    await chooseIn(page, 'Condition 1 of 1', 'Value', LISTS.kitchen.title);
    await page.keyboard.press('Escape');
    await press('Add group').click();
    const inGroup = (n: number, of: number) =>
      `Condition ${String(n)} of ${String(of)}, in group 1`;
    await chooseIn(page, inGroup(1, 1), 'Field', 'Deadline or implied');
    await chooseIn(page, inGroup(1, 1), 'Comparison', 'is before');
    await chooseIn(page, inGroup(1, 1), 'Day', 'days from today');
    await builder.getByRole('textbox', { name: 'Number of days' }).fill('7');
    await press('Add condition').first().click();
    await chooseIn(page, inGroup(2, 2), 'Field', 'Tags');
    await chooseIn(page, inGroup(2, 2), 'Value', TAGS.phone.title);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(800);
    await shoot(page, 'filter-dark');
  });
}
