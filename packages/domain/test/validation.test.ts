import { describe, expect, test } from 'vitest';
import { validateField } from '../src/fields.ts';
import { validateSetting } from '../src/settings.ts';
import { MAX_TEXT_LENGTH, MAX_TITLE_LENGTH, isStorable, storableText, validateListInput, validateTaskInput } from '../src/validation.ts';

describe('validateTaskInput', () => {
  test('trims the title and defaults notes to empty', () => {
    expect(validateTaskInput({ title: '  Buy milk  ' })).toEqual({
      ok: true,
      value: { title: 'Buy milk', notes: '' },
    });
  });

  test('a title of only whitespace is required', () => {
    expect(validateTaskInput({ title: '  \t\n ' })).toEqual({
      ok: false,
      errors: [{ field: 'title', code: 'required' }],
    });
  });

  test('a title of only non-breaking and other Unicode spaces is required', () => {
    expect(validateTaskInput({ title: '  　' })).toEqual({
      ok: false,
      errors: [{ field: 'title', code: 'required' }],
    });
  });

  test('inner whitespace in the title is kept', () => {
    const result = validateTaskInput({ title: 'Buy  oat\tmilk' });
    expect(result).toEqual({ ok: true, value: { title: 'Buy  oat\tmilk', notes: '' } });
  });

  test('notes are kept verbatim', () => {
    const result = validateTaskInput({ title: 'Buy milk', notes: '  two litres\n' });
    expect(result).toEqual({ ok: true, value: { title: 'Buy milk', notes: '  two litres\n' } });
  });
});

describe('validateListInput', () => {
  test('an empty title is required', () => {
    expect(validateListInput({ title: '' })).toEqual({
      ok: false,
      errors: [{ field: 'title', code: 'required' }],
    });
  });

  test('trims the title', () => {
    expect(validateListInput({ title: ' House ' })).toEqual({ ok: true, value: { title: 'House' } });
  });
});

describe('field limits', () => {
  const tooLong = { ok: false, errors: [{ field: 'title', code: 'too-long' }] };

  test('the limits', () => {
    expect(MAX_TITLE_LENGTH).toBe(500);
    expect(MAX_TEXT_LENGTH).toBe(100_000);
  });

  test('a 501 code point title is too long, 500 is ok', () => {
    expect(validateTaskInput({ title: 'x'.repeat(501) })).toEqual(tooLong);
    expect(validateListInput({ title: 'x'.repeat(501) })).toEqual(tooLong);
    expect(validateTaskInput({ title: 'x'.repeat(500) }).ok).toBe(true);
    expect(validateListInput({ title: 'x'.repeat(500) }).ok).toBe(true);
  });

  test('500 emoji (1,000 UTF-16 units) is ok, 501 is too long', () => {
    expect(validateTaskInput({ title: '😀'.repeat(500) }).ok).toBe(true);
    expect(validateTaskInput({ title: '😀'.repeat(501) })).toEqual(tooLong);
  });

  test('the title is trimmed before counting', () => {
    expect(validateTaskInput({ title: '  ' + 'x'.repeat(500) + '  ' }).ok).toBe(true);
    expect(validateListInput({ title: '  ' + 'x'.repeat(500) + '  ' }).ok).toBe(true);
  });

  test('notes of 100,001 code points are too long, 100,000 is ok', () => {
    expect(validateTaskInput({ title: 'a', notes: 'n'.repeat(100_001) })).toEqual({
      ok: false,
      errors: [{ field: 'notes', code: 'too-long' }],
    });
    expect(validateTaskInput({ title: 'a', notes: 'n'.repeat(100_000) }).ok).toBe(true);
  });
});

describe('text that cannot be stored', () => {
  const NUL = '\u0000';
  const HALF = '\ud83d';

  test('NUL characters and halves of surrogate pairs are removed; everything else is kept', () => {
    expect(storableText(`a${NUL}b${HALF}c\udc00d`)).toBe('abcd');
    // Whole pairs, tabs, line breaks, joiners and other controls stay.
    const kept = 'Paint 🎨 👩‍👩‍👧\tand\r\nmore\u0001\u00a0\ufffd';
    expect(storableText(kept)).toBe(kept);
  });

  test('it is removed from every title and text, as spaces around a title are', () => {
    const bad = ` Buy${NUL} milk${HALF} `;
    expect(validateTaskInput({ title: bad, notes: `a${NUL}\nb` })).toEqual({ ok: true, value: { title: 'Buy milk', notes: 'a\nb' } });
    expect(validateListInput({ title: bad })).toEqual({ ok: true, value: { title: 'Buy milk' } });
    for (const type of ['list', 'task', 'subtask', 'tag'] as const) {
      expect(validateField(type, 'title', bad)).toEqual({ ok: true, value: 'Buy milk' });
    }
    expect(validateField('task', 'notes', `a${NUL}\nb`)).toEqual({ ok: true, value: 'a\nb' });
    expect(validateField('link', 'reason', `a${HALF}b`)).toEqual({ ok: true, value: 'ab' });
    const filter = { match: 'all', items: [{ field: 'title', op: 'contains', text: bad }] };
    expect(validateSetting('preset.all.filterAdvanced', filter)).toEqual({
      ok: true,
      value: { match: 'all', items: [{ field: 'title', op: 'contains', text: 'Buy milk' }] },
    });
  });

  test('a title of nothing else is required', () => {
    expect(validateListInput({ title: ` ${NUL} ${HALF}` })).toEqual({ ok: false, errors: [{ field: 'title', code: 'required' }] });
  });

  test('is found anywhere in a value, keys included', () => {
    expect(isStorable({ a: ['x', { b: 'Paint 🎨' }], n: 1, no: null, yes: true })).toBe(true);
    expect(isStorable({ a: ['x', { b: NUL }] })).toBe(false);
    expect(isStorable({ [`a${HALF}`]: 1 })).toBe(false);
  });
});
