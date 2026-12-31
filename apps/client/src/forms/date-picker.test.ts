import type { Recurrence } from '@tdl/domain';
import { describe, expect, test } from 'vitest';
import {
  dayOnly,
  showsRepeat,
  calendarDay,
  calendarMarks,
  calendarLocale,
  customDuration,
  customDurationOf,
  dayLabel,
  nextRepeatDay,
  defaultMonthText,
  createDateFields,
  dateChips,
  durationChoicesFor,
  DURATION_CHOICES,
  otherDatesOf,
  pickerChange,
  pickerHasDuration,
  pickedDates,
  pickerText,
  pickerValuesOf,
  dropHeld,
  samePickerValue,
  settleHeld,
  pickerValueOf,
  plainDateOfCalendar,
  quickChoices,
  storedDate,
  TIME_CHOICES,
  timeOfText,
  timeChoiceText,
  typedDate,
  uses24Hour,
  withDate,
  withDuration,
  withTime,
  type PickerKind,
} from './date-picker.ts';
import type { DateTextOptions } from '../display/date-text.ts';

const date = (text: string): Temporal.PlainDate => Temporal.PlainDate.from(text);
const time = (text: string): Temporal.PlainTime => Temporal.PlainTime.from(text);

test('dayOnly keeps the day of a value, without its time or length', () => {
  const value = { date: date('2026-11-18'), time: time('15:00'), duration: null };
  expect(dayOnly({ ...value, duration: Temporal.Duration.from('PT1H') })).toEqual({
    ...value,
    time: null,
  });
});

describe('quickChoices', () => {
  // 2026-11-18 is a Wednesday.
  const wednesday = date('2026-11-18');
  const byId = (
    today: Temporal.PlainDate,
    weekStart: number,
    kind: PickerKind = 'schedule',
  ): Record<string, string | null> =>
    Object.fromEntries(
      quickChoices(today, weekStart, kind).map((c) => [c.id, c.date?.toString() ?? null]),
    );

  test('for a Wednesday with the week starting on Monday', () => {
    expect(byId(wednesday, 1)).toEqual({
      today: '2026-11-18',
      tomorrow: '2026-11-19',
      weekend: '2026-11-21',
      nextWeek: '2026-11-23',
      none: null,
    });
  });

  test('for a Wednesday with the week starting on Sunday', () => {
    expect(byId(wednesday, 7).nextWeek).toBe('2026-11-22');
  });

  test('the weekend is today on a Saturday, and next week is the following start day', () => {
    const saturday = date('2026-11-21');
    expect(byId(saturday, 1).weekend).toBe('2026-11-21');
    expect(byId(saturday, 1).nextWeek).toBe('2026-11-23');
  });

  test('next week is a full week away when today is the start day', () => {
    expect(byId(date('2026-11-16'), 1).nextWeek).toBe('2026-11-23');
  });

  test('the schedule order is today, tomorrow, weekend, next week, none', () => {
    expect(quickChoices(wednesday, 1, 'schedule').map((c) => c.id)).toEqual([
      'today',
      'tomorrow',
      'weekend',
      'nextWeek',
      'none',
    ]);
  });

  test.each([
    ['deadline', 'endOfNextWeek'],
    ['prioritize', 'nextWeek'],
  ] as const)('%s: today, tomorrow, %s, none', (kind, week) => {
    const ids = quickChoices(wednesday, 1, kind).map((c) => c.id);
    expect(ids).toEqual(['today', 'tomorrow', week, 'none']);
  });

  test('the end of next week is the Friday of the week after this one', () => {
    // 2026-11-16 is a Monday; the Friday of the week after is 2026-11-27 for either start day.
    expect(byId(date('2026-11-16'), 1, 'deadline').endOfNextWeek).toBe('2026-11-27');
    expect(byId(date('2026-11-16'), 7, 'deadline').endOfNextWeek).toBe('2026-11-27');
    expect(byId(wednesday, 1, 'deadline').endOfNextWeek).toBe('2026-11-27');
    // Sunday 2026-11-22 ends a Monday-start week, but begins a Sunday-start one.
    expect(byId(date('2026-11-22'), 1, 'deadline').endOfNextWeek).toBe('2026-11-27');
    expect(byId(date('2026-11-22'), 7, 'deadline').endOfNextWeek).toBe('2026-12-04');
  });

  test("the prioritize date's next week is its first day, as the schedule's is", () => {
    expect(byId(date('2026-11-22'), 1, 'prioritize').nextWeek).toBe('2026-11-23');
    expect(byId(date('2026-11-22'), 7, 'prioritize').nextWeek).toBe('2026-11-29');
  });

  test('typing "next week" gives the same day as the button of each picker', () => {
    const none = { date: null, time: null, duration: null };
    for (const kind of ['schedule', 'deadline', 'prioritize'] as const) {
      for (let weekStart = 1; weekStart <= 7; weekStart++) {
        for (let later = 0; later < 7; later++) {
          const today = wednesday.add({ days: later });
          const o = { locale: 'en-US', timeZone: 'Europe/London', hour12: false, today };
          const ctx = {
            now: today
              .toZonedDateTime({ timeZone: 'Europe/London', plainTime: '12:00' })
              .toInstant(),
            timeZone: 'Europe/London',
            weekStart,
            recurring: false,
          };
          const typed = typedDate('next week', kind, none, ctx, o);
          if (typed.kind !== 'understood' || typed.result.kind !== 'dates') expect.fail('no date');
          const choices = byId(today, weekStart, kind);
          expect(
            typed.result.value.date?.toString(),
            `${kind}, week from ${weekStart}, ${today.toString()}`,
          ).toBe(choices.nextWeek ?? choices.endOfNextWeek);
        }
      }
    }
  });
});

describe('dayLabel', () => {
  test('is the short weekday and day number', () => {
    // The order is the locale's: Intl puts the day first for en-US with just these two fields.
    expect(dayLabel(date('2026-11-27'), 'en-US')).toBe('27 Fri');
  });
});

describe('defaultMonthText', () => {
  test('is the year and month in the widget form', () => {
    expect(defaultMonthText(date('2026-03-09'))).toBe('2026/03');
  });
});

describe('timeOfText', () => {
  test('reads the widget text, and none for nothing', () => {
    expect(timeOfText('09:30')?.toString()).toBe('09:30:00');
    expect(timeOfText(null)).toBeNull();
  });
});

describe('durationChoicesFor', () => {
  test('lists the quick choices, marking the current one', () => {
    const choices = durationChoicesFor('PT1H');
    expect(choices.map((c) => c.id)).toEqual(['PT15M', 'PT30M', 'PT1H', 'PT2H', 'P1D']);
    expect(choices.filter((c) => c.on).map((c) => c.id)).toEqual(['PT1H']);
    expect(choices[0]?.duration.toString()).toBe('PT15M');
  });

  test('adds a custom duration as a chosen choice', () => {
    const choices = durationChoicesFor('PT90M');
    expect(choices.at(-1)).toMatchObject({ id: 'PT90M', on: true });
    expect(durationChoicesFor(null).some((c) => c.on)).toBe(false);
  });
});

describe('pickerValueOf', () => {
  test('nothing stored is an empty picker', () => {
    expect(pickerValueOf(null, null, 'Asia/Tokyo')).toEqual({
      date: null,
      time: null,
      duration: null,
    });
  });

  test('a date has no time', () => {
    const v = pickerValueOf('2026-11-19', 'PT1H', 'Asia/Tokyo');
    expect(v.date?.toString()).toBe('2026-11-19');
    expect(v.time).toBeNull();
    expect(v.duration?.toString()).toBe('PT1H');
  });

  test('a date-time is shown in the account zone', () => {
    const v = pickerValueOf('2026-11-19T15:00+09:00[Asia/Tokyo]', null, 'Europe/London');
    expect(v.date?.toString()).toBe('2026-11-19');
    expect(v.time?.toString()).toBe('06:00:00');
  });

  test('an unreadable duration is none', () => {
    expect(pickerValueOf('2026-11-19', 'nonsense', 'UTC').duration).toBeNull();
  });
});

describe('storedDate', () => {
  const zone = 'Asia/Tokyo';
  const empty = { date: null, time: null, duration: null };

  test('nothing picked stores nothing', () => {
    expect(storedDate(empty, zone)).toEqual({ ok: true, value: null });
  });

  test('a date alone stores the date', () => {
    expect(storedDate({ ...empty, date: date('2026-11-19') }, zone)).toEqual({
      ok: true,
      value: '2026-11-19',
    });
  });

  test('a date-time picked in the account zone stores that zone', () => {
    const v = { ...empty, date: date('2026-11-19'), time: time('15:00') };
    expect(storedDate(v, zone)).toEqual({
      ok: true,
      value: '2026-11-19T15:00+09:00[Asia/Tokyo]',
    });
  });

  test('a time with no date is an error and stores nothing', () => {
    expect(storedDate({ ...empty, time: time('15:00') }, zone)).toEqual({
      ok: false,
      error: 'time-needs-date',
    });
  });

  test('what is stored reads back the same', () => {
    const v = { ...empty, date: date('2026-11-19'), time: time('15:00') };
    const stored = storedDate(v, zone);
    if (!stored.ok) throw new Error('expected a value');
    expect(pickerValueOf(stored.value, null, zone)).toEqual(v);
  });
});

describe('changing one part keeps the others', () => {
  const v = {
    date: date('2026-11-19'),
    time: time('15:00'),
    duration: Temporal.Duration.from({ hours: 1 }),
  };

  test('withDate keeps the time and duration', () => {
    const next = withDate(v, date('2026-11-20'));
    expect(next.date?.toString()).toBe('2026-11-20');
    expect(next.time?.toString()).toBe('15:00:00');
    expect(next.duration?.toString()).toBe('PT1H');
  });

  test('clearing the date clears the time', () => {
    const next = withDate(v, null);
    expect(next.date).toBeNull();
    expect(next.time).toBeNull();
  });

  test('withTime and withDuration change only their part', () => {
    expect(withTime(v, time('09:00')).date?.toString()).toBe('2026-11-19');
    expect(withTime(v, null).time).toBeNull();
    expect(withDuration(v, null).duration).toBeNull();
    expect(withDuration(v, null).time?.toString()).toBe('15:00:00');
  });
});

describe('customDuration', () => {
  test('keeps the unit entered', () => {
    expect(customDuration(90, 'minutes')?.toString()).toBe('PT90M');
    expect(customDuration(3, 'hours')?.toString()).toBe('PT3H');
    expect(customDuration(2, 'days')?.toString()).toBe('P2D');
  });

  test('is none outside the allowed range', () => {
    expect(customDuration(0, 'minutes')).toBeNull();
    expect(customDuration(400, 'days')).toBeNull();
    expect(customDuration(1.5, 'hours')).toBeNull();
    expect(customDuration(Number.NaN, 'hours')).toBeNull();
    expect(customDurationOf('', 'hours')).toBeNull();
    expect(customDurationOf(null, 'hours')).toBeNull();
    expect(customDurationOf(2, 'hours')?.toString()).toBe('PT2H');
  });
});

describe('choices', () => {
  test('are the agreed ones', () => {
    expect(DURATION_CHOICES).toEqual(['PT15M', 'PT30M', 'PT1H', 'PT2H', 'P1D']);
    expect(TIME_CHOICES).toEqual(['09:00', '12:00', '17:00', '23:00']);
  });

  test('only the schedule picker carries a duration', () => {
    expect(pickerHasDuration('schedule')).toBe(true);
    expect(pickerHasDuration('deadline')).toBe(false);
    expect(pickerHasDuration('prioritize')).toBe(false);
  });
});

describe('calendarLocale', () => {
  test('names come from Intl, starting with Sunday and January', () => {
    const l = calendarLocale('en-US');
    expect(l.days[0]).toBe('Sunday');
    expect(l.days).toHaveLength(7);
    expect(l.daysShort[1]).toBe('Mon');
    expect(l.months[0]).toBe('January');
    expect(l.monthsShort[11]).toBe('Dec');
    expect(calendarLocale('de-DE').days[1]).toBe('Montag');
  });
});

describe('uses24Hour', () => {
  test('follows the setting, else the region', () => {
    expect(uses24Hour(true, 'en-GB')).toBe(false);
    expect(uses24Hour(false, 'en-US')).toBe(true);
    expect(uses24Hour(undefined, 'en-GB')).toBe(true);
    expect(uses24Hour(undefined, 'en-US')).toBe(false);
  });
});

describe('timeChoiceText', () => {
  test('is the time as the account shows times', () => {
    expect(timeChoiceText('17:00', 'en-US', true)).toBe('5:00 PM');
    expect(timeChoiceText('17:00', 'en-GB', false)).toBe('17:00');
  });
});

describe('calendarDay', () => {
  test('converts between a date and the calendar widget text', () => {
    expect(calendarDay(date('2026-11-19'))).toBe('2026-11-19');
    expect(calendarDay(null)).toBe('');
    expect(plainDateOfCalendar('2026-11-19')?.toString()).toBe('2026-11-19');
    expect(plainDateOfCalendar(null)).toBeNull();
  });

  test('marks today and the other dates in the widget form, each kind its own colour', () => {
    const marks = calendarMarks(date('2026-11-16'), [
      { date: date('2026-11-19'), kind: 'schedule' },
      { date: date('2026-11-20'), kind: 'deadline' },
      { date: date('2026-11-21'), kind: 'prioritize' },
    ]);
    expect(marks.events).toEqual(['2026/11/16', '2026/11/19', '2026/11/20', '2026/11/21']);
    expect(marks.colorOf('2026/11/16')).toBe('picker-today');
    expect(marks.colorOf('2026/11/19')).toBe('primary');
    expect(marks.colorOf('2026/11/20')).toBe('orange');
    expect(marks.colorOf('2026/11/21')).toBe('purple');
  });

  test('another date wins over today on the same day', () => {
    const marks = calendarMarks(date('2026-11-16'), [
      { date: date('2026-11-16'), kind: 'schedule' },
    ]);
    expect(marks.events).toEqual(['2026/11/16']);
    expect(marks.colorOf('2026/11/16')).toBe('primary');
  });
});

describe('nextRepeatDay', () => {
  const ctx = { now: Temporal.Instant.from('2026-12-24T12:00:00Z'), timeZone: 'Europe/London' };
  const saturdays: Recurrence = {
    kind: 'fixed',
    unit: 'week',
    every: 1,
    weekdays: ['sat'],
    anchor: '2026-12-26',
  };

  test('is the day completing the task would bring', () => {
    expect(nextRepeatDay(saturdays, '2026-12-26', '2026-12-26', ctx)?.toString()).toBe(
      '2027-01-02',
    );
  });

  test('counts from the occurrence, not the day it was moved to', () => {
    expect(nextRepeatDay(saturdays, '2026-12-25', '2026-12-26', ctx)?.toString()).toBe(
      '2027-01-02',
    );
  });

  test('is none without a repeat or a schedule', () => {
    expect(nextRepeatDay(null, '2026-12-26', null, ctx)).toBeNull();
    expect(nextRepeatDay(saturdays, null, null, ctx)).toBeNull();
  });

  test('is marked on the calendar, unless another date is on that day', () => {
    const next = date('2027-01-02');
    expect(calendarMarks(date('2026-12-24'), [], next).colorOf('2027/01/02')).toBe('picker-next');
    const others = [{ date: next, kind: 'deadline' as const }];
    expect(calendarMarks(date('2026-12-24'), others, next).colorOf('2027/01/02')).toBe('orange');
  });
});

describe('pickerChange', () => {
  const zone = 'Europe/London';
  const dentist = pickerValueOf('2026-11-19T15:00+00:00[Europe/London]', 'PT1H', zone);

  test('changing the date keeps the time and duration', () => {
    const change = pickerChange('schedule', dentist, withDate(dentist, date('2026-11-20')), zone);

    expect(change).toEqual({
      ok: true,
      fields: { schedule: '2026-11-20T15:00+00:00[Europe/London]' },
    });
  });

  test('only what changed is set', () => {
    expect(pickerChange('schedule', dentist, dentist, zone)).toEqual({ ok: true, fields: {} });
    expect(pickerChange('schedule', dentist, withDuration(dentist, null), zone)).toEqual({
      ok: true,
      fields: { duration: null },
    });
  });

  test('a duration alone has no date to go with it', () => {
    const empty = pickerValueOf(null, null, zone);
    const change = pickerChange(
      'schedule',
      empty,
      withDuration(empty, Temporal.Duration.from('PT2H')),
      zone,
    );

    expect(change).toEqual({ ok: true, fields: { duration: 'PT2H' } });
  });

  test('a duration in days is stored in days', () => {
    const empty = pickerValueOf('2026-11-19', null, zone);
    const change = pickerChange(
      'schedule',
      empty,
      withDuration(empty, Temporal.Duration.from('P2D')),
      zone,
    );

    expect(change).toEqual({ ok: true, fields: { duration: 'P2D' } });
  });

  test('a deadline and a prioritize date have their own fields and no duration', () => {
    const none = pickerValueOf(null, null, zone);
    const set = withDate(none, date('2026-11-20'));

    expect(pickerChange('deadline', none, set, zone)).toEqual({
      ok: true,
      fields: { deadline: '2026-11-20' },
    });
    expect(pickerChange('prioritize', none, set, zone)).toEqual({
      ok: true,
      fields: { prioritizeDate: '2026-11-20' },
    });
  });

  test('clearing the date clears the time with it', () => {
    const change = pickerChange('schedule', dentist, withDate(dentist, null), zone);

    expect(change).toEqual({ ok: true, fields: { schedule: null } });
  });

  test('a time without a date is refused', () => {
    const none = pickerValueOf(null, null, zone);

    expect(pickerChange('schedule', none, withTime(none, time('09:00')), zone)).toEqual({
      ok: false,
      error: 'time-needs-date',
    });
  });
});

describe('createDateFields', () => {
  const zone = 'Asia/Tokyo';
  const none = pickerValueOf(null, null, zone);

  test('only what was set', () => {
    expect(
      createDateFields(
        {
          schedule: withDuration(none, Temporal.Duration.from('PT2H')),
          deadline: withDate(none, date('2026-11-20')),
          prioritize: none,
        },
        zone,
      ),
    ).toEqual({ duration: 'PT2H', deadline: '2026-11-20' });
  });

  test('a date and time are stored with the account zone', () => {
    const scheduled = withTime(withDate(none, date('2026-11-19')), time('15:00'));

    expect(
      createDateFields({ schedule: scheduled, deadline: none, prioritize: none }, zone),
    ).toEqual({
      schedule: '2026-11-19T15:00+09:00[Asia/Tokyo]',
    });
  });

  test('nothing set gives nothing', () => {
    expect(createDateFields({ schedule: none, deadline: none, prioritize: none }, zone)).toEqual(
      {},
    );
  });
});

describe('otherDatesOf', () => {
  test("the dates of the task's other pickers, by kind", () => {
    const none = pickerValueOf(null, null, 'UTC');
    const values = {
      schedule: withDate(none, date('2026-11-18')),
      deadline: withDate(none, date('2026-11-20')),
      prioritize: none,
    };

    expect(otherDatesOf(values, 'schedule')).toEqual([
      { date: date('2026-11-20'), kind: 'deadline' },
    ]);
    expect(otherDatesOf(values, 'prioritize')).toEqual([
      { date: date('2026-11-18'), kind: 'schedule' },
      { date: date('2026-11-20'), kind: 'deadline' },
    ]);
  });
});

describe('pickerText', () => {
  const o: DateTextOptions = {
    locale: 'en-GB',
    timeZone: 'Europe/London',
    hour12: false,
    today: date('2026-11-16'),
  };
  const none = pickerValueOf(null, null, 'Europe/London');

  test('says nothing for nothing', () => {
    expect(pickerText(none, o)).toBeNull();
  });

  test('a date, with its time and range when it has them', () => {
    const v = pickerValueOf('2026-11-17T09:00+00:00[Europe/London]', 'PT30M', 'Europe/London');

    expect(pickerText(v, o)).toEqual({
      key: 'dates.tomorrowAtTo',
      params: { start: '09:00', end: '09:30' },
    });
    expect(pickerText(withDate(none, date('2026-11-18')), o)).toEqual({ text: 'Wednesday' });
  });

  test('a duration alone shows as itself', () => {
    expect(pickerText(withDuration(none, Temporal.Duration.from('PT2H')), o)).toEqual({
      key: 'dates.hours',
      params: { count: '2' },
    });
  });
});

describe('pickerValuesOf', () => {
  test("a task's stored dates become the three pickers' values, times in the account's zone", () => {
    const values = pickerValuesOf(
      {
        schedule: '2026-11-19T15:00+09:00[Asia/Tokyo]',
        duration: 'PT2H',
        deadline: '2026-11-20',
        prioritizeDate: null,
      },
      'Europe/London',
    );

    expect(values.schedule.date?.toString()).toBe('2026-11-19');
    expect(values.schedule.time?.toString()).toBe('06:00:00');
    expect(values.schedule.duration?.toString()).toBe('PT2H');
    expect(values.deadline).toEqual(pickerValueOf('2026-11-20', null, 'Europe/London'));
    expect(values.prioritize).toEqual({ date: null, time: null, duration: null });
  });
});

describe('dateChips', () => {
  const o: DateTextOptions = {
    locale: 'en-GB',
    timeZone: 'Europe/London',
    hour12: false,
    today: date('2026-11-16'),
  };
  const none = pickerValueOf(null, null, 'Europe/London');
  // Keys and parameters, readable.
  const t = (key: string, params: Record<string, string> = {}): string =>
    `${key}${Object.values(params).length > 0 ? `(${Object.values(params).join(',')})` : ''}`;
  const empty = { schedule: none, deadline: none, prioritize: none };

  test('Date and Deadline are always there, named, with no prioritize chip', () => {
    expect(dateChips(empty, o, t).map((c) => [c.kind, c.label, c.ariaLabel])).toEqual([
      ['schedule', 'create.date', 'task.dateRow(create.date,task.dateNotSet)'],
      ['deadline', 'create.deadline', 'task.dateRow(create.deadline,task.dateNotSet)'],
    ]);
  });

  test('a set date shows as itself, a set deadline says what it is for', () => {
    const chips = dateChips(
      {
        ...empty,
        schedule: withDate(none, date('2026-11-17')),
        deadline: withDate(none, date('2026-11-18')),
      },
      o,
      t,
    );

    expect(chips[0]).toMatchObject({ label: 'dates.tomorrow', text: 'dates.tomorrow' });
    expect(chips[1]).toMatchObject({
      label: 'create.chipSet(create.deadline,Wednesday)',
      ariaLabel: 'task.dateRow(create.deadline,Wednesday)',
    });
  });

  test('a repeat shows after the date, and stands alone without one', () => {
    const rule: Recurrence = {
      kind: 'fixed',
      unit: 'week',
      every: 1,
      weekdays: ['sat'],
      anchor: '2026-11-21',
    };
    const dated = dateChips({ ...empty, schedule: withDate(none, date('2026-11-17')) }, o, t, rule);
    expect(dated[0]).toMatchObject({
      label: 'repeat.dated(dates.tomorrow,repeat.weekly(repeat.every,Sat))',
      repeats: true,
    });
    expect(dateChips(empty, o, t, rule)[0]).toMatchObject({
      label: 'repeat.weekly(repeat.every,Sat)',
    });
    expect(dateChips(empty, o, t)[0]).toMatchObject({ repeats: false });
  });

  test('a prioritize date adds its own chip, before the deadline', () => {
    const chips = dateChips({ ...empty, prioritize: withDate(none, date('2026-11-16')) }, o, t);

    expect(chips.map((c) => c.kind)).toEqual(['schedule', 'prioritize', 'deadline']);
    expect(chips[1]?.label).toBe('create.chipSet(task.prioritize,dates.today)');
  });
});

describe('samePickerValue', () => {
  const none = pickerValueOf(null, null, 'UTC');

  test('equal parts are the same, whatever object holds them', () => {
    const a = withTime(withDate(none, date('2026-11-19')), time('17:00'));
    const b = pickerValueOf('2026-11-19T17:00+00:00[UTC]', null, 'UTC');

    expect(samePickerValue(a, b)).toBe(true);
  });

  test('a different date, time or duration is different', () => {
    const a = withDate(none, date('2026-11-19'));

    expect(samePickerValue(a, withDate(none, date('2026-11-20')))).toBe(false);
    expect(samePickerValue(a, withTime(a, time('09:00')))).toBe(false);
    expect(samePickerValue(a, withDuration(a, Temporal.Duration.from('PT1H')))).toBe(false);
  });
});

describe('held picker values', () => {
  const none = pickerValueOf(null, null, 'UTC');
  const thursday = withDate(none, date('2026-11-19'));
  const friday = withDate(none, date('2026-11-20'));
  const shown = { schedule: none, deadline: none, prioritize: none };

  test('a refused edit drops its held value, so the picker shows the task again', () => {
    const held = { schedule: thursday, deadline: friday };

    expect(dropHeld(held, 'schedule')).toEqual({ deadline: friday });
  });

  test('with an edit in flight, a held value stays until the task shows it', () => {
    const held = { schedule: thursday, deadline: friday };

    expect(settleHeld(held, { ...shown, schedule: thursday }, true)).toEqual({ deadline: friday });
    expect(settleHeld(held, shown, true)).toEqual(held);
  });

  test('with nothing in flight, nothing is held: a change made elsewhere shows', () => {
    expect(settleHeld({ schedule: thursday }, { ...shown, schedule: friday }, false)).toEqual({});
  });
});

describe('typedDate', () => {
  // Thursday 24 December 2026, 12:00 in London; weeks start on Monday.
  const typedCtx = {
    now: Temporal.Instant.from('2026-12-24T12:00:00Z'),
    timeZone: 'Europe/London',
    weekStart: 1,
    recurring: false,
  };
  const o: DateTextOptions = {
    locale: 'en-US',
    timeZone: 'Europe/London',
    hour12: false,
    today: date('2026-12-24'),
  };
  const empty = { date: null, time: null, duration: null };

  test('where only a day is asked for, a time typed with it is left out', () => {
    const typed = typedDate('monday 3pm', 'deadline', empty, { ...typedCtx, dayOnly: true }, o);
    if (typed.kind !== 'understood' || typed.result.kind !== 'dates') throw new Error('no date');
    expect(typed.result.value).toMatchObject({ time: null, duration: null });
    expect(typed.result.value.date?.dayOfWeek).toBe(1);
    expect(JSON.stringify(typed.line)).not.toContain('3');
  });

  test('"monday 3pm" is a picker value with a date and a time, keeping the duration', () => {
    const current = { ...empty, duration: Temporal.Duration.from('PT1H') };
    const typed = typedDate('monday 3pm', 'schedule', current, typedCtx, o);
    expect(typed.kind).toBe('understood');
    if (typed.kind !== 'understood') return;
    expect(typed.result).toMatchObject({ kind: 'dates', replacesRepeat: false });
    if (typed.result.kind !== 'dates') return;
    expect(typed.result.value.date?.toString()).toBe('2026-12-28');
    expect(typed.result.value.time?.toString()).toBe('15:00:00');
    expect(typed.result.value.duration?.toString()).toBe('PT1H');
  });

  test('"every saturday" is a repeat, with its first occurrence as the start', () => {
    const typed = typedDate('every saturday', 'schedule', empty, typedCtx, o);
    expect(typed).toMatchObject({
      kind: 'understood',
      result: {
        kind: 'repeat',
        rule: { kind: 'fixed', unit: 'week', weekdays: ['sat'] },
        start: '2026-12-26',
      },
      // The first date is spelled out: "first Saturday" reads like the month's first.
      line: { key: 'datePicker.typed.repeat', params: { date: { text: 'Sat, Dec 26' } } },
    });
  });

  test('"every monday" in the deadline is refused: only the schedule can repeat', () => {
    expect(typedDate('every monday', 'deadline', empty, typedCtx, o)).toEqual({
      kind: 'rejected',
      code: 'recurrence-not-allowed',
    });
  });

  test('"every saturday" for a task that will be linked is refused: a linked task can\'t repeat', () => {
    expect(
      typedDate('every saturday', 'schedule', empty, { ...typedCtx, repeatable: false }, o),
    ).toEqual({
      kind: 'rejected',
      code: 'linked-cannot-repeat',
    });
    // A one-off date is still fine.
    expect(
      typedDate('saturday', 'schedule', empty, { ...typedCtx, repeatable: false }, o).kind,
    ).toBe('understood');
  });

  test('"every monday" in the prioritize date is refused too', () => {
    expect(typedDate('every monday', 'prioritize', empty, typedCtx, o)).toEqual({
      kind: 'rejected',
      code: 'recurrence-not-allowed',
    });
  });

  test('"monday" on a recurring task replaces the repeat; not on one that does not repeat', () => {
    const recurring = typedDate('monday', 'schedule', empty, { ...typedCtx, recurring: true }, o);
    expect(recurring).toMatchObject({ result: { kind: 'dates', replacesRepeat: true } });
    // A deadline is not the repeat's.
    const deadline = typedDate('monday', 'deadline', empty, { ...typedCtx, recurring: true }, o);
    expect(deadline).toMatchObject({ result: { kind: 'dates', replacesRepeat: false } });
  });

  test('a picked calendar day only moves this occurrence', () => {
    expect(pickedDates(withDate(empty, date('2026-12-28')))).toEqual({
      kind: 'dates',
      value: { date: date('2026-12-28'), time: null, duration: null },
      replacesRepeat: false,
    });
  });

  test('nothing typed is empty; text that is not a date is not understood', () => {
    expect(typedDate('  ', 'schedule', empty, typedCtx, o)).toEqual({ kind: 'empty' });
    expect(typedDate('sat down', 'schedule', empty, typedCtx, o)).toEqual({ kind: 'none' });
  });

  test("a date-only typed date keeps the picker's time out", () => {
    const current = { date: date('2026-12-24'), time: time('09:00'), duration: null };
    const typed = typedDate('dec 30', 'schedule', current, typedCtx, o);
    expect(typed).toMatchObject({ result: { kind: 'dates' } });
    if (typed.kind !== 'understood' || typed.result.kind !== 'dates') return;
    expect(typed.result.value).toEqual({ date: date('2026-12-30'), time: null, duration: null });
  });
});

describe('showsRepeat', () => {
  test("only the schedule's picker has the Repeat row, and not for a task that will be linked", () => {
    expect(showsRepeat('schedule', true)).toBe(true);
    expect(showsRepeat('schedule', false)).toBe(false);
    expect(showsRepeat('deadline', true)).toBe(false);
    expect(showsRepeat('prioritize', true)).toBe(false);
  });
});
