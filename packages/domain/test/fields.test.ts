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
    // As many digits as Temporal reads, which every page does.
    expect(validateField('task', 'completedAt', '2026-11-11T10:00:00.123456789Z').ok).toBe(true);
    expect(validateField('task', 'completedAt', '2026-11-11T10:00:00.1234567890Z').ok).toBe(false);
    expect(validateField('task', 'outcome', { result: 'completed', occurrence: null, at: '2026-11-11T10:00:00.1234567890Z' }).ok).toBe(false);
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

describe('validateField, recurring tasks', () => {
  const invalid = (field: string) => ({ ok: false, errors: [{ field, code: 'invalid' }] });
  const daily = { kind: 'fixed', unit: 'day', every: 1, anchor: '2026-12-24' };
  const rules = [
    daily,
    { ...daily, every: 999, time: '09:00' },
    { kind: 'fixed', unit: 'week', every: 2, weekdays: ['mon', 'thu'], anchor: '2026-12-28' },
    { kind: 'fixed', unit: 'month', every: 1, on: { day: 31 }, anchor: '2027-01-31' },
    { kind: 'fixed', unit: 'month', every: 1, on: { last: true }, anchor: '2026-11-30' },
    { kind: 'fixed', unit: 'month', every: 1, on: { nth: 2, weekday: 'tue' }, anchor: '2026-12-08' },
    { kind: 'fixed', unit: 'month', every: 1, on: { nth: -1, weekday: 'fri' }, anchor: '2026-11-27' },
    { kind: 'fixed', unit: 'year', every: 1, month: 2, day: 29, anchor: '2024-02-29' },
    { kind: 'afterCompletion', unit: 'week', every: 4, time: '10:00' },
    { kind: 'afterCompletion', unit: 'month', every: 1 },
  ];

  test('recurrence accepts each rule shape and null', () => {
    for (const rule of rules) expect(validateField('task', 'recurrence', rule)).toEqual({ ok: true, value: rule });
    expect(validateField('task', 'recurrence', null)).toEqual({ ok: true, value: null });
  });

  test('recurrence rejects rules out of range or of an unknown shape', () => {
    const bad = [
      { ...daily, every: 0 },
      { ...daily, every: 1.5 },
      { ...daily, every: 1000 },
      { ...daily, time: '25:00' },
      { ...daily, time: '9:00' },
      { ...daily, anchor: '2026-02-30' },
      { ...daily, kind: 'sometimes' },
      { kind: 'fixed', unit: 'week', every: 1, weekdays: [], anchor: '2026-12-28' },
      { kind: 'fixed', unit: 'week', every: 1, weekdays: ['mon', 'mon'], anchor: '2026-12-28' },
      { kind: 'fixed', unit: 'week', every: 1, weekdays: ['monday'], anchor: '2026-12-28' },
      { kind: 'fixed', unit: 'month', every: 1, on: { day: 32 }, anchor: '2027-01-31' },
      { kind: 'fixed', unit: 'month', every: 1, on: { nth: 5, weekday: 'tue' }, anchor: '2027-01-31' },
      { kind: 'fixed', unit: 'year', every: 1, month: 2, day: 30, anchor: '2024-02-29' },
      { kind: 'afterCompletion', unit: 'hour', every: 1 },
      'every day',
      5,
    ];
    for (const rule of bad) expect(validateField('task', 'recurrence', rule)).toEqual(invalid('recurrence'));
  });

  test('occurrence takes what schedule takes, or null', () => {
    expect(validateField('task', 'occurrence', null)).toEqual({ ok: true, value: null });
    expect(validateField('task', 'occurrence', '2026-12-28')).toEqual({ ok: true, value: '2026-12-28' });
    expect(validateField('task', 'occurrence', '2026-12-28T09:00+01:00[Europe/Paris]')).toEqual({ ok: true, value: '2026-12-28T09:00+01:00[Europe/Paris]' });
    expect(validateField('task', 'occurrence', 'monday')).toEqual(invalid('occurrence'));
  });

  test('convertedTo is the ID of the task a subtask became', () => {
    const id = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b';
    expect(validateField('subtask', 'convertedTo', id)).toEqual({ ok: true, value: id });
    for (const bad of [null, '', 'paint', 5]) expect(validateField('subtask', 'convertedTo', bad)).toEqual(invalid('convertedTo'));
    expect(validateField('task', 'convertedTo', id)).toEqual({ ok: false, errors: [{ field: 'convertedTo', code: 'unknown-field' }] });
  });

  test('outcome is a result for an occurrence at an instant, or null', () => {
    for (const outcome of [
      { result: 'completed', occurrence: '2026-12-21', at: '2026-12-23T10:00:00Z' },
      { result: 'skipped', occurrence: '2026-12-28T09:00+01:00[Europe/Paris]', at: '2026-12-28T08:00:00Z' },
      { result: 'completedForever', occurrence: null, at: '2026-12-28T08:00:00Z' },
    ]) {
      expect(validateField('task', 'outcome', outcome)).toEqual({ ok: true, value: outcome });
    }
    expect(validateField('task', 'outcome', null)).toEqual({ ok: true, value: null });
    for (const bad of [
      { result: 'done', occurrence: null, at: '2026-12-28T08:00:00Z' },
      { result: 'completed', occurrence: 'monday', at: '2026-12-28T08:00:00Z' },
      { result: 'completed', occurrence: null, at: 'now' },
      'completed',
    ]) {
      expect(validateField('task', 'outcome', bad)).toEqual(invalid('outcome'));
    }
  });
});
