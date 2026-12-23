import { describe, expect, test } from 'vitest';
import { focusAfterRemoval } from './row-focus.ts';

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
