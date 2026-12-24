import { describe, expect, test } from 'vitest';
import { validateField } from '../src/fields.ts';

describe('validateField', () => {
  test('normalizes titles', () => {
    expect(validateField('task', 'title', '  Buy milk ')).toEqual({ ok: true, value: 'Buy milk' });
    expect(validateField('list', 'title', ' Home ')).toEqual({ ok: true, value: 'Home' });
  });

  test('rejects blank and non-string titles', () => {
    expect(validateField('task', 'title', ' ')).toEqual({ ok: false, errors: [{ field: 'title', code: 'required' }] });
    expect(validateField('list', 'title', 5)).toEqual({ ok: false, errors: [{ field: 'title', code: 'required' }] });
  });

  test('completedAt is null or an ISO UTC instant', () => {
    expect(validateField('task', 'completedAt', '2026-11-11T10:00:00Z').ok).toBe(true);
    expect(validateField('task', 'completedAt', '2026-11-11T10:00:00.123Z').ok).toBe(true);
    expect(validateField('task', 'completedAt', null)).toEqual({ ok: true, value: null });
    expect(validateField('task', 'completedAt', 'yesterday')).toEqual({
      ok: false,
      errors: [{ field: 'completedAt', code: 'invalid' }],
    });
    expect(validateField('task', 'completedAt', '2026-02-31T10:00:00Z').ok).toBe(false);
  });

  test('schedule, deadline and prioritizeDate take a date, a date-time or null', () => {
    for (const field of ['schedule', 'deadline', 'prioritizeDate']) {
      expect(validateField('task', field, '2026-11-17')).toEqual({ ok: true, value: '2026-11-17' });
      expect(validateField('task', field, '2026-11-19T15:00+09:00[Asia/Tokyo]')).toEqual({ ok: true, value: '2026-11-19T15:00+09:00[Asia/Tokyo]' });
      expect(validateField('task', field, null)).toEqual({ ok: true, value: null });
      expect(validateField('task', field, '09:00')).toEqual({ ok: false, errors: [{ field, code: 'invalid' }] });
      expect(validateField('task', field, 'tomorrow')).toEqual({ ok: false, errors: [{ field, code: 'invalid' }] });
      expect(validateField('task', field, 5)).toEqual({ ok: false, errors: [{ field, code: 'invalid' }] });
    }
  });

  test('duration is a single-unit ISO 8601 duration or null', () => {
    for (const good of ['PT15M', 'PT2H', 'P2D']) expect(validateField('task', 'duration', good)).toEqual({ ok: true, value: good });
    expect(validateField('task', 'duration', null)).toEqual({ ok: true, value: null });
    expect(validateField('task', 'duration', 'P1DT2H')).toEqual({ ok: false, errors: [{ field: 'duration', code: 'invalid' }] });
    expect(validateField('task', 'duration', 15)).toEqual({ ok: false, errors: [{ field: 'duration', code: 'invalid' }] });
  });

  test('notes and reason are strings', () => {
    expect(validateField('task', 'notes', 'x')).toEqual({ ok: true, value: 'x' });
    expect(validateField('link', 'reason', 3)).toEqual({ ok: false, errors: [{ field: 'reason', code: 'invalid' }] });
  });

  test('link kind is hard or soft', () => {
    expect(validateField('link', 'kind', 'soft')).toEqual({ ok: true, value: 'soft' });
    expect(validateField('link', 'kind', 'strong')).toEqual({ ok: false, errors: [{ field: 'kind', code: 'invalid' }] });
  });

  test('editorsCanShare is a boolean', () => {
    expect(validateField('list', 'editorsCanShare', true)).toEqual({ ok: true, value: true });
    expect(validateField('list', 'editorsCanShare', 'yes')).toEqual({
      ok: false,
      errors: [{ field: 'editorsCanShare', code: 'invalid' }],
    });
  });

  test('unknown fields are rejected', () => {
    expect(validateField('task', 'colour', 'x')).toEqual({ ok: false, errors: [{ field: 'colour', code: 'unknown-field' }] });
    expect(validateField('list', 'notes', 'x').ok).toBe(false);
  });
});

describe('validateField limits', () => {
  const tooLong = (field: string) => ({ ok: false, errors: [{ field, code: 'too-long' }] });

  test('titles', () => {
    for (const type of ['task', 'list'] as const) {
      expect(validateField(type, 'title', 'x'.repeat(501))).toEqual(tooLong('title'));
      expect(validateField(type, 'title', 'x'.repeat(500)).ok).toBe(true);
      expect(validateField(type, 'title', '😀'.repeat(500)).ok).toBe(true);
      expect(validateField(type, 'title', '  ' + 'x'.repeat(500) + '  ').ok).toBe(true);
    }
  });

  test('notes and link reasons', () => {
    expect(validateField('task', 'notes', 'n'.repeat(100_001))).toEqual(tooLong('notes'));
    expect(validateField('task', 'notes', 'n'.repeat(100_000)).ok).toBe(true);
    expect(validateField('link', 'reason', 'n'.repeat(100_001))).toEqual(tooLong('reason'));
    expect(validateField('link', 'reason', 'n'.repeat(100_000)).ok).toBe(true);
  });

  test('list colour is a hex code, stored in lower case', () => {
    expect(validateField('list', 'color', '#ABC')).toEqual({ ok: true, value: '#abc' });
    expect(validateField('list', 'color', '#A1B2C3')).toEqual({ ok: true, value: '#a1b2c3' });
    for (const bad of ['red', '#abcd', 'abc', '#ggg', '', 5]) {
      expect(validateField('list', 'color', bad)).toEqual({ ok: false, errors: [{ field: 'color', code: 'invalid' }] });
    }
  });

  test('list icon is one of the offered icons', () => {
    expect(validateField('list', 'icon', 'home')).toEqual({ ok: true, value: 'home' });
    expect(validateField('list', 'icon', 'not-an-icon')).toEqual({ ok: false, errors: [{ field: 'icon', code: 'invalid' }] });
    expect(validateField('list', 'icon', '')).toEqual({ ok: false, errors: [{ field: 'icon', code: 'invalid' }] });
  });
});
