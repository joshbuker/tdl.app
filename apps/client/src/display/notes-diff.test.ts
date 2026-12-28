import { describe, expect, test } from 'vitest';
import { notesCopy, notesDiff, visibleText, type NotesDiff } from './notes-diff.ts';

const parts = (diff: NotesDiff) => {
  if (diff.kind !== 'words') throw new Error('compared as a whole');
  return diff.parts;
};
const compared = (before: string, after: string) => parts(notesDiff(before, after, Infinity));
/** "kept [-removed-]{+added+}". */
const marked = (before: string, after: string): string =>
  compared(before, after)
    .map(({ kind, text }) =>
      kind === 'same' ? text : kind === 'removed' ? `[-${text}-]` : `{+${text}+}`,
    )
    .join('');
const without = (kind: 'added' | 'removed', before: string, after: string): string =>
  compared(before, after)
    .filter((part) => part.kind !== kind)
    .map((part) => part.text)
    .join('');

describe('notesDiff', () => {
  test("marks the words that changed, a changed phrase as one (the wireframe's example)", () => {
    expect(
      marked(
        'Two coats. Use the grey from last time. Check the forecast.',
        'Two coats. Use the green in the shed. Check the forecast.',
      ),
    ).toBe('Two coats. Use the [-grey from last time-]{+green in the shed+}. Check the forecast.');
  });

  test('words only added, or only removed, are marked alone', () => {
    expect(marked('Two coats', 'Two thin coats')).toBe('Two {+thin +}coats');
    expect(marked('Two thin coats', 'Two coats')).toBe('Two [-thin -]coats');
  });

  test.each([
    ['a space', 'Two  coats', 'Two coats'],
    ['a line break', 'Two coats', 'Two\ncoats'],
    ['a blank line', 'One\nTwo', 'One\n\nTwo'],
    ['an indent', '- One\n- Two', '- One\n  - Two'],
    ['a space at the end', 'Two coats', 'Two coats '],
    ['a kind of line break', 'One\r\nTwo', 'One\nTwo'],
  ])('a change of only %s is shown (Review Focus 5)', (_, before, after) => {
    expect(compared(before, after).some((part) => part.kind !== 'same')).toBe(true);
  });

  test('with no old text, all of it is added; with no new text, all is removed', () => {
    const text = 'Two coats.\nCheck the forecast.';
    expect(compared('', text)).toEqual([{ kind: 'added', text }]);
    expect(compared(text, '')).toEqual([{ kind: 'removed', text }]);
    expect(compared('', '')).toEqual([]);
  });

  test('the same text has nothing marked', () => {
    expect(compared('Two coats', 'Two coats')).toEqual([{ kind: 'same', text: 'Two coats' }]);
  });

  test('the unmarked and removed parts are the old text, the unmarked and added the new', () => {
    const pieces = [
      'a',
      'B',
      'été',
      '7',
      ' ',
      '  ',
      '\t',
      '\n',
      '\r\n',
      '\r',
      '.',
      '—',
      '🙂',
      '漢',
      '\u00a0',
      '\ud800',
    ];
    // A fixed seed, so a failure can be repeated.
    let seed = 1;
    const random = (below: number): number => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed % below;
    };
    const text = (): string[] =>
      Array.from({ length: random(14) }, () => pieces[random(pieces.length)] ?? '');
    for (let run = 0; run < 3000; run += 1) {
      const old = text();
      // Half of the time an edit of the old text, else another text.
      const edited = [...old];
      if (run % 2 === 0) edited.splice(random(old.length + 1), random(4), ...text().slice(0, 3));
      const [before, after] = [old.join(''), (run % 2 === 0 ? edited : text()).join('')];
      expect(without('added', before, after), JSON.stringify([before, after])).toBe(before);
      expect(without('removed', before, after), JSON.stringify([before, after])).toBe(after);
    }
  });

  test('two unrelated texts of 100,000 characters return within a second, whole (Review Focus 5)', () => {
    const words = (from: number): string => {
      let text = '';
      for (let n = from; text.length < 100_000; n += 2) text += `${n.toString(36)} `;
      return text.slice(0, 100_000);
    };
    const start = performance.now();
    expect(notesDiff(words(1000), words(1001))).toEqual({ kind: 'whole' });
    expect(performance.now() - start).toBeLessThan(1000);
  });

  test('100,000 characters with one word changed are compared by words', () => {
    const text = 'Two coats of green paint. '.repeat(4000);
    const changed = `${text.slice(0, 52_000)}One ${text.slice(52_004)}`;
    const diff = parts(notesDiff(text, changed, Infinity));
    expect(diff.filter((part) => part.kind !== 'same')).toEqual([
      { kind: 'removed', text: 'Two' },
      { kind: 'added', text: 'One' },
    ]);
  });
});

describe('visibleText', () => {
  test('a changed part that is only line breaks shows them, as they have no width', () => {
    expect(visibleText({ kind: 'added', text: '\n\n' })).toBe('↵\n↵\n');
    expect(visibleText({ kind: 'removed', text: ' \r\n' })).toBe(' ↵\n');
  });

  test('other parts show as they are', () => {
    expect(visibleText({ kind: 'same', text: '\n' })).toBe('\n');
    expect(visibleText({ kind: 'added', text: 'One\nTwo' })).toBe('One\nTwo');
    expect(visibleText({ kind: 'added', text: '  ' })).toBe('  ');
  });
});

describe('notesCopy', () => {
  test('copies the old text, or on an overridden entry the text that lost', () => {
    expect(notesCopy({ before: 'Old', after: 'New', lost: false })).toEqual({
      labelKey: 'activity.copyOld',
      text: 'Old',
    });
    expect(notesCopy({ before: 'Old', after: 'New', lost: true })).toEqual({
      labelKey: 'activity.copyVersion',
      text: 'New',
    });
  });

  test('offers nothing when there is no such text', () => {
    expect(notesCopy({ before: '', after: 'New', lost: false })).toBeNull();
    expect(notesCopy({ before: null, after: 'New', lost: false })).toBeNull();
    expect(notesCopy({ before: 'Old', after: '', lost: true })).toBeNull();
  });
});
