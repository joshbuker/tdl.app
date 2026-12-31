import type { ParsedDateInput, Recurrence } from '../src/index.ts';

// Phrases a date field understands, on Thursday 2026-12-24 at 15:00 in Paris with weeks starting on
// Monday, and what they mean. A title understands them too, so both tests read them from here.

type Date = Extract<ParsedDateInput, { kind: 'date' }>;
type Repeat = Extract<ParsedDateInput, { kind: 'recurrence' }>;

export const date = (value: string, duration: string | null = null): Date => ({ kind: 'date', value, duration });
export const repeats = (rule: Recurrence, schedule: string): Repeat => ({ kind: 'recurrence', rule, schedule });
export const paris = (local: string): string => `${local}+01:00[Europe/Paris]`;

export const ONE_OFFS: [string, Date][] = [
  ['monday', date('2026-12-28')], // the coming Monday, though last Monday is closer
  ['dec 1', date('2027-12-01')],
  ['monday 3pm', date(paris('2026-12-28T15:00'))],
  ['tomorrow', date('2026-12-25')],
  ['in 2 weeks', date('2027-01-07')],
  ['25 dec', date('2026-12-25')],
  ['dec 25', date('2026-12-25')],
  ['next friday', date('2027-01-01')],
  ['Monday', date('2026-12-28')],
  ['  tomorrow  ', date('2026-12-25')],
  ['tomorrow at 9am', date(paris('2026-12-25T09:00'))],
  ['in 2 hours', date(paris('2026-12-24T17:00'))],
  ['in 30 minutes', date(paris('2026-12-24T15:30'))],
  ['in 3 days', date('2026-12-27')],
  ['next week', date('2026-12-28')],
  ['in 2h', date(paris('2026-12-24T17:00'))],
  ['2 hours from now', date(paris('2026-12-24T17:00'))],
  ['2 hours later', date(paris('2026-12-24T17:00'))],
  ['in 1.5 hours', date(paris('2026-12-24T16:30'))],
  ['half an hour from now', date(paris('2026-12-24T15:30'))],
  ['in half an hour', date(paris('2026-12-24T15:30'))],
  ['an hour from now', date(paris('2026-12-24T16:00'))],
  ['30 mins later', date(paris('2026-12-24T15:30'))],
  ['2 weeks from now', date('2027-01-07')],
  ['3 days later', date('2026-12-27')],
  ['in 1 month', date('2027-01-24')],
  ['monday 3pm for 2 hours', date(paris('2026-12-28T15:00'), 'PT2H')],
  ['monday 3pm to 4:30pm', date(paris('2026-12-28T15:00'), 'PT90M')],
  ['the day after tomorrow', date('2026-12-26')],
  ['day after tomorrow', date('2026-12-26')],
  ['day after tomorrow at 5pm', date(paris('2026-12-26T17:00'))],
  ['3pm day after tomorrow', date(paris('2026-12-26T15:00'))],
  ['day after tomorrow 3pm to 5pm', date(paris('2026-12-26T15:00'), 'PT2H')],
  ['day before yesterday', date('2026-12-22')],
  ['next friday 3pm to 5pm', date(paris('2027-01-01T15:00'), 'PT2H')],
  ['next friday 3 to 5pm', date(paris('2027-01-01T15:00'), 'PT2H')],
  ['next friday from 3pm to 4:30pm', date(paris('2027-01-01T15:00'), 'PT90M')],
  ['on next monday 10am-11am', date(paris('2026-12-28T10:00'), 'PT1H')],
  ['next friday 10pm to 1am', date(paris('2027-01-01T22:00'), 'PT3H')],
  ['3pm to 5pm next friday', date(paris('2027-01-01T15:00'), 'PT2H')],
  ['last friday 3pm to 5pm', date(paris('2026-12-18T15:00'), 'PT2H')],
  ['next week 3pm to 5pm', date(paris('2026-12-28T15:00'), 'PT2H')],
];

/** With the schedule the repeat is read against. */
export const REPEATS: [string, string | null, Repeat][] = [
  [
    'every monday',
    null,
    repeats({ kind: 'fixed', unit: 'week', every: 1, weekdays: ['mon'], anchor: '2026-12-28' }, '2026-12-28'),
  ],
  [
    'every saturday',
    '2027-01-02', // kept: it's an occurrence
    repeats({ kind: 'fixed', unit: 'week', every: 1, weekdays: ['sat'], anchor: '2027-01-02' }, '2027-01-02'),
  ],
  [
    'every monday at 9am',
    null,
    repeats(
      { kind: 'fixed', unit: 'week', every: 1, weekdays: ['mon'], time: '09:00', anchor: '2026-12-28' },
      paris('2026-12-28T09:00'),
    ),
  ],
  [
    'every day at 9',
    null,
    repeats({ kind: 'fixed', unit: 'day', every: 1, time: '09:00', anchor: '2026-12-25' }, paris('2026-12-25T09:00')),
  ],
  [
    'every weekday',
    null,
    repeats(
      { kind: 'fixed', unit: 'week', every: 1, weekdays: ['mon', 'tue', 'wed', 'thu', 'fri'], anchor: '2026-12-24' },
      '2026-12-24',
    ),
  ],
  [
    'every other week',
    null,
    repeats({ kind: 'fixed', unit: 'week', every: 2, weekdays: ['thu'], anchor: '2026-12-24' }, '2026-12-24'),
  ],
  [
    'every 3rd friday',
    null,
    repeats({ kind: 'fixed', unit: 'month', every: 1, on: { nth: 3, weekday: 'fri' }, anchor: '2027-01-15' }, '2027-01-15'),
  ],
  [
    'every last day',
    null,
    repeats({ kind: 'fixed', unit: 'month', every: 1, on: { last: true }, anchor: '2026-12-31' }, '2026-12-31'),
  ],
  [
    'every 31st',
    null,
    repeats({ kind: 'fixed', unit: 'month', every: 1, on: { day: 31 }, anchor: '2026-12-31' }, '2026-12-31'),
  ],
  [
    'every year on 26 dec',
    null,
    repeats({ kind: 'fixed', unit: 'year', every: 1, month: 12, day: 26, anchor: '2026-12-26' }, '2026-12-26'),
  ],
  ['every! 2 weeks', null, repeats({ kind: 'afterCompletion', unit: 'week', every: 2 }, '2026-12-24')],
  ['2 weeks after I finish it', null, repeats({ kind: 'afterCompletion', unit: 'week', every: 2 }, '2026-12-24')],
  ['every 2 weeks after completion', null, repeats({ kind: 'afterCompletion', unit: 'week', every: 2 }, '2026-12-24')],
  [
    '4 weeks after I finish it at 10am',
    null,
    repeats({ kind: 'afterCompletion', unit: 'week', every: 4, time: '10:00' }, paris('2026-12-24T10:00')),
  ],
  [
    'every! day at 10',
    null,
    repeats({ kind: 'afterCompletion', unit: 'day', every: 1, time: '10:00' }, paris('2026-12-24T10:00')),
  ],
  [
    'every other monday',
    null,
    repeats({ kind: 'fixed', unit: 'week', every: 2, weekdays: ['mon'], anchor: '2026-12-28' }, '2026-12-28'),
  ],
  [
    'every mon and thu',
    null,
    repeats({ kind: 'fixed', unit: 'week', every: 1, weekdays: ['mon', 'thu'], anchor: '2026-12-24' }, '2026-12-24'),
  ],
  [
    'every 2 weeks on monday, friday',
    null,
    repeats({ kind: 'fixed', unit: 'week', every: 2, weekdays: ['mon', 'fri'], anchor: '2026-12-25' }, '2026-12-25'),
  ],
  [
    'every 2nd tuesday',
    null,
    repeats({ kind: 'fixed', unit: 'month', every: 1, on: { nth: 2, weekday: 'tue' }, anchor: '2027-01-12' }, '2027-01-12'),
  ],
  [
    'every last friday',
    null,
    repeats({ kind: 'fixed', unit: 'month', every: 1, on: { nth: -1, weekday: 'fri' }, anchor: '2026-12-25' }, '2026-12-25'),
  ],
  [
    'every 3 months',
    null,
    repeats({ kind: 'fixed', unit: 'month', every: 3, on: { day: 24 }, anchor: '2026-12-24' }, '2026-12-24'),
  ],
  [
    'every month on the 15th',
    null,
    repeats({ kind: 'fixed', unit: 'month', every: 1, on: { day: 15 }, anchor: '2027-01-15' }, '2027-01-15'),
  ],
  [
    'every dec 26',
    null,
    repeats({ kind: 'fixed', unit: 'year', every: 1, month: 12, day: 26, anchor: '2026-12-26' }, '2026-12-26'),
  ],
  [
    'every monday starting jan 11',
    null,
    repeats({ kind: 'fixed', unit: 'week', every: 1, weekdays: ['mon'], anchor: '2027-01-11' }, '2027-01-11'),
  ],
  [
    // A start date already passed this year means next year's (chrono's forwardDate), like any typed date.
    'every day starting dec 20',
    null,
    repeats({ kind: 'fixed', unit: 'day', every: 1, anchor: '2027-12-20' }, '2027-12-20'),
  ],
  [
    'Every Monday at 9am',
    null,
    repeats(
      { kind: 'fixed', unit: 'week', every: 1, weekdays: ['mon'], time: '09:00', anchor: '2026-12-28' },
      paris('2026-12-28T09:00'),
    ),
  ],
];
