import { describe, expect, test } from 'vitest';
import enUS from '../i18n/en-US.json';
import { isAvailablePreset, PLACEHOLDERS, QUICK_FILTER_CHIPS } from './placeholders.ts';

const names = {
  lists: new Map([['house-id', { title: 'House', icon: '' }]]),
  tags: new Map([['phone-id', { title: 'Phone', icon: '' }]]),
};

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
        "calendar",
        "tree",
        "graph",
        "savedFilters",
        "showInGraph",
        "comments",
        "notifications",
        "quickFilters",
        "sort",
        "settings.account.profile",
        "settings.account.password",
        "settings.account.twoStep",
        "settings.account.delete",
        "settings.language",
        "settings.notifications",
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
  test('Inbox, Today, Upcoming, Shared with me and All tasks are', () => {
    expect(isAvailablePreset('today', names)).toBe(true);
    expect(isAvailablePreset('upcoming', names)).toBe(true);
    expect(isAvailablePreset('inbox', names)).toBe(true);
    expect(isAvailablePreset('shared', names)).toBe(true);
    expect(isAvailablePreset('all', names)).toBe(true);
  });

  test('a list is available while it is on the device', () => {
    expect(isAvailablePreset('list-house-id', names)).toBe(true);
    expect(isAvailablePreset('list-gone-id', names)).toBe(false);
  });

  test('a tag is available while it is on the device, not once deleted', () => {
    expect(isAvailablePreset('tag-phone-id', names)).toBe(true);
    expect(isAvailablePreset('tag-gone-id', names)).toBe(false);
    expect(isAvailablePreset('tag-house-id', names)).toBe(false);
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
