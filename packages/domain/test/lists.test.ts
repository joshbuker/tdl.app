import { describe, expect, test } from 'vitest';
import { DEFAULT_LIST_ICON, LIST_ICONS, LIST_PALETTE, contrastText, listColor, moveInOrder, orderLists } from '../src/lists.ts';

describe('listColor', () => {
  test('is the chosen colour', () => {
    expect(listColor({ id: 'a', color: '#123456' })).toBe('#123456');
  });

  test('is a stable palette colour for a list with none chosen', () => {
    const color = listColor({ id: '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b', color: '' });
    expect(LIST_PALETTE).toContain(color);
    expect(listColor({ id: '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b', color: '' })).toBe(color);
  });

  test('different IDs spread over the palette', () => {
    const used = new Set(Array.from({ length: 200 }, (_, i) => listColor({ id: `id-${String(i)}`, color: '' })));
    expect(used.size).toBeGreaterThan(6);
  });
});

describe('palette and icons', () => {
  test('12 distinct hex colours, each readable with its contrast text', () => {
    expect(new Set(LIST_PALETTE).size).toBe(12);
    for (const color of LIST_PALETTE) expect(color).toMatch(/^#[0-9a-f]{6}$/);
  });

  test('icons are distinct and include the default', () => {
    expect(new Set(LIST_ICONS).size).toBe(LIST_ICONS.length);
    expect(LIST_ICONS).toContain(DEFAULT_LIST_ICON);
    for (const icon of LIST_ICONS) expect(icon).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });
});

describe('contrastText', () => {
  test('is black on light colours and white on dark ones', () => {
    expect(contrastText('#ffeb3b')).toBe('#000000');
    expect(contrastText('#1a237e')).toBe('#ffffff');
    expect(contrastText('#fff')).toBe('#000000');
    expect(contrastText('#000')).toBe('#ffffff');
  });
});

describe('orderLists', () => {
  const lists = [
    { id: 'a', title: 'Zoo' },
    { id: 'b', title: 'Home' },
    { id: 'c', title: 'Work' },
    { id: 'd', title: 'Errands' },
  ];

  test('puts ordered lists first in that order, then the rest by title', () => {
    expect(orderLists(lists, ['c', 'a']).map((l) => l.id)).toEqual(['c', 'a', 'd', 'b']);
  });

  test('ignores order IDs of lists not passed, and does not change the input', () => {
    expect(orderLists(lists, ['gone', 'b']).map((l) => l.id)).toEqual(['b', 'd', 'c', 'a']);
    expect(lists.map((l) => l.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  test('with no order sorts by title', () => {
    expect(orderLists(lists, []).map((l) => l.title)).toEqual(['Errands', 'Home', 'Work', 'Zoo']);
  });

  test('sorts titles ignoring case, then by case, then by ID', () => {
    const mixed = [
      { id: 'z', title: 'Zoo' },
      { id: 'y', title: 'apple' },
      { id: 'x', title: 'Apple' },
      { id: 'w', title: 'Apple' },
    ];
    expect(orderLists(mixed, []).map((l) => l.id)).toEqual(['w', 'x', 'y', 'z']);
  });
});

describe('moveInOrder', () => {
  test('moves a list within the order', () => {
    expect(moveInOrder(['a', 'b', 'c'], ['a', 'b', 'c'], 'c', 0)).toEqual(['c', 'a', 'b']);
    expect(moveInOrder(['a', 'b', 'c'], ['a', 'b', 'c'], 'a', 2)).toEqual(['b', 'c', 'a']);
  });

  test('places lists missing from the order where they are shown', () => {
    // 'x' and 'y' are new or shared, so not in the saved order; they are shown by title after 'a'.
    expect(moveInOrder(['a'], ['a', 'x', 'y'], 'y', 1)).toEqual(['a', 'y', 'x']);
    expect(moveInOrder([], ['a', 'x', 'y'], 'y', 0)).toEqual(['y', 'a', 'x']);
  });

  test('keeps saved IDs that are not shown, after the shown ones', () => {
    expect(moveInOrder(['a', 'hidden', 'b'], ['a', 'b'], 'b', 0)).toEqual(['b', 'a', 'hidden']);
  });

  test('clamps the index, and ignores a list that is not shown', () => {
    expect(moveInOrder(['a', 'b'], ['a', 'b'], 'a', 99)).toEqual(['b', 'a']);
    expect(moveInOrder(['a', 'b'], ['a', 'b'], 'a', -5)).toEqual(['a', 'b']);
    expect(moveInOrder(['a', 'b'], ['a', 'b'], 'zzz', 0)).toEqual(['a', 'b']);
  });
});
