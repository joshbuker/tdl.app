import { describe, expect, test } from 'vitest';
import enUS from '../i18n/en-US.json';
import { isAvailablePreset, PLACEHOLDERS, QUICK_FILTER_CHIPS } from './placeholders.ts';

const lists = new Map([['house-id', { title: 'House' }]]);

/** Looks up a dotted i18n key in the English messages. */
function message(key: string): unknown {
  return key
    .split('.')
    .reduce<unknown>(
      (node, part) =>
        typeof node === 'object' && node !== null
          ? (node as Record<string, unknown>)[part]
          : undefined,
      enUS,
    );
}

describe('PLACEHOLDERS', () => {
  // Adding or removing a placeholder shows up here; a v1 release has none left.
  test('lists every feature not built yet', () => {
    expect(Object.keys(PLACEHOLDERS)).toMatchInlineSnapshot(`
      [
        "today",
        "upcoming",
        "calendar",
        "tree",
        "graph",
        "search",
        "addTask",
        "savedFilters",
        "tags",
        "trash",
        "deleteList",
        "deleteTask",
        "showInGraph",
        "subtasks",
        "comments",
        "notifications",
        "quickFilters",
        "sort",
        "settings.account.profile",
        "settings.account.password",
        "settings.account.twoStep",
        "settings.account.delete",
        "settings.language",
        "settings.timeZone",
        "settings.notifications",
        "settings.tasks",
        "settings.shortcuts",
        "settings.integrations",
        "settings.importExport",
        "settings.server",
        "settings.admin",
      ]
    `);
  });

  test.each(Object.entries(PLACEHOLDERS))('%s has a label and the plan that builds it', (_, p) => {
    expect(message(p.labelKey)).toBeTypeOf('string');
    expect(p.plan).toMatch(/^\d+[a-z]?$/);
  });
});

describe('isAvailablePreset', () => {
  test('Today and Upcoming are placeholders, so not available', () => {
    expect(isAvailablePreset('today', lists)).toBe(false);
    expect(isAvailablePreset('upcoming', lists)).toBe(false);
  });

  test('Inbox, Shared with me and All tasks are', () => {
    expect(isAvailablePreset('inbox', lists)).toBe(true);
    expect(isAvailablePreset('shared', lists)).toBe(true);
    expect(isAvailablePreset('all', lists)).toBe(true);
  });

  test('a list is available while it is on the device', () => {
    expect(isAvailablePreset('list-house-id', lists)).toBe(true);
    expect(isAvailablePreset('list-gone-id', lists)).toBe(false);
  });
});

describe('QUICK_FILTER_CHIPS', () => {
  test("are the wireframe's, in order, ending with + Filter", () => {
    expect(QUICK_FILTER_CHIPS.map((chip) => chip.key)).toEqual([
      'list',
      'deadline',
      'priority',
      'nextUp',
      'more',
    ]);
    expect(QUICK_FILTER_CHIPS.at(-1)?.icon).toBe('add');
  });
});
