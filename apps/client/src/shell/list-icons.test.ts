import { DEFAULT_LIST_ICON, DEFAULT_TAG_ICON, LIST_ICONS } from '@tdl/domain';
import { describe, expect, test } from 'vitest';
import { iconLabel, listIcon, tagIcon } from './list-icons.ts';

describe('listIcon', () => {
  test('every list icon has its own drawing', () => {
    const drawings = LIST_ICONS.map(listIcon);
    for (const drawing of drawings) expect(drawing).toMatch(/^M/);
    expect(new Set(drawings).size).toBe(LIST_ICONS.length);
  });

  test('no icon chosen, or one no longer in the set, is the default', () => {
    expect(listIcon('')).toBe(listIcon(DEFAULT_LIST_ICON));
    expect(listIcon('rocket')).toBe(listIcon(DEFAULT_LIST_ICON));
  });
});

describe('tagIcon', () => {
  test("draws the same set, and the tag icon when none is chosen or it isn't in the set", () => {
    expect(tagIcon('home')).toBe(listIcon('home'));
    expect(tagIcon('')).toBe(listIcon(DEFAULT_TAG_ICON));
    expect(tagIcon('rocket')).toBe(listIcon(DEFAULT_TAG_ICON));
  });
});

describe('iconLabel', () => {
  test('names an icon in words', () => {
    expect(iconLabel('heart-pulse')).toBe('heart pulse');
    expect(iconLabel('home')).toBe('home');
  });
});
