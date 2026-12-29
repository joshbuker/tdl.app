import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  canonicalTimeZone,
  dateValueText,
  dayOfInstant,
  deviceTimeZone,
  durationMs,
  endOfDay,
  isTimeZone,
  parseDateValue,
  parseDuration,
  todayIn,
} from '../src/index.ts';

const instant = (text: string) => Temporal.Instant.from(text);

describe('dayOfInstant', () => {
  test('gives the day in the zone, and null for what Temporal cannot read', () => {
    expect(dayOfInstant('2026-11-18T15:30:00.123456789Z', 'Asia/Tokyo')?.toString()).toBe('2026-11-19');
    for (const text of ['2026-11-18T15:30:00.1234567890Z', 'yesterday', '']) expect(dayOfInstant(text, 'Asia/Tokyo')).toBeNull();
  });
});

describe('parseDateValue', () => {
  test('parses a calendar date', () => {
    const value = parseDateValue('2026-11-19');
    expect(value?.kind).toBe('date');
    expect(value?.kind === 'date' && value.date.toString()).toBe('2026-11-19');
  });

  test('parses a date-time with its zone', () => {
    const value = parseDateValue('2026-11-19T15:00+09:00[Asia/Tokyo]');
    expect(value?.kind).toBe('dateTime');
    expect(value?.kind === 'dateTime' && value.at.epochMilliseconds).toBe(
      Date.UTC(2026, 10, 19, 6),
    );
  });

  test('refuses other forms', () => {
    for (const text of [
      '2026-11-19T15:00Z',
      '2026-11-19T15:00+09:00',
      '2026-11-19T15:00:30+09:00[Asia/Tokyo]',
      '2026-02-30',
      '15:00',
      '2026-11-19T15:00+09:00[+09:00]',
      '2026-11-19T15:00+09:00[+0900]',
      '',
    ]) {
      expect(parseDateValue(text), text).toBeNull();
    }
  });

  test('trusts the stored offset', () => {
    const value = parseDateValue('2026-11-19T15:00+10:00[Asia/Tokyo]');
    expect(value?.kind === 'dateTime' && value.at.toInstant().toString()).toBe(
      '2026-11-19T05:00:00Z',
    );
  });

  test("a zone this device doesn't know falls back to its offset", () => {
    const text = '2026-11-19T15:00+05:00[Mars/Olympus]';
    const value = parseDateValue(text);
    expect(value?.kind).toBe('dateTime');
    expect(value?.kind === 'dateTime' && value.at.toInstant().toString()).toBe(
      '2026-11-19T10:00:00Z',
    );
    expect(value && dateValueText(value)).toBe(text);
    expect(parseDateValue('2026-11-19T15:00+05:00[not a zone!]')).toBeNull();
  });

  test('round-trips text', () => {
    for (const text of ['2026-11-19', '2026-11-19T15:00+09:00[Asia/Tokyo]']) {
      const value = parseDateValue(text);
      expect(value && dateValueText(value)).toBe(text);
    }
  });
});

describe('parseDuration', () => {
  test('parses durations in the unit entered', () => {
    expect(parseDuration('PT15M')?.toString()).toBe('PT15M');
    expect(parseDuration('PT2H')?.toString()).toBe('PT2H');
    const days = parseDuration('P2D');
    expect(days?.toString()).toBe('P2D');
    expect(days && durationMs(days)).toBe(172_800_000);
    for (const text of ['PT0M', 'P1DT2H', 'PT1.5H', '-PT1H', 'P367D', 'P1W', 'PT9007199254740991H', 'PT99999999999999999999M']) {
      expect(parseDuration(text), text).toBeNull();
    }
  });
});

describe('days and zones', () => {
  test('today follows the zone', () => {
    expect(todayIn('Asia/Tokyo', instant('2026-11-16T14:30:00Z')).toString()).toBe('2026-11-16');
    expect(todayIn('Asia/Tokyo', instant('2026-11-16T15:00:00Z')).toString()).toBe('2026-11-17');
  });

  test('end of day across daylight saving', () => {
    const end = (date: string) =>
      endOfDay(Temporal.PlainDate.from(date), 'America/New_York').toString();
    expect(end('2026-03-07')).toBe('2026-03-08T05:00:00Z');
    expect(end('2026-03-08')).toBe('2026-03-09T04:00:00Z');
  });

  test('valid zones', () => {
    expect(isTimeZone('Europe/Paris')).toBe(true);
    expect(isTimeZone('UTC')).toBe(true);
    for (const id of ['Mars/Olympus', '+09:00', '+0900', '+09', '-05', '', 42]) expect(isTimeZone(id), String(id)).toBe(false);
    expect(isTimeZone('Etc/GMT+9')).toBe(true);
    expect(canonicalTimeZone('asia/tokyo')).toBe('Asia/Tokyo');
  });

  describe('deviceTimeZone', () => {
    afterEach(() => vi.restoreAllMocks());

    test('falls back to UTC', () => {
      vi.spyOn(Temporal.Now, 'timeZoneId').mockImplementation(() => {
        throw new Error('no zone');
      });
      expect(deviceTimeZone()).toBe('UTC');
    });
  });
});
