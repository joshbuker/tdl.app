import { describe, expect, test } from 'vitest';
import { replaceSelected } from './editable-text.ts';

// The rest reads and draws the page: e2e/title-details.test.ts.
describe('replaceSelected', () => {
  const caret = (at: number) => ({ anchor: at, focus: at });

  test('puts text at the caret, or in place of what is selected, whichever way it was selected', () => {
    expect(replaceSelected('Buy milk', caret(4), 'oat ')).toEqual({
      text: 'Buy oat milk',
      caret: 8,
    });
    for (const selected of [
      { anchor: 4, focus: 8 },
      { anchor: 8, focus: 4 },
    ]) {
      expect(replaceSelected('Buy milk now', selected, 'eggs')).toEqual({
        text: 'Buy eggs now',
        caret: 8,
      });
    }
  });

  test('moves what was dragged, before or after where it was', () => {
    const milk = { anchor: 4, focus: 9 };
    expect(replaceSelected('Buy milk now', milk, 'milk ', 0)).toEqual({
      text: 'milk Buy now',
      caret: 5,
    });
    expect(replaceSelected('Buy milk now', milk, 'milk ', 12)).toEqual({
      text: 'Buy nowmilk ',
      caret: 12,
    });
  });

  test('dropped on itself, it stays', () => {
    const milk = { anchor: 4, focus: 8 };
    expect(replaceSelected('Buy milk', milk, 'milk', 6)).toEqual({ text: 'Buy milk', caret: 6 });
  });
});
