import type { TaskHit } from '@tdl/app-core';
import { describe, expect, test } from 'vitest';
import enUS from '../i18n/en-US.json';
import type { Command } from '../shell/commands.ts';
import {
  markedParts,
  matchedRanges,
  moveSelection,
  searchView,
  type LabelledCommand,
  type SearchTaskInfo,
  type SearchView,
} from './search-display.ts';

const HOUSE = '0190a1b2-c3d4-7e5f-8a6b-000000000001';
const PAINTING = '0190a1b2-c3d4-7e5f-8a6b-000000000002';
const PHONE = '0190a1b2-c3d4-7e5f-8a6b-000000000003';
const FENCE = '0190a1b2-c3d4-7e5f-8a6b-0000000000a1';
const PAINT = '0190a1b2-c3d4-7e5f-8a6b-0000000000a2';
const BRUSHES = '0190a1b2-c3d4-7e5f-8a6b-0000000000a3';
const GONE = '0190a1b2-c3d4-7e5f-8a6b-0000000000a4';

const lists = [
  { id: HOUSE, title: 'House', icon: 'house-icon', color: '#26a69a' },
  { id: PAINTING, title: 'Painting projects', icon: 'brush-icon', color: '#5c6bc0' },
];

const TASKS: Record<string, SearchTaskInfo> = {
  [FENCE]: { title: 'Paint fence', listTitle: 'House', done: false },
  [PAINT]: { title: 'Buy paint', listTitle: 'Inbox', done: true },
  [BRUSHES]: { title: 'Sell old brushes', listTitle: 'House', done: false },
};
const task = (id: string): SearchTaskInfo | null => TASKS[id] ?? null;

function command(id: string, label: string, shortcut: string | null = null): LabelledCommand {
  const group = id.split(':')[0] as Command['group'];
  return { id, labelKey: `x.${id}`, label, shortcut, group, placeholder: false };
}

const commands = [
  command('create:task', 'Add task', 'q'),
  command('go:settings', 'Open Settings'),
  command('go:settings/notifications', 'Notification settings'),
  command('app:search', 'Search tasks', '/'),
];

const hits: TaskHit[] = [
  { taskId: FENCE, titleMatch: true, excerpt: null, done: false },
  { taskId: PAINT, titleMatch: true, excerpt: null, done: true },
  {
    taskId: BRUSHES,
    titleMatch: false,
    excerpt: { text: '…old paint tins', ranges: [[5, 10]] },
    done: false,
  },
];

const noRecent = { taskIds: [], commandIds: [] };

const shape = (view: SearchView): [string, string[]][] =>
  view.groups.map((group) => [group.key, group.rows.map((row) => row.key)]);

describe('searchView', () => {
  test('tasks, then lists, then commands, then "Add task ‹text›" last', () => {
    const view = searchView('paint', hits, lists, [], [], commands, noRecent, false, task);
    expect(shape(view)).toEqual([
      ['tasks', [`task:${FENCE}`, `task:${PAINT}`, `task:${BRUSHES}`]],
      ['lists', [`list:${PAINTING}`]],
      ['commands', ['addTask']],
    ]);
    expect(view.groups[0]).toMatchObject({
      labelKey: 'search.tasksCount',
      labelParams: { count: '3' },
    });
    // One flat order for the arrow keys.
    expect(view.rows.map((row) => row.key)).toEqual([
      `task:${FENCE}`,
      `task:${PAINT}`,
      `task:${BRUSHES}`,
      `list:${PAINTING}`,
      'addTask',
    ]);
  });

  test('a task row: its title with the typed words marked, its list, done, and a notes excerpt', () => {
    const view = searchView('paint', hits, lists, [], [], commands, noRecent, false, task);
    expect(view.rows[0]).toEqual({
      kind: 'task',
      key: `task:${FENCE}`,
      taskId: FENCE,
      title: 'Paint fence',
      titleRanges: [[0, 5]],
      listTitle: 'House',
      done: false,
      excerpt: null,
    });
    expect(view.rows[1]).toMatchObject({ title: 'Buy paint', titleRanges: [[4, 9]], done: true });
    expect(view.rows[2]).toMatchObject({ excerpt: { text: '…old paint tins', ranges: [[5, 10]] } });
  });

  test('a list row: its title marked, and the preset it opens', () => {
    const view = searchView('paint', hits, lists, [], [], commands, noRecent, false, task);
    expect(view.rows[3]).toEqual({
      kind: 'list',
      key: `list:${PAINTING}`,
      presetId: `list-${PAINTING}`,
      title: 'Painting projects',
      titleRanges: [[0, 5]],
      icon: 'brush-icon',
      color: '#5c6bc0',
    });
  });

  test('matching commands, best first, with their shortcuts; Add task with the text, and its shortcut', () => {
    const view = searchView('settings', [], lists, [], [], commands, noRecent, false, task);
    expect(shape(view)).toEqual([
      ['tasks', []],
      ['commands', ['command:go:settings', 'command:go:settings/notifications', 'addTask']],
    ]);
    expect(view.groups[0]).toMatchObject({ labelKey: 'search.tasks', emptyKey: 'search.noTasks' });
    expect(view.rows.at(-1)).toEqual({
      kind: 'addTask',
      key: 'addTask',
      text: 'settings',
      shortcut: 'q',
    });
    expect(
      searchView('search', [], lists, [], [], commands, noRecent, false, task).rows[0],
    ).toEqual({
      kind: 'command',
      key: 'command:app:search',
      commandId: 'app:search',
      label: 'Search tasks',
      labelRanges: [[0, 6]],
      shortcut: '/',
      placeholder: false,
    });
  });

  test("a list's Go to command isn't repeated under Commands when the list is shown", () => {
    const goPainting = command(`go:list-${PAINTING}`, 'Go to Painting projects');
    const view = searchView(
      'paint',
      [],
      lists,
      [],
      [],
      [goPainting, ...commands],
      noRecent,
      false,
      task,
    );
    expect(view.rows.map((row) => row.key)).toEqual([`list:${PAINTING}`, 'addTask']);
  });

  test('matching saved filters come after tags, each once, without its Go to command', () => {
    const saved = { id: PHONE, title: 'Paint jobs', icon: 'filter_alt' };
    const all = [command(`go:saved-${PHONE}`, 'Go to saved filter Paint jobs'), ...commands];
    const view = searchView('paint', [], lists, [], [saved], all, noRecent, false, task);
    expect(shape(view)).toEqual([
      ['tasks', []],
      ['lists', [`list:${PAINTING}`]],
      ['saved', [`saved:${PHONE}`]],
      ['commands', ['addTask']],
    ]);
    expect(view.rows[1]).toMatchObject({ presetId: `saved-${PHONE}`, color: null });
  });

  test('matching tags come after lists, each once, without its Go to command', () => {
    const phone = { id: PHONE, title: 'Phone painters', icon: 'phone-icon', color: '#ab47bc' };
    const goPhone = command(`go:tag-${PHONE}`, 'Go to tag Phone painters');
    const all = [goPhone, ...commands];
    const view = searchView('paint', [], lists, [phone], [], all, noRecent, false, task);
    expect(shape(view)).toEqual([
      ['tasks', []],
      ['lists', [`list:${PAINTING}`]],
      ['tags', [`tag:${PHONE}`]],
      ['commands', ['addTask']],
    ]);
    expect(view.groups[2]?.labelKey).toBe('search.tags');
    expect(view.rows[1]).toEqual({
      kind: 'tag',
      key: `tag:${PHONE}`,
      presetId: `tag-${PHONE}`,
      title: 'Phone painters',
      titleRanges: [[6, 11]],
      icon: 'phone-icon',
      color: '#ab47bc',
    });
  });

  test('typos are tolerated in commands and lists, as in search', () => {
    const view = searchView('setings', [], lists, [], [], commands, noRecent, false, task);
    expect(view.rows.map((row) => row.key)).toContain('command:go:settings');
    const housing = searchView('huose', [], lists, [], [], commands, noRecent, false, task);
    expect(housing.rows.map((row) => row.key)).toContain(`list:${HOUSE}`);
  });

  test('Add task takes the text without surrounding whitespace', () => {
    const view = searchView('  call plumber ', [], lists, [], [], commands, noRecent, false, task);
    expect(view.rows.at(-1)).toMatchObject({ kind: 'addTask', text: 'call plumber' });
  });

  test('a hit whose task has gone is left out', () => {
    const gone: TaskHit = { taskId: GONE, titleMatch: true, excerpt: null, done: false };
    const view = searchView(
      'paint',
      [gone, ...hits],
      lists,
      [],
      [],
      commands,
      noRecent,
      false,
      task,
    );
    expect(view.rows[0]?.key).toBe(`task:${FENCE}`);
  });

  test('opened empty on desktop: recent tasks, then recent commands', () => {
    const recent = { taskIds: [BRUSHES, GONE, FENCE], commandIds: ['create:task', 'gone:command'] };
    const view = searchView('', [], lists, [], [], commands, recent, false, task);
    expect(shape(view)).toEqual([
      ['recentTasks', [`task:${BRUSHES}`, `task:${FENCE}`]],
      ['recentCommands', ['command:create:task']],
    ]);
    expect(view.rows[0]).toMatchObject({ titleRanges: [], excerpt: null });
    expect(view.rows.at(-1)).toMatchObject({ shortcut: 'q', labelRanges: [] });
  });

  test('opened empty with nothing recent: no groups', () => {
    expect(searchView(' ', [], lists, [], [], commands, noRecent, false, task).groups).toEqual([]);
  });

  test('on phones: recent tasks only, commands only when matched, and no shortcuts', () => {
    const recent = { taskIds: [FENCE], commandIds: ['create:task'] };
    expect(shape(searchView('', [], lists, [], [], commands, recent, true, task))).toEqual([
      ['recent', [`task:${FENCE}`]],
    ]);
    const typed = searchView('settings', [], lists, [], [], commands, recent, true, task);
    expect(typed.rows.filter((row) => row.kind === 'command').map((row) => row.key)).toEqual([
      'command:go:settings',
      'command:go:settings/notifications',
    ]);
    expect(typed.rows.every((row) => !('shortcut' in row) || row.shortcut === null)).toBe(true);
  });
});

describe('matchedRanges', () => {
  test('the start of each word that starts with a typed word, case-insensitive', () => {
    expect(matchedRanges('Painting projects', 'PAINT pro')).toEqual([
      [0, 5],
      [9, 12],
    ]);
    expect(matchedRanges('Repaint', 'paint')).toEqual([]);
    expect(matchedRanges('Anything', ' ')).toEqual([]);
  });
});

describe('moveSelection', () => {
  test('down and up, wrapping around; other keys (Home and End move in the text) are not its', () => {
    expect(moveSelection(0, 3, 'ArrowDown')).toBe(1);
    expect(moveSelection(2, 3, 'ArrowDown')).toBe(0);
    expect(moveSelection(0, 3, 'ArrowUp')).toBe(2);
    expect(moveSelection(1, 3, 'Home')).toBeNull();
    expect(moveSelection(1, 3, 'a')).toBeNull();
    expect(moveSelection(0, 0, 'ArrowDown')).toBeNull();
  });
});

describe('markedParts', () => {
  test('splits text into marked and plain parts, in order, ignoring overlaps and bad ranges', () => {
    expect(markedParts('Buy paint now', [[4, 9]])).toEqual([
      { text: 'Buy ', marked: false },
      { text: 'paint', marked: true },
      { text: ' now', marked: false },
    ]);
    expect(markedParts('abc', [])).toEqual([{ text: 'abc', marked: false }]);
    expect(
      markedParts('abcdef', [
        [2, 4],
        [0, 1],
        [3, 5],
        [9, 12],
      ]),
    ).toEqual([
      { text: 'a', marked: true },
      { text: 'b', marked: false },
      { text: 'cd', marked: true },
      { text: 'ef', marked: false },
    ]);
  });
});

describe('search translation keys', () => {
  test("every group's heading and empty line is translated", () => {
    const recent = { taskIds: [FENCE], commandIds: ['create:task'] };
    const views = [
      searchView('paint', hits, lists, [], [], commands, noRecent, false, task),
      searchView('settings', [], lists, [], [], commands, noRecent, false, task),
      searchView('house', [], [], lists, [], commands, noRecent, false, task),
      searchView('', [], lists, [], [], commands, recent, false, task),
      searchView('', [], lists, [], [], commands, recent, true, task),
    ];
    const keys = views.flatMap((view) =>
      view.groups.flatMap((group) => [
        group.labelKey,
        ...(group.emptyKey === null ? [] : [group.emptyKey]),
      ]),
    );
    const search = enUS.search as Record<string, unknown>;
    for (const key of new Set(keys)) {
      expect(search[key.replace(/^search\./, '')], key).toBeTypeOf('string');
    }
  });
});
