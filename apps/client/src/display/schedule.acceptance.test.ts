import { parseDateValue } from '@tdl/domain';
import { describe, expect, test } from 'vitest';
import enUS from '../i18n/en-US.json';
import { relativeDay, scheduleText, type DateTextOptions, type Text } from './date-text.ts';

/** Resolves a key from en-US.json the way vue-i18n would. */
function render(text: Text | null): string {
  if (text === null) return '';
  if ('text' in text) return text.text;
  let message: unknown = enUS;
  for (const part of text.key.split('.')) message = (message as Record<string, unknown>)[part];
  return (message as string).replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = text.params?.[name];
    return typeof value === 'object' ? render(value) : (value ?? '');
  });
}

describe('Schedule', () => {
  test('Near dates read relatively', () => {
    // Given today is Monday 2026-11-16
    const today = Temporal.PlainDate.from('2026-11-16');
    const gb: DateTextOptions = {
      locale: 'en-GB',
      timeZone: 'Europe/London',
      hour12: false,
      today,
    };
    // And "Call plumber" is scheduled for 2026-11-17, "Dentist" for 2026-11-19, and
    // "Renew passport" for 2026-12-03
    const shown = ['2026-11-17', '2026-11-19', '2026-12-03'].map((date) =>
      render(relativeDay(Temporal.PlainDate.from(date), gb)),
    );
    // Then they show "Tomorrow", "Thursday" and "Thu 3 Dec"
    expect(shown).toEqual(['Tomorrow', 'Thursday', 'Thu 3 Dec']);
    // The app's locale is en-US for now, which shows "Thu, Dec 3".
    const us: DateTextOptions = { ...gb, locale: 'en-US' };
    expect(render(relativeDay(Temporal.PlainDate.from('2026-12-03'), us))).toBe('Thu, Dec 3');
  });

  test("Times are shown in each viewer's time zone", () => {
    // Given "alice" in Tokyo and "bob" in New York can both see "Team call"
    // When "alice" schedules it for Thursday 2026-11-19 at 15:00
    const value = parseDateValue('2026-11-19T15:00+09:00[Asia/Tokyo]');
    const today = Temporal.PlainDate.from('2026-11-16');
    const options = (timeZone: string): DateTextOptions => ({
      locale: 'en-GB',
      timeZone,
      hour12: false,
      today,
    });
    // Then "alice" sees Thursday 15:00
    expect(render(scheduleText(value, null, options('Asia/Tokyo')))).toBe('Thursday 15:00');
    // And "bob" sees Thursday 01:00
    expect(render(scheduleText(value, null, options('America/New_York')))).toBe('Thursday 01:00');
  });
});
