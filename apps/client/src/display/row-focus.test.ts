import { describe, expect, test } from 'vitest';
import { focusAfterGroupRemoval, focusAfterRemoval, type RowGroup } from './row-focus.ts';

describe('focusAfterRemoval', () => {
  test('the next row still shown', () => {
    expect(focusAfterRemoval(['a', 'b', 'c', 'd'], ['a', 'd'], 'b')).toBe('d');
  });

  test('the previous row, when it was the last', () => {
    expect(focusAfterRemoval(['a', 'b', 'c'], ['a', 'b'], 'c')).toBe('b');
  });

  test('null when no row is left, or the row was never shown', () => {
    expect(focusAfterRemoval(['a'], [], 'a')).toBeNull();
    expect(focusAfterRemoval(['a'], ['a'], 'x')).toBeNull();
  });
});

describe('focusAfterGroupRemoval', () => {
  /** Days by their rows, "1: a b". */
  const days = (...lines: string[]): RowGroup[] =>
    lines.map((line) => {
      const [key = '', ids = ''] = line.split(': ');
      return { key, ids: ids.split(' ') };
    });
  const before = days('1: a b', '2: c', '3: d e');

  test("the next list's first row, or the last row of the one before", () => {
    expect(focusAfterGroupRemoval(before, days('1: a b', '3: d e'), 'c')).toBe('d');
    expect(focusAfterGroupRemoval(days('1: a b', '2: c'), days('1: a b'), 'c')).toBe('b');
  });

  test('a row that moved to another list: still the one after it, or itself when it is alone', () => {
    expect(focusAfterGroupRemoval(before, days('1: a b', '3: c d e'), 'c')).toBe('d');
    expect(focusAfterGroupRemoval(days('2: c'), days('3: c'), 'c')).toBe('c');
  });

  test('null while its list is there, which moves focus itself, and when no row is left', () => {
    expect(focusAfterGroupRemoval(before, days('1: a', '2: c', '3: d e'), 'b')).toBeNull();
    expect(focusAfterGroupRemoval(before, before, 'c')).toBeNull();
    expect(focusAfterGroupRemoval(days('2: c'), [], 'c')).toBeNull();
    expect(focusAfterGroupRemoval(before, days('1: a b'), 'x')).toBeNull();
  });
});
