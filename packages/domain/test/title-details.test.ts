import { afterEach, describe, expect, test, vi } from 'vitest';
import * as typedDates from '../src/typed-dates.ts';
import { nameAt, readTitle, type Named, type PickedName, type TitleContext, type TitlePart, type TitlePartKind } from '../src/index.ts';
import { ONE_OFFS, paris, REPEATS } from './typed-date-phrases.ts';

// Also run under TZ=America/New_York and TZ=Asia/Tokyo, as the date parser's own tests are.
vi.mock('../src/typed-dates.ts', { spy: true });
afterEach(() => vi.mocked(typedDates.parseDateInput).mockClear());

const ZONE = 'Europe/Paris';

const HOME: Named = { id: 'home', title: 'Home' };
const HOME_GARAGE: Named = { id: 'home-garage', title: 'Home Garage' };
const GARAGE: Named = { id: 'garage', title: 'Garage' };
const PHONE: Named = { id: 'phone', title: 'phone' };

interface Options extends Partial<TitleContext> {
  local?: string;
  weekStart?: number;
  schedule?: string | null;
}

/** A title as the user typed it all, on Thursday 2026-12-24 at 15:00 in Paris, unless said otherwise. */
const readAll = (text: string, { local, weekStart, schedule, ...rest }: Options = {}) =>
  readTitle(text, {
    lists: [HOME, GARAGE],
    tags: [PHONE],
    picked: [],
    fresh: () => true,
    old: () => false,
    repeats: true,
    dates: {
      now: Temporal.ZonedDateTime.from(`${local ?? '2026-12-24T15:00'}[${ZONE}]`).toInstant(),
      timeZone: ZONE,
      weekStart: weekStart ?? 1,
      schedule: schedule ?? null,
    },
    ...rest,
  });

const valueOf = (part: TitlePart): string => {
  if (part.kind === 'schedule') return part.date.kind === 'date' ? part.date.value : `repeats from ${part.date.schedule}`;
  if ('value' in part) return part.value;
  return 'id' in part.name ? part.name.id : `new ${part.name.create}`;
};

/** The title left, then each part as its kind, its text and its value. */
const read = (text: string, options?: Options): unknown[] => {
  const { parts, title } = readAll(text, options);
  return [title, ...parts.map((part) => [part.kind, text.slice(part.start, part.end), valueOf(part)])];
};

const freshWhere = (fresh: readonly boolean[]): Options => ({ fresh: (_kind, index) => fresh[index] ?? false });

/** An old title in which only the text in ‹ › is new. */
const readEdited = (marked: string, options?: Options): unknown[] => {
  const fresh: boolean[] = [];
  let text = '';
  let isNew = false;
  for (const char of marked.split('')) {
    if (char === '‹' || char === '›') isNew = char === '‹';
    else {
      text += char;
      fresh.push(isNew);
    }
  }
  return read(text, { ...freshWhere(fresh), old: (index) => fresh[index] !== true, ...options });
};

/** A new title in which each of these was dismissed, so it isn't fresh, but isn't old either. */
const dismissing = (text: string, ...dismissed: string[]): Options =>
  freshWhere([...text.split('').keys()].map((i) => !dismissed.some((d) => i >= text.indexOf(d) && i < text.indexOf(d) + d.length)));

const readDismissed = (text: string, ...dismissed: string[]): unknown[] => read(text, dismissing(text, ...dismissed));

describe('ordinary titles stay whole', () => {
  test.each([
    'Book 2 weeks holiday',
    'Book two weeks holiday',
    'Vitamins twice a day',
    'Add 1/2 cup',
    'Meet at 1/2 the price',
    'march on',
    'C# notes',
    'mail a@b.com',
    'Take 2 a day',
    'Buy 5 p stamps',
    'Plan the day',
    "Fix #Home's roof",
    'Rent car for 3 days',
    'Stay about a week',
    'Delay launch by 2 weeks',
    'Delay launch by a week',
    'Review the last 3 days',
    'Plan the next 3 days',
    'Compare the past 2 weeks',
    'Plan the week',
    'Look at the week ahead',
    'Pack for a few days',
    'Rest a couple of days',
    'Rest couple days',
    'Wait several weeks',
    'Rent it half a week',
    'Travel 2 weeks and 3 days',
    'Book flights 2 weeks before',
    'Return shoes within 2 weeks',
    'Wait 1.5 weeks',
    'Book two months',
    'Start the car',
    'Start 2 weeks holiday',
    'Deadline list',
    'Extend the deadline',
    'Prioritize the backlog',
    'Drop by',
    'Pay what is due',
    'Buy  milk',
    ' Buy milk ',
    'Read "Tomorrow" and weep',
    'Set the timer to -5pm',
    'Meeting (monday)',
    'Meeting (monday at 9)',
    'Read “every day”',
    "Read today's paper",
    'Fix mon-fri layout',
    '# tomorrows',
    '',
    '   ',
  ])('%j', (title) => {
    expect(read(title)).toEqual([title]);
  });

  test.each([
    ['Vitamins twice a day at 9', 'Vitamins twice a day', 'at 9', '2026-12-25T09:00'],
    ['Vitamins twice a day 9am', 'Vitamins twice a day', '9am', '2026-12-25T09:00'],
    ['Take pills 3 times a day at 8am', 'Take pills 3 times a day', 'at 8am', '2026-12-25T08:00'],
    ['Team sync once a week at 5pm', 'Team sync once a week', 'at 5pm', '2026-12-24T17:00'],
    ['Walk twice a day after 5pm', 'Walk twice a day after', '5pm', '2026-12-24T17:00'],
    ['Rent car for 3 days at 9am', 'Rent car for 3 days', 'at 9am', '2026-12-25T09:00'],
    ['Review the last 3 days at noon', 'Review the last 3 days', 'at noon', '2026-12-25T12:00'],
    ['Yoga 5pm for 2 weeks', 'Yoga for 2 weeks', '5pm', '2026-12-24T17:00'],
    ['Yoga at 5pm for two days', 'Yoga for two days', 'at 5pm', '2026-12-24T17:00'],
    ['Submit by 2 weeks at 5pm', 'Submit by 2 weeks', 'at 5pm', '2026-12-24T17:00'],
  ])('in %j only the time counts', (text, title, part, value) => {
    expect(read(text)).toEqual([title, ['schedule', part, paris(value)]]);
  });

  test('a length and a time in braces are text', () => {
    expect(read('Submit {2 weeks at 5pm}')).toEqual(['Submit {2 weeks at 5pm}']);
  });

  test.each([
    ['in 2 weeks at 5pm', '2027-01-07T17:00'],
    ['2 weeks from now at 5pm', '2027-01-07T17:00'],
    ['2 weeks later at 5pm', '2027-01-07T17:00'],
    ['2 weeks ago at 5pm', '2026-12-10T17:00'],
    ['5pm in 2 weeks', '2027-01-07T17:00'],
    ['the day after tomorrow at 5pm', '2026-12-26T17:00'],
  ])('%s is one date', (text, value) => {
    expect(read(`Pay ${text}`)).toEqual(['Pay', ['schedule', text, paris(value)]]);
  });

  test.each([
    ['2 weeks and 3 days from now', '2027-01-10'],
    ['2 weeks after 5 jan', '2027-01-19'],
    ['the day before yesterday', '2026-12-22'],
    ['day after tomorrow', '2026-12-26'],
    ['day before yesterday', '2026-12-22'],
    ['end of the month', '2026-12-31'],
  ])('%s still counts', (text, value) => {
    expect(read(`Pay ${text}`)).toEqual(['Pay', ['schedule', text, value]]);
  });

  test('"@ noon" is no tag, but noon counts', () => {
    expect(read('Lunch @ noon')).toEqual(['Lunch @', ['schedule', 'noon', paris('2026-12-25T12:00')]]);
  });

  test.each(['2 weeks', 'a week', 'the week', 'a few days', 'couple of days', 'the day'])('%s alone is text', (text) => {
    expect(read(text)).toEqual([text]);
  });

  test.each([
    ['in 2 weeks', '2027-01-07'],
    ['2 weeks from now', '2027-01-07'],
    ['2 weeks later', '2027-01-07'],
    ['2 weeks ago', '2026-12-10'],
    ['in about a week', '2026-12-31'],
    ['2 days after friday', '2026-12-27'],
  ])('%s counts', (text, value) => {
    expect(read(`Pay ${text}`)).toEqual(['Pay', ['schedule', text, value]]);
  });
});

describe('dates', () => {
  // The lengths and fractions that these phrases leave out have tests of their own.
  test.each(ONE_OFFS)('a date field and a title agree on %j', (text, date) => {
    const { parts, title } = readAll(`Pay ${text} rent`);
    expect(title).toBe('Pay rent');
    expect(parts).toMatchObject([{ kind: 'schedule', date }]);
  });

  test.each(REPEATS)('a date field and a title agree on %j (schedule %s)', (text, schedule, date) => {
    const { parts, title } = readAll(`Pay ${text} rent`, { schedule });
    expect(title).toBe('Pay rent');
    expect(parts).toMatchObject([{ kind: 'schedule', date }]);
  });

  test.each([
    ['Dentist on May 5', 'Dentist', 'on May 5', '2027-05-05'],
    ['Call plumber tomorrow.', 'Call plumber.', 'tomorrow', '2026-12-25'],
    ['Call Bob tomorrow, then Ann', 'Call Bob, then Ann', 'tomorrow', '2026-12-25'],
    ['Lunch 5 p.m.', 'Lunch', '5 p.m.', paris('2026-12-24T17:00')],
    ['Party on sat', 'Party', 'on sat', '2026-12-26'],
    ['Sweep sun', 'Sweep', 'sun', '2026-12-27'],
    ['Fix bug #12 tomorrow', 'Fix bug #12', 'tomorrow', '2026-12-25'],
    ['Report last monday', 'Report', 'last monday', '2026-12-21'],
    ['Look at tomorrow report', 'Look at report', 'tomorrow', '2026-12-25'],
    ['Leave from 5pm', 'Leave from', '5pm', paris('2026-12-24T17:00')],
    ['Visit from 5 may 2027', 'Visit from', '5 may 2027', '2027-05-05'],
  ])('%s', (text, title, part, value) => {
    expect(read(text)).toEqual([title, ['schedule', part, value]]);
  });

  test('a length counts with a date', () => {
    expect(readAll('Call Bob tomorrow 3pm for 30m').parts).toMatchObject([
      { kind: 'schedule', date: { value: paris('2026-12-25T15:00'), duration: 'PT30M' } },
    ]);
  });

  test('a length in weeks stays, with its date', () => {
    expect(read('Trip monday for 2 weeks')).toEqual(['Trip for 2 weeks', ['schedule', 'monday', '2026-12-28']]);
  });

  test.each([
    ['Gym every monday for 1h', 'Gym for 1h', 'every monday', 'repeats from 2026-12-28'],
    ['Gym every monday at 9am for 1h', 'Gym for 1h', 'every monday at 9am', `repeats from ${paris('2026-12-28T09:00')}`],
    ['Take pills every night at 9', 'Take pills', 'every night at 9', `repeats from ${paris('2026-12-24T21:00')}`],
    ['Water plants every week starting jan 11', 'Water plants', 'every week starting jan 11', 'repeats from 2027-01-11'],
    ['Water every 2 weeks on monday and friday at 9am starting jan 11', 'Water', 'every 2 weeks on monday and friday at 9am starting jan 11', `repeats from ${paris('2027-01-11T09:00')}`],
    ['Gym every friday 5pm', 'Gym', 'every friday 5pm', `repeats from ${paris('2026-12-25T17:00')}`],
    ['Gym every weekday 9:30 for 1h', 'Gym for 1h', 'every weekday 9:30', `repeats from ${paris('2026-12-25T09:30')}`],
    ['Gym every friday 5 p.m.', 'Gym', 'every friday 5 p.m.', `repeats from ${paris('2026-12-25T17:00')}`],
    ['Gym every friday 5 times', 'Gym 5 times', 'every friday', 'repeats from 2026-12-25'],
    ['Take pills every night at 12', 'Take pills', 'every night at 12', `repeats from ${paris('2026-12-25T00:00')}`],
    ['Pay on the 1st of every month', 'Pay', 'on the 1st of every month', 'repeats from 2027-01-01'],
    ['Pay the 1st of every month at 9am', 'Pay', 'the 1st of every month at 9am', `repeats from ${paris('2027-01-01T09:00')}`],
    ['Pay on the first of every month', 'Pay', 'on the first of every month', 'repeats from 2027-01-01'],
    ['Pay on the last day of every month', 'Pay', 'on the last day of every month', 'repeats from 2026-12-31'],
    ['Meet the 3rd friday of every month', 'Meet', 'the 3rd friday of every month', 'repeats from 2027-01-15'],
  ])('%s repeats', (text, title, part, value) => {
    expect(read(text)).toEqual([title, ['schedule', part, value]]);
  });

  test('a day of every month that isn\'t understood is text, not a repeat on another day', () => {
    for (const text of ['Pay on the 40th of every month', 'Pay at the middle of every month']) expect(read(text)).toEqual([text]);
  });

  test('a one-off right after "every" is text', () => {
    expect(read('Walk every morning at 9')).toEqual(['Walk every morning at 9']);
    expect(read('Walk every next friday')).toEqual(['Walk every next friday']);
  });

  test('"every week" takes its day and time from the schedule', () => {
    expect(read('Water every week', { schedule: paris('2026-12-26T09:00') })).toEqual([
      'Water',
      ['schedule', 'every week', `repeats from ${paris('2026-12-26T09:00')}`],
    ]);
  });

  test('where a repeat can\'t be set, it is text, and so are its words', () => {
    const repeats = false;
    for (const text of ['Gym every monday at 9am', 'Gym 2 weeks after I finish it', 'Gym by every friday', 'Gym deadline every friday', 'Pay on the 1st of every month']) {
      expect(read(text, { repeats })).toEqual([text]);
    }
    expect(read('Gym every monday tomorrow', { repeats })).toEqual(['Gym every monday', ['schedule', 'tomorrow', '2026-12-25']]);
  });

  test.each([
    ['Dentist on the 5th of may', 'Dentist', 'on the 5th of may', '2027-05-05'],
    ['Dentist on the 5 may', 'Dentist', 'on the 5 may', '2027-05-05'],
    ['Dentist on the first of may', 'Dentist', 'on the first of may', '2027-05-01'],
    ['Pay rent at the end of the month', 'Pay rent', 'at the end of the month', '2026-12-31'],
    ['Pay rent on the last day of the month', 'Pay rent', 'on the last day of the month', '2026-12-31'],
    ['Paint over the weekend', 'Paint', 'over the weekend', '2026-12-26'],
    ['Paint at the weekend', 'Paint', 'at the weekend', '2026-12-26'],
    ['Work on the Monday report', 'Work on the report', 'Monday', '2026-12-28'],
    ['Be at the 5pm meeting', 'Be at the meeting', '5pm', paris('2026-12-24T17:00')],
    ['Work on the next friday report', 'Work on the report', 'next friday', '2027-01-01'],
  ])('%s', (text, title, part, value) => {
    expect(read(text)).toEqual([title, ['schedule', part, value]]);
  });

  test('a fraction is a date only in {} and after by and due', () => {
    expect(read('Add 1/2 cup {1/2}')).toEqual(['Add 1/2 cup', ['deadline', '{1/2}', '2027-01-02']]);
    expect(read('Pay by 1/2')).toEqual(['Pay', ['deadline', 'by 1/2', '2027-01-02']]);
    expect(read('Pay due on 1/2')).toEqual(['Pay', ['deadline', 'due on 1/2', '2027-01-02']]);
    for (const text of ['Pay deadline 1/2', 'Renew prioritize 1/2', 'Paint start 1/2', 'Simmer 1/2 for 30m']) expect(read(text)).toEqual([text]);
    expect(read('Pay 1/2/2027')).toEqual(['Pay', ['schedule', '1/2/2027', '2027-01-02']]);
  });

  test.each(['00:30', '08:00', '12:00', '12:01', '15:00', '23:30'])("today's weekday is a week later and today's date is today, at %s", (hour) => {
    const local = `2026-12-24T${hour}`;
    expect(read('Paint fence start on thursday', { local })).toEqual(['Paint fence', ['schedule', 'start on thursday', '2026-12-31']]);
    expect(read('Paint fence by thursday', { local })).toEqual(['Paint fence', ['deadline', 'by thursday', '2026-12-31']]);
    expect(read('Paint fence this thursday', { local })).toEqual(['Paint fence', ['schedule', 'this thursday', '2026-12-24']]);
    expect(read('Wrap presents dec 24 at 9am', { local })).toEqual(['Wrap presents', ['schedule', 'dec 24 at 9am', paris('2026-12-24T09:00')]]);
    expect(read('Leap day party feb 29', { local })).toEqual(['Leap day party', ['schedule', 'feb 29', '2028-02-29']]);
  });
});

describe('a bare number before a day', () => {
  test.each([
    ['Finish chapter 12 tomorrow at 5pm', 'Finish chapter 12', 'tomorrow at 5pm', paris('2026-12-25T17:00')],
    ['Take bus 12 on friday 3pm', 'Take bus 12', 'on friday 3pm', paris('2026-12-25T15:00')],
    ['Order iPhone 17 next week', 'Order iPhone 17', 'next week', '2026-12-28'],
    ['Buy 10 tomorrow', 'Buy 10', 'tomorrow', '2026-12-25'],
    ['Buy 10, tomorrow', 'Buy 10,', 'tomorrow', '2026-12-25'],
    ['Buy 10 - tomorrow', 'Buy 10 -', 'tomorrow', '2026-12-25'],
    ['Buy 10 before friday', 'Buy 10 before', 'friday', '2026-12-25'],
    ['Room 12 friday', 'Room 12', 'friday', '2026-12-25'],
    ['Read chapter 7 this weekend', 'Read chapter 7', 'this weekend', '2026-12-26'],
    ['Buy 10 in 2 weeks', 'Buy 10', 'in 2 weeks', '2027-01-07'],
    ['Buy 10 day after tomorrow', 'Buy 10', 'day after tomorrow', '2026-12-26'],
    ['Buy 10 the day after tomorrow', 'Buy 10', 'the day after tomorrow', '2026-12-26'],
    ['Buy 10 on may 5', 'Buy 10', 'on may 5', '2027-05-05'],
    ['Buy 10 on 5 may', 'Buy 10', 'on 5 may', '2027-05-05'],
    ['Buy 10 on the 5th of may', 'Buy 10', 'on the 5th of may', '2027-05-05'],
    ['Buy 10 2027-01-05', 'Buy 10', '2027-01-05', '2027-01-05'],
    ['Buy 10 over the weekend', 'Buy 10', 'over the weekend', '2026-12-26'],
    ['10 tomorrow', '10', 'tomorrow', '2026-12-25'],
  ])('%s', (text, title, part, value) => {
    expect(read(text)).toEqual([title, ['schedule', part, value]]);
  });

  test.each([
    ['Lunch at 12 tomorrow', 'at 12 tomorrow', paris('2026-12-25T12:00')],
    ['Lunch 12:00 tomorrow', '12:00 tomorrow', paris('2026-12-25T12:00')],
    ['Lunch 3pm tomorrow', '3pm tomorrow', paris('2026-12-25T15:00')],
    ['Lunch 3 pm tomorrow', '3 pm tomorrow', paris('2026-12-25T15:00')],
    ['Lunch 9 in the morning tomorrow', '9 in the morning tomorrow', paris('2026-12-25T09:00')],
    ['Lunch 12 may', '12 may', '2027-05-12'],
    ['Lunch 12 of may', '12 of may', '2027-05-12'],
    ['Lunch 12 days from now', '12 days from now', '2027-01-05'],
    ['Lunch tomorrow at 12', 'tomorrow at 12', paris('2026-12-25T12:00')],
  ])('still counts in %j', (text, part, value) => {
    expect(read(text)).toEqual(['Lunch', ['schedule', part, value]]);
  });

  test('after "by" and the like it isn\'t the title\'s, and is a time', () => {
    expect(read('Submit by 12 tomorrow')).toEqual(['Submit', ['deadline', 'by 12 tomorrow', paris('2026-12-25T12:00')]]);
    expect(read('Submit {12 tomorrow}')).toEqual(['Submit', ['deadline', '{12 tomorrow}', paris('2026-12-25T12:00')]]);
    expect(read('Paint start 10 tomorrow')).toEqual(['Paint', ['schedule', 'start 10 tomorrow', paris('2026-12-25T10:00')]]);
  });

  test('after an opening bracket, all of it is text', () => {
    expect(read('Version (12 friday)')).toEqual(['Version (12 friday)']);
  });

  test('that ends an old title stays there', () => {
    const tomorrow = ['schedule', 'tomorrow', '2026-12-25'];
    expect(readEdited('Order iPhone 17‹ tomorrow›')).toEqual(['Order iPhone 17', tomorrow]);
    expect(readEdited('Install Windows 11‹ tomorrow›')).toEqual(['Install Windows 11', tomorrow]);
    expect(readEdited('Review PR 18‹ next friday›')).toEqual(['Review PR 18', ['schedule', 'next friday', '2027-01-01']]);
    expect(readEdited('Review PR 18‹ by friday›')).toEqual(['Review PR 18', ['deadline', 'by friday', '2026-12-25']]);
  });
});

describe('a time that its day or repeat can\'t take', () => {
  test('a time range goes with "next friday"', () => {
    expect(readAll('Meeting next friday 3pm to 5pm')).toMatchObject({
      title: 'Meeting',
      parts: [{ kind: 'schedule', date: { value: paris('2027-01-01T15:00'), duration: 'PT2H' } }],
    });
    expect(readAll('Meeting next monday 10am-11am')).toMatchObject({
      title: 'Meeting',
      parts: [{ kind: 'schedule', date: { value: paris('2026-12-28T10:00'), duration: 'PT1H' } }],
    });
  });

  test.each([
    ['Standup every weekday 9:30-9:45', 'Standup 9:30-9:45', 'every weekday', 'repeats from 2026-12-24'],
    ['Standup every weekday 9:30 to 9:45', 'Standup to 9:45', 'every weekday 9:30', `repeats from ${paris('2026-12-25T09:30')}`],
    ['Gym every monday, 5pm', 'Gym, 5pm', 'every monday', 'repeats from 2026-12-28'],
    ['Gym every tuesday morning at 9', 'Gym morning at 9', 'every tuesday', 'repeats from 2026-12-29'],
    ['Call Bob 3pm tomorrow 5pm', 'Call Bob 5pm', '3pm tomorrow', paris('2026-12-25T15:00')],
    ['Call Bob next friday 3pm at 5pm', 'Call Bob at 5pm', 'next friday 3pm', paris('2027-01-01T15:00')],
  ])('%s', (text, title, part, value) => {
    expect(read(text)).toEqual([title, ['schedule', part, value]]);
  });

  test('nor does what is left of a range set the schedule beside a deadline', () => {
    const deadline = ['deadline', 'by friday 3pm', paris('2026-12-25T15:00')];
    expect(read('Submit by friday 3pm to 5pm')).toEqual(['Submit to 5pm', deadline]);
    expect(read('Submit by friday 3pm - 5pm')).toEqual(['Submit - 5pm', deadline]);
  });

  test('where a repeat can\'t be set, its range is text as well', () => {
    expect(read('Standup every weekday 9:30-9:45', { repeats: false })).toEqual(['Standup every weekday 9:30-9:45']);
  });

  test('another day after it still counts, and so does a time after other words', () => {
    expect(read('Report every monday tomorrow 3pm')).toEqual(['Report every monday', ['schedule', 'tomorrow 3pm', paris('2026-12-25T15:00')]]);
    expect(read('Prepare friday demo at 5pm')).toEqual(['Prepare friday demo', ['schedule', 'at 5pm', paris('2026-12-24T17:00')]]);
    expect(read('Call at 3pm 5pm')).toEqual(['Call at 3pm', ['schedule', '5pm', paris('2026-12-24T17:00')]]);
  });
});

describe('what is between a day and what follows it', () => {
  test.each([
    ['Dentist next tuesday, 5 jan', 'Dentist', 'next tuesday, 5 jan', '2027-01-05'],
    ['Dentist next friday, 1 jan at 3pm', 'Dentist', 'next friday, 1 jan at 3pm', paris('2027-01-01T15:00')],
    ['Call mom next friday, before 5pm', 'Call mom', 'next friday, before 5pm', paris('2027-01-01T17:00')],
    ['Meet Bob next friday, jan 1', 'Meet Bob', 'next friday, jan 1', '2027-01-01'],
    ['Call mom next week, 5pm', 'Call mom', 'next week, 5pm', paris('2026-12-28T17:00')],
    ['Dinner next friday, 9 people', 'Dinner, 9 people', 'next friday', '2027-01-01'],
    ['Call mom last friday, morning', 'Call mom, morning', 'last friday', '2026-12-18'],
  ])('a comma: %s', (text, title, part, value) => {
    expect(read(text)).toEqual([title, ['schedule', part, value]]);
  });

  test.each([
    ['Dinner friday around 7pm', 'Dinner', 'friday around 7pm', paris('2026-12-25T19:00')],
    ['Dinner friday about 7pm', 'Dinner', 'friday about 7pm', paris('2026-12-25T19:00')],
    ['Meet tomorrow around 5pm', 'Meet', 'tomorrow around 5pm', paris('2026-12-25T17:00')],
    ['Dinner next friday, around 7pm', 'Dinner', 'next friday, around 7pm', paris('2027-01-01T19:00')],
    ['Gym every monday around 5pm', 'Gym', 'every monday around 5pm', `repeats from ${paris('2026-12-28T17:00')}`],
    // Not said to be times.
    ['Ask Bob tomorrow about 12 invoices', 'Ask Bob about 12 invoices', 'tomorrow', '2026-12-25'],
  ])('"around" and "about": %s', (text, title, part, value) => {
    expect(read(text)).toEqual([title, ['schedule', part, value]]);
  });

  test.each([
    ['Call mom next friday before 5pm', 'Call mom before 5pm', 'next friday', '2027-01-01'],
    ['Call mom next friday after 5pm', 'Call mom after 5pm', 'next friday', '2027-01-01'],
    ['Dinner friday around 7 or 8pm', 'Dinner around 7 or 8pm', 'friday', '2026-12-25'],
    ['Call mom every monday before 5pm', 'Call mom before 5pm', 'every monday', 'repeats from 2026-12-28'],
    ['Call mom every monday at 9 or after 5pm', 'Call mom or after 5pm', 'every monday at 9', `repeats from ${paris('2026-12-28T09:00')}`],
  ])('where the day can\'t take the time, it stands: %s', (text, title, part, value) => {
    expect(read(text)).toEqual([title, ['schedule', part, value]]);
  });
});

describe('"from"', () => {
  test.each([
    ['Meeting from 3pm to 5pm', 'from 3pm to 5pm', '2026-12-24T15:00'],
    ['Meeting from friday 3pm to 5pm', 'from friday 3pm to 5pm', '2026-12-25T15:00'],
    ['Meeting friday from 3pm to 5pm', 'friday from 3pm to 5pm', '2026-12-25T15:00'],
    ['Meeting from next friday 3pm to 5pm', 'from next friday 3pm to 5pm', '2027-01-01T15:00'],
    ['Meeting from 3pm for 2h', 'from 3pm for 2h', '2026-12-24T15:00'],
  ])('goes with a date that has a length: %s', (text, part, value) => {
    expect(readAll(text)).toMatchObject({ title: 'Meeting', parts: [{ date: { value: paris(value), duration: 'PT2H' } }] });
    expect(read(text)).toEqual(['Meeting', ['schedule', part, paris(value)]]);
  });

  test('stays with any other', () => {
    expect(read('Leave from 5pm')).toEqual(['Leave from', ['schedule', '5pm', paris('2026-12-24T17:00')]]);
    expect(read('Away from monday')).toEqual(['Away from', ['schedule', 'monday', '2026-12-28']]);
    expect(read('Trip (from friday)')).toEqual(['Trip (from)', ['schedule', 'friday', '2026-12-25']]);
  });

  test('after an opening bracket, all of it is text', () => {
    expect(read('Trip (from friday 3pm to 5pm)')).toEqual(['Trip (from friday 3pm to 5pm)']);
  });
});

describe('a part of the day', () => {
  test.each([
    ['Call mom tomorrow morning', 'Call mom morning', 'tomorrow', '2026-12-25'],
    ['Call mom friday afternoon', 'Call mom afternoon', 'friday', '2026-12-25'],
    ['Call mom on friday night', 'Call mom night', 'on friday', '2026-12-25'],
    ['Call mom next friday evening', 'Call mom evening', 'next friday', '2027-01-01'],
    ['Call mom tomorrow in the morning', 'Call mom in the morning', 'tomorrow', '2026-12-25'],
    ['Gym every monday starting friday morning', 'Gym morning', 'every monday starting friday', 'repeats from 2026-12-28'],
    ['Call mom morning tomorrow', 'Call mom morning', 'tomorrow', '2026-12-25'],
    ['Call mom tomorrow, morning', 'Call mom, morning', 'tomorrow', '2026-12-25'],
    ['Call mom tomorrow - morning', 'Call mom - morning', 'tomorrow', '2026-12-25'],
    ['Call mom friday, evening', 'Call mom, evening', 'friday', '2026-12-25'],
    ['Call mom next friday, morning', 'Call mom, morning', 'next friday', '2027-01-01'],
    ['Call mom next week, morning', 'Call mom, morning', 'next week', '2026-12-28'],
    ['Call mom may 5 evening', 'Call mom evening', 'may 5', '2027-05-05'],
    ['Take out trash every tuesday night', 'Take out trash night', 'every tuesday', 'repeats from 2026-12-29'],
  ])('that sets no time stays: %s', (text, title, part, value) => {
    expect(read(text)).toEqual([title, ['schedule', part, value]]);
  });

  test('with a deadline and a prioritize date too', () => {
    expect(read('Call mom by friday evening')).toEqual(['Call mom evening', ['deadline', 'by friday', '2026-12-25']]);
    expect(read('Call mom prioritize friday morning')).toEqual(['Call mom morning', ['prioritize', 'prioritize friday', '2026-12-25']]);
  });

  test.each([
    ['Call mom tomorrow night at 9', 'tomorrow night at 9', '2026-12-25T21:00'],
    ['Call mom friday morning at 9', 'friday morning at 9', '2026-12-25T09:00'],
    ['Call mom tonight at 9', 'tonight at 9', '2026-12-24T21:00'],
  ])('that says which time goes with it: %s', (text, part, value) => {
    expect(read(text)).toEqual(['Call mom', ['schedule', part, paris(value)]]);
  });

  // The parser would take the time and not the day: 20:00 today.
  test('before a day, it is the title\'s', () => {
    expect(read('Movie night friday at 8pm')).toEqual(['Movie night', ['schedule', 'friday at 8pm', paris('2026-12-25T20:00')]]);
    expect(read('Movie night tomorrow at 9')).toEqual(['Movie night', ['schedule', 'tomorrow at 9', paris('2026-12-25T09:00')]]);
    expect(read('Movie night at 9')).toEqual(['Movie', ['schedule', 'night at 9', paris('2026-12-24T21:00')]]);
  });

  test('"tonight" is today', () => {
    expect(read('Call mom tonight')).toEqual(['Call mom', ['schedule', 'tonight', '2026-12-24']]);
  });
});

describe('deadlines and prioritize dates', () => {
  const friday = '2026-12-25';
  test.each([
    ['Finish report by friday', 'by friday'],
    ['Finish report due friday', 'due friday'],
    ['Finish report due on friday', 'due on friday'],
    ['Finish report due by friday', 'due by friday'],
    ['Finish report due by the friday', 'due by the friday'],
    ['Finish report by the 25th of december', 'by the 25th of december'],
    ['Finish report deadline friday', 'deadline friday'],
    ['Finish report deadline on friday', 'deadline on friday'],
    ['Finish report Deadline: friday', 'Deadline: friday'],
    ['Finish report due: on friday', 'due: on friday'],
    ['Finish report deadline : friday', 'deadline : friday'],
    ['Finish {friday} report', '{friday}'],
    ['by friday Finish report', 'by friday'],
    ['Due friday finish report', 'Due friday'],
    ['Deadline friday finish report', 'Deadline friday'],
  ])('%s', (text, part) => {
    const [title, ...parts] = read(text) as [string, ...unknown[]];
    expect(title.toLowerCase()).toBe('finish report');
    expect(parts).toEqual([['deadline', part, friday]]);
  });

  test.each([
    ['Renew passport prioritize friday', 'prioritize friday'],
    ['Renew passport prioritise friday', 'prioritise friday'],
    ['Renew passport prioritize on friday', 'prioritize on friday'],
    ['Renew passport prioritize: friday', 'prioritize: friday'],
    ['Prioritize on friday renew passport', 'Prioritize on friday'],
  ])('%s', (text, part) => {
    const [title, ...parts] = read(text) as [string, ...unknown[]];
    expect(title.toLowerCase()).toBe('renew passport');
    expect(parts).toEqual([['prioritize', part, friday]]);
  });

  test('with a time', () => {
    expect(read('Submit form due on Saturday at 5pm')).toEqual(['Submit form', ['deadline', 'due on Saturday at 5pm', paris('2026-12-26T17:00')]]);
    expect(read('Submit form by 5pm')).toEqual(['Submit form', ['deadline', 'by 5pm', paris('2026-12-24T17:00')]]);
    expect(read('Submit form due at 5pm')).toEqual(['Submit form', ['deadline', 'due at 5pm', paris('2026-12-24T17:00')]]);
    expect(read('Submit form prioritize friday 5pm')).toEqual(['Submit form', ['prioritize', 'prioritize friday 5pm', paris('2026-12-25T17:00')]]);
  });

  test.each([
    ['by the end of the month', '2026-12-31'],
    ['due at the end of the month', '2026-12-31'],
    ['deadline on the 5th of may', '2027-05-05'],
    ['by the weekend', '2026-12-26'],
    ['by in 2 weeks', '2027-01-07'],
  ])('%s', (text, value) => {
    expect(read(`Pay rent ${text}`)).toEqual(['Pay rent', ['deadline', text, value]]);
  });

  test('a length after a deadline stays text', () => {
    expect(read('Finish report by friday for 2h')).toEqual(['Finish report for 2h', ['deadline', 'by friday', friday]]);
    expect(read('Finish report prioritize friday for 2h')).toEqual(['Finish report for 2h', ['prioritize', 'prioritize friday', friday]]);
    expect(read('Finish report {friday for 2h}')).toEqual(['Finish report {friday for 2h}']);
  });

  test('a repeat is no deadline', () => {
    for (const text of ['Report by every friday', 'Report due every friday', 'Report due: on every friday', 'Report by the 1st of every month', 'Report {every monday}']) {
      expect(read(text)).toEqual([text]);
    }
    const repeat = ['schedule', 'every friday', 'repeats from 2026-12-25'];
    expect(read('Review deadline every friday')).toEqual(['Review deadline', repeat]);
    expect(read('Decide prioritize every friday')).toEqual(['Decide prioritize', repeat]);
    expect(read('Deadline: every friday')).toEqual(['Deadline:', repeat]);
  });

  test('braces that hold no date are text, dates and names in them too', () => {
    expect(read('Fix {tomorrow maybe} bug')).toEqual(['Fix {tomorrow maybe} bug']);
    expect(read('Fix {see @phone} bug')).toEqual(['Fix {see @phone} bug']);
    expect(read('Fix {2 weeks} bug')).toEqual(['Fix {2 weeks} bug']);
    expect(read('Fix {} bug')).toEqual(['Fix {} bug']);
    expect(read('File taxes {April 15')).toEqual(['File taxes {April 15']);
  });

  test('dismissed ones are no schedules', () => {
    expect(readDismissed('Finish report by friday', 'by friday')).toEqual(['Finish report by friday']);
    expect(readDismissed('File taxes {April 15}', '{April 15}')).toEqual(['File taxes {April 15}']);
    expect(readDismissed('Renew prioritize friday', 'prioritize friday')).toEqual(['Renew prioritize friday']);
    expect(readDismissed('Draft by monday, final by friday', 'by friday')).toEqual([
      'Draft, final by friday',
      ['deadline', 'by monday', '2026-12-28'],
    ]);
    // Overruled by a chip: only for its own kind.
    const text = 'Finish report deadline friday';
    expect(read(text, { fresh: (kind) => kind !== 'deadline' })).toEqual([text]);
  });

  test('a word with no date after it is text', () => {
    expect(read('Deadline list tomorrow')).toEqual(['Deadline list', ['schedule', 'tomorrow', '2026-12-25']]);
    expect(read('Prioritize list tomorrow')).toEqual(['Prioritize list', ['schedule', 'tomorrow', '2026-12-25']]);
  });

  test('tomorrow by friday sets both', () => {
    expect(read('Paint tomorrow by friday')).toEqual(['Paint', ['schedule', 'tomorrow', '2026-12-25'], ['deadline', 'by friday', friday]]);
  });

  test('all three dates in one title', () => {
    expect(read('Paint fence start on thursday prioritize on friday deadline next week')).toEqual([
      'Paint fence',
      ['schedule', 'start on thursday', '2026-12-31'],
      ['prioritize', 'prioritize on friday', friday],
      ['deadline', 'deadline next week', '2027-01-01'],
    ]);
  });
});

describe('after an opening quote or bracket', () => {
  // Straight and curly quotes, guillemets, a low quote, and brackets; the closing one doesn't matter.
  const marks = [['(', ')'], ['[', ']'], ['"', '"'], ["'", "'"], ['“', '”'], ['‘', '’'], ['„', '“'], ['«', '»'], ['‹', '›'], ['「', '」'], ['{', ''], ['("', '")']] as const;

  describe.each(marks)('%s … %s', (open, close) => {
    test.each([
      'friday',
      'on friday',
      'at 5pm',
      'in 2 weeks',
      'on the 5th of may',
      'on the weekend',
      'at the weekend',
      'over the weekend',
      'at the end of the month',
      'every friday',
      'on the 15th of every month',
      'by friday',
      'by the 5th of may',
      'by 1/2',
      'by every friday',
      'By Friday',
      'by: friday',
      'due friday',
      'due on friday',
      'due by friday at 5pm',
      'due on the 5th of may',
      'due every friday',
      'deadline friday',
      'deadline: friday',
      'deadline next week',
      'prioritize friday',
      'prioritize on friday',
      'prioritise friday',
      'start friday',
      'start on friday',
      'starting friday',
      'starting on the 5th of may',
    ])('%s stays text', (phrase) => {
      const text = `Pay ${open}${phrase}${close}`;
      expect(read(text)).toEqual([text]);
      expect(read(`${text} rent`)).toEqual([`${text} rent`]);
    });

    test('a date further inside counts', () => {
      expect(read(`Trip ${open}see tomorrow${close}`)).toEqual([`Trip ${open}see${close}`, ['schedule', 'tomorrow', '2026-12-25']]);
      expect(read(`Trip ${open}see bob by friday${close}`)).toEqual([`Trip ${open}see bob${close}`, ['deadline', 'by friday', '2026-12-25']]);
    });

    test('a date outside still counts', () => {
      const title = `Pay ${open}by friday${close} and call bob`;
      expect(read(`${title} tomorrow`)).toEqual([title, ['schedule', 'tomorrow', '2026-12-25']]);
    });
  });

  test('braces around a date are a deadline', () => {
    expect(read('Pay {friday}')).toEqual(['Pay', ['deadline', '{friday}', '2026-12-25']]);
  });

  test('a word in quotes of its own says nothing about the date after it', () => {
    expect(read('Read "By" friday')).toEqual(['Read "By"', ['schedule', 'friday', '2026-12-25']]);
  });

  test('where such a word is an ordinary one, the date after it is further inside', () => {
    // Before a repeat, as what the task is, and when it was in the title before.
    expect(read('Review (deadline every friday)')).toEqual(['Review (deadline)', ['schedule', 'every friday', 'repeats from 2026-12-25']]);
    expect(read('“Start Monday report”')).toEqual(['“Start report”', ['schedule', 'Monday', '2026-12-28']]);
    expect(readEdited('Pay (deadline ‹friday›)')).toEqual(['Pay (deadline)', ['schedule', 'friday', '2026-12-25']]);
    expect(readEdited('Pay (by ‹friday›)')).toEqual(['Pay (by friday)']);
  });
});

describe('start', () => {
  const monday = '2026-12-28';
  test.each([
    ['Paint fence start monday', 'Paint fence', 'start monday'],
    ['Paint fence starting monday', 'Paint fence', 'starting monday'],
    ['Paint fence start on monday', 'Paint fence', 'start on monday'],
    ['Paint fence starting on monday', 'Paint fence', 'starting on monday'],
    ['Paint fence start: monday', 'Paint fence', 'start: monday'],
    ['Paint fence start on the 28th of december', 'Paint fence', 'start on the 28th of december'],
    ['Start on monday paint fence', 'paint fence', 'Start on monday'],
    ['Starting monday paint fence', 'paint fence', 'Starting monday'],
    ['Kids start school monday', 'Kids start school', 'monday'],
    ['Start Monday report', 'Start report', 'Monday'],
    ['Remind Bob to start monday', 'Remind Bob to start', 'monday'],
    ['Remind Bob to start on monday', 'Remind Bob to start', 'on monday'],
    ['Plan and start monday', 'Plan and start', 'monday'],
    ['Stop or start monday', 'Stop or start', 'monday'],
    ['Stop & start monday', 'Stop & start', 'monday'],
    ['Paint and starting monday', 'Paint and', 'starting monday'],
  ])('%s', (text, title, part) => {
    expect(read(text)).toEqual([title, ['schedule', part, monday]]);
  });

  test('with a time and a length', () => {
    expect(readAll('Paint fence start monday 3pm for 2h')).toMatchObject({
      title: 'Paint fence',
      parts: [{ kind: 'schedule', date: { value: paris('2026-12-28T15:00'), duration: 'PT2H' } }],
    });
  });

  test('before a repeat it is text', () => {
    expect(read('start every monday')).toEqual(['start', ['schedule', 'every monday', 'repeats from 2026-12-28']]);
    expect(read('Paint starting every monday')).toEqual(['Paint starting', ['schedule', 'every monday', 'repeats from 2026-12-28']]);
  });

  test('it counts like any other schedule, the last one', () => {
    expect(read('Paint start monday or tomorrow')).toEqual(['Paint start monday or', ['schedule', 'tomorrow', '2026-12-25']]);
  });

  test('"prioritize" can be the task too', () => {
    expect(read('Prioritize friday tasks')).toEqual(['Prioritize tasks', ['schedule', 'friday', '2026-12-25']]);
    expect(read('Decide what to prioritize next week')).toEqual(['Decide what to prioritize', ['schedule', 'next week', '2026-12-28']]);
    expect(read('Sort and prioritize on friday')).toEqual(['Sort and prioritize', ['schedule', 'on friday', '2026-12-25']]);
    expect(read('Decide what to prioritize by friday')).toEqual(['Decide what to prioritize', ['deadline', 'by friday', '2026-12-25']]);
  });

  test('it is the first word once lists and tags are out', () => {
    expect(read('#Home Start monday report')).toEqual(['Start report', ['list', '#Home', 'home'], ['schedule', 'monday', '2026-12-28']]);
    expect(read('#Home @phone Prioritize friday tasks')).toEqual([
      'Prioritize tasks',
      ['list', '#Home', 'home'],
      ['tag', '@phone', 'phone'],
      ['schedule', 'friday', '2026-12-25'],
    ]);
    expect(read('#Nope Start monday report')).toEqual(['#Nope report', ['schedule', 'Start monday', '2026-12-28']]);
    expect(read('- Start monday report')).toEqual(['- Start report', ['schedule', 'monday', '2026-12-28']]);
  });

  test('dismissed, it stays with its date', () => {
    expect(readDismissed('Paint fence start on monday', 'start on monday')).toEqual(['Paint fence start on monday']);
  });
});

describe('next week', () => {
  // Thursday, December 24th.
  describe.each([
    [1, '2026-12-28'],
    [7, '2026-12-27'],
    [6, '2026-12-26'],
  ])('with weeks starting on day %i', (weekStart, first) => {
    test('starts on its first day', () => {
      expect(read('Pay next week', { weekStart })).toEqual(['Pay', ['schedule', 'next week', first]]);
      expect(read('Pay start next week', { weekStart })).toEqual(['Pay', ['schedule', 'start next week', first]]);
      expect(read('Pay prioritize next week', { weekStart })).toEqual(['Pay', ['prioritize', 'prioritize next week', first]]);
      expect(read('Pay next week at 5pm', { weekStart })).toEqual(['Pay', ['schedule', 'next week at 5pm', paris(`${first}T17:00`)]]);
    });

    test.each(['by next week', 'due next week', 'deadline next week', '{next week}'])('%s is its Friday', (text) => {
      expect(read(`Pay ${text}`, { weekStart })).toEqual(['Pay', ['deadline', text, '2027-01-01']]);
      const timed = text.replace('week', 'week at 5pm');
      expect(read(`Pay ${timed}`, { weekStart })).toEqual(['Pay', ['deadline', timed, paris('2027-01-01T17:00')]]);
    });

    test.each(['21', '22', '23', '24', '25', '26', '27'])('from December %s, a deadline is in the week the schedule starts', (day) => {
      const at = { weekStart, local: `2026-12-${day}T15:00` };
      const [, [, , start]] = read('Pay next week', at) as [string, string[]];
      const [, [, , due]] = read('Pay by next week', at) as [string, string[]];
      const friday = Temporal.PlainDate.from(due as string);
      expect(friday.dayOfWeek).toBe(5);
      expect(Temporal.PlainDate.from(start as string).until(friday).days).toBe((5 - weekStart + 7) % 7);
    });
  });
});

describe('only the last one of each kind counts', () => {
  test('Send Monday report tomorrow', () => {
    expect(read('Send Monday report tomorrow')).toEqual(['Send Monday report', ['schedule', 'tomorrow', '2026-12-25']]);
  });

  test('an earlier date comes back when the last is dismissed or deleted, and can be dismissed too', () => {
    const text = 'Call doctor about Tuesday appointment tomorrow';
    const tuesday = ['Call doctor about appointment', ['schedule', 'Tuesday', '2026-12-29']];
    expect(read('Call doctor about Tuesday appointment')).toEqual(tuesday);
    expect(read(text)).toEqual(['Call doctor about Tuesday appointment', ['schedule', 'tomorrow', '2026-12-25']]);
    expect(readDismissed(text, 'tomorrow')).toEqual(['Call doctor about appointment tomorrow', tuesday[1]]);
    expect(readDismissed(text, 'tomorrow', 'Tuesday')).toEqual([text]);
  });

  test('deadlines', () => {
    const text = 'Draft {monday} and final by friday';
    expect(read(text)).toEqual(['Draft {monday} and final', ['deadline', 'by friday', '2026-12-25']]);
    expect(readDismissed(text, 'by friday')).toEqual(['Draft and final by friday', ['deadline', '{monday}', '2026-12-28']]);
    expect(readDismissed(text, 'by friday', '{monday}')).toEqual([text]);
  });

  test('prioritize dates', () => {
    expect(read('Pay prioritize monday prioritize friday')).toEqual(['Pay prioritize monday', ['prioritize', 'prioritize friday', '2026-12-25']]);
  });

  test('lists', () => {
    const text = 'Sweep #Home floor #Garage';
    expect(read(text)).toEqual(['Sweep #Home floor', ['list', '#Garage', 'garage']]);
    expect(readDismissed(text, '#Garage')).toEqual(['Sweep floor #Garage', ['list', '#Home', 'home']]);
    expect(readDismissed(text, '#Garage', '#Home')).toEqual([text]);
  });

  test('all tags count', () => {
    const tags = [PHONE, { id: 'errand', title: 'errand' }];
    expect(read('Call @phone Bob @errand', { tags })).toEqual(['Call Bob', ['tag', '@phone', 'phone'], ['tag', '@errand', 'errand']]);
  });
});

describe('editing a title', () => {
  test('only what is new counts', () => {
    expect(readEdited('R‹ea›d Tomorrow and Tomorrow')).toEqual(['Read Tomorrow and Tomorrow']);
    expect(readEdited('Read Tomorrow and ‹T›omorrow')).toEqual(['Read Tomorrow and', ['schedule', 'Tomorrow', '2026-12-25']]);
    expect(readEdited('Sweep #Home @phone {friday} by friday and ‹now and then›')).toEqual([
      'Sweep #Home @phone {friday} by friday and and then',
      ['schedule', 'now', paris('2026-12-24T15:00')],
    ]);
  });

  test('of old and new dates, the last new one counts', () => {
    expect(readEdited('‹friday› Meet tomorrow')).toEqual(['Meet tomorrow', ['schedule', 'friday', '2026-12-25']]);
  });

  test('a new word joins an old date', () => {
    expect(readEdited('Meet tomorrow‹ 3pm›')).toEqual(['Meet', ['schedule', 'tomorrow 3pm', paris('2026-12-25T15:00')]]);
  });

  test('an old "by" or "due" still makes a deadline', () => {
    expect(readEdited('Finish by‹ friday›')).toEqual(['Finish', ['deadline', 'by friday', '2026-12-25']]);
    expect(readEdited('Finish due‹ friday›')).toEqual(['Finish', ['deadline', 'due friday', '2026-12-25']]);
  });

  test.each(['deadline', 'prioritize', 'start', 'starting'])('an old "%s" is text, and the date is read alone', (word) => {
    expect(readEdited(`Extend ${word}‹ tomorrow›`)).toEqual([`Extend ${word}`, ['schedule', 'tomorrow', '2026-12-25']]);
    expect(readEdited(`Extend ${word}‹ on friday›`)).toEqual([`Extend ${word}`, ['schedule', 'on friday', '2026-12-25']]);
  });

  test.each([
    ['deadline', 'deadline'],
    ['prioritize', 'prioritize'],
    ['start', 'schedule'],
  ])('a dismissed "%s" isn\'t old: typing in its date gives it back', (word, kind) => {
    const text = `Report ${word} friday`;
    const fresh = (_kind: TitlePartKind, index: number) => index === text.length - 1;
    expect(read(text, { fresh })).toEqual(['Report', [kind, `${word} friday`, '2026-12-25']]);
    // The same letter typed in a title that was there before.
    expect(read(text, { fresh, old: (index) => index < text.length - 1 })).toEqual([`Report ${word}`, ['schedule', 'friday', '2026-12-25']]);
  });

  test('a new one takes an old date', () => {
    expect(readEdited('Report ‹deadline› friday')).toEqual(['Report', ['deadline', 'deadline friday', '2026-12-25']]);
    expect(readEdited('Report ‹start› friday')).toEqual(['Report', ['schedule', 'start friday', '2026-12-25']]);
    expect(readEdited('Report ‹prioritize› friday')).toEqual(['Report', ['prioritize', 'prioritize friday', '2026-12-25']]);
  });
});

describe('lists and tags', () => {
  const lists = [HOME, HOME_GARAGE];

  test('Call plumber tomorrow at 3pm #Home @phone', () => {
    expect(read('Call plumber tomorrow at 3pm #Home @phone')).toEqual([
      'Call plumber',
      ['schedule', 'tomorrow at 3pm', paris('2026-12-25T15:00')],
      ['list', '#Home', 'home'],
      ['tag', '@phone', 'phone'],
    ]);
  });

  test('the longest name that fits', () => {
    expect(read('Sweep floor #Home Garage today', { lists })).toEqual([
      'Sweep floor',
      ['list', '#Home Garage', 'home-garage'],
      ['schedule', 'today', '2026-12-24'],
    ]);
    expect(read('Sweep floor #Home Garage today', { lists: [HOME] })).toEqual([
      'Sweep floor Garage',
      ['list', '#Home', 'home'],
      ['schedule', 'today', '2026-12-24'],
    ]);
    expect(read('Sweep #Home Garages', { lists })).toEqual(['Sweep Garages', ['list', '#Home', 'home']]);
  });

  test('in any case, however its letters were composed', () => {
    const cafe = { id: 'cafe', title: 'Caf\u00e9' };
    expect(read('Sweep #CAFE\u0301 now', { lists: [cafe] })).toEqual(['Sweep', ['list', '#CAFE\u0301', 'cafe'], ['schedule', 'now', paris('2026-12-24T15:00')]]);
  });

  test('up to a space, the end, or punctuation before one of them', () => {
    expect(read('Sweep #Home, then rest')).toEqual(['Sweep, then rest', ['list', '#Home', 'home']]);
    expect(read('Sweep #Home.')).toEqual(['Sweep.', ['list', '#Home', 'home']]);
    expect(read('Sweep #Home...')).toEqual(['Sweep...', ['list', '#Home', 'home']]);
    for (const text of ['Sweep #Homes', 'Sweep #Home-made', 'Sweep #Home/Garage', 'Sweep a#Home', 'Sweep # Home', 'Sweep #Shed', 'Sweep @Home']) {
      expect(read(text)).toEqual([text]);
    }
  });

  test('a date in a name is part of it', () => {
    const today = { id: 'today', title: 'Today' };
    expect(read('Sweep #Today', { lists: [today] })).toEqual(['Sweep', ['list', '#Today', 'today']]);
    expect(readDismissed('Sweep #Home', '#Home')).toEqual(['Sweep #Home']);
    expect(read('Sweep #Today')).toEqual(['Sweep #Today']);
  });

  describe('shared by several', () => {
    const shared = { lists: [HOME, { id: 'other-home', title: 'home' }, GARAGE] };
    const ambiguous = (text: string, options: Options) => readAll(text, options).ambiguous;

    test('is not guessed', () => {
      expect(readAll('Sweep #Home tomorrow', shared)).toMatchObject({
        title: 'Sweep #Home',
        parts: [{ kind: 'schedule' }],
        ambiguous: [{ start: 6, end: 11, kind: 'list' }],
      });
      expect(ambiguous('Call @phone', { tags: [PHONE, { id: 'other-phone', title: 'Phone' }] })).toEqual([{ start: 5, end: 11, kind: 'tag' }]);
    });

    test('a date in the name is not read instead', () => {
      const lists = [{ id: 'a', title: 'Home Monday' }, { id: 'b', title: 'Home Monday' }];
      expect(readAll('Sweep #Home Monday', { lists })).toMatchObject({ parts: [], ambiguous: [{ start: 6, end: 18 }] });
    });

    test('is settled once picked, dismissed or old', () => {
      const text = 'Sweep #Home';
      const picked: PickedName[] = [{ start: 6, end: 11, kind: 'list', name: { id: 'other-home' } }];
      expect(ambiguous(text, { ...shared, picked })).toEqual([]);
      expect(read(text, { ...shared, picked })).toEqual(['Sweep', ['list', '#Home', 'other-home']]);
      expect(ambiguous(text, { ...shared, ...dismissing(text, '#Home') })).toEqual([]);
      expect(ambiguous(text, { ...shared, fresh: () => false })).toEqual([]);
    });

    test('is nothing to choose when a later list counts', () => {
      expect(readAll('Sweep #Home #Garage', shared)).toMatchObject({ parts: [{ kind: 'list', name: { id: 'garage' } }], ambiguous: [] });
      expect(readAll('Sweep #Garage #Home', shared)).toMatchObject({ parts: [{ name: { id: 'garage' } }], ambiguous: [{ start: 14, end: 19 }] });
    });
  });

  describe('picked from the menu', () => {
    test('is read before everything else', () => {
      const text = 'Sweep #Home {friday} Garage tomorrow';
      const picked: PickedName[] = [{ start: 6, end: 27, kind: 'list', name: { create: 'Home {friday} Garage' } }];
      expect(read(text, { picked })).toEqual([
        'Sweep',
        ['list', '#Home {friday} Garage', 'new Home {friday} Garage'],
        ['schedule', 'tomorrow', '2026-12-25'],
      ]);
    });

    test('a shorter name than the longest that fits', () => {
      const picked: PickedName[] = [{ start: 6, end: 11, kind: 'list', name: { id: 'home' } }];
      expect(read('Sweep #Home Garage', { lists, picked })).toEqual(['Sweep Garage', ['list', '#Home', 'home']]);
    });

    test('overruled, or before a later list, it doesn\'t count', () => {
      const picked: PickedName[] = [{ start: 6, end: 11, kind: 'list', name: { id: 'home' } }];
      expect(read('Sweep #Home', { picked, fresh: (kind) => kind !== 'list' })).toEqual(['Sweep #Home']);
      expect(read('Sweep #Home #Garage', { picked })).toEqual(['Sweep #Home', ['list', '#Garage', 'garage']]);
    });
  });
});

describe('what is left', () => {
  test('nothing, when everything is a part', () => {
    expect(readAll('tomorrow #Home @phone by friday').title).toBe('');
    expect(readAll(' tomorrow ').title).toBe('');
  });

  test.each([
    ['Tomorrow, call Bob', 'call Bob'],
    ['Tomorrow: call Bob', 'call Bob'],
    ['Tomorrow; call Bob', 'call Bob'],
    ['Tomorrow. Call Bob', 'Call Bob'],
    ['#Home: sweep floor', 'sweep floor'],
    ['By friday, finish report', 'finish report'],
    ['Tomorrow, #Home: sweep floor', 'sweep floor'],
    ['Tomorrow.', ''],
    ['Tomorrow, .gitignore', '.gitignore'],
    ['Tomorrow .gitignore', '.gitignore'],
    ['Tomorrow! Call Bob', '! Call Bob'],
    ['Tomorrow... call Bob', '... call Bob'],
    ['Call Bob tomorrow, then Ann', 'Call Bob, then Ann'],
    ['🚀 tomorrow, launch', '🚀, launch'],
  ])('what is left of %j starts with a word', (text, title) => {
    expect(readAll(text).title).toBe(title);
  });

  test('spaces are tidied only where a part was', () => {
    expect(readAll('Buy  milk   tomorrow   at  the shop').title).toBe('Buy  milk at  the shop');
  });

  test('indexes are right after tabs, emoji and combining characters', () => {
    expect(read('🚀👩‍👩‍👧 e\u0301\tCall\u00a0Bob\ttomorrow  at 3pm\t#Home')).toEqual([
      '🚀👩‍👩‍👧 e\u0301\tCall\u00a0Bob',
      ['schedule', 'tomorrow  at 3pm', paris('2026-12-25T15:00')],
      ['list', '#Home', 'home'],
    ]);
  });

  test('nothing is read twice after characters that take two places', () => {
    expect(read(`${'🚀'.repeat(20)} {tomorrow}`)).toEqual(['🚀'.repeat(20), ['deadline', '{tomorrow}', '2026-12-25']]);
  });

  test('text over 2,000 characters is not read', () => {
    const long = `${'a'.repeat(1991)} tomorrow`;
    expect(read(long)).toHaveLength(2);
    expect(read(`a${long}`)).toEqual([`a${long}`]);
  });
});

test('a long title of ordinary words is read quickly', () => {
  const words = 'Ask the new neighbours at number 12 for a hand in the garden and on the roof, then buy a few plants and paint for the fence. ';
  const text = words.repeat(5).slice(0, 500);
  const began = performance.now();
  expect(read(text)).toEqual([text]);
  expect(performance.now() - began).toBeLessThan(500);
  const calls = vi.mocked(typedDates.parseDateInput).mock.calls.length;
  expect(calls).toBeGreaterThan(0);
  expect(calls).toBeLessThanOrEqual(200);
});

describe('nameAt', () => {
  /** With the caret at the | in the text. */
  const at = (marked: string) => nameAt(marked.replace('|', ''), marked.indexOf('|'));

  test.each<[string, ReturnType<typeof nameAt>]>([
    ['Fix #|', { kind: 'list', start: 4, query: '' }],
    ['Fix #Ho|', { kind: 'list', start: 4, query: 'Ho' }],
    ['Fix #H|ome', { kind: 'list', start: 4, query: 'H' }],
    ['Fix #| sink', { kind: 'list', start: 4, query: '' }],
    ['@pho|', { kind: 'tag', start: 0, query: 'pho' }],
    ['Fix #Home Ga|', { kind: 'list', start: 4, query: 'Home Ga' }],
    ['Fix #Home |', { kind: 'list', start: 4, query: 'Home ' }],
    ['Fix #Home @ph|', { kind: 'tag', start: 10, query: 'ph' }],
    ['Fix #Ho| @phone', { kind: 'list', start: 4, query: 'Ho' }],
    ['Fix #Home a@b|', { kind: 'list', start: 4, query: 'Home a@b' }],
    ['Fix |#Home', null],
    ['F|ix #Home', null],
    ['Fix # Home|', null],
    ['C#|', null],
    ['mail a@b|', null],
    ['Fix|', null],
    ['|', null],
  ])('%j', (marked, expected) => {
    expect(at(marked)).toEqual(expected);
  });
});

test('every kind is asked for freshness as itself', () => {
  const kinds = new Set<TitlePartKind>();
  readAll('Paint tomorrow by friday prioritize monday #Home @phone', {
    fresh: (kind) => {
      kinds.add(kind);
      return true;
    },
  });
  expect([...kinds].sort()).toEqual(['deadline', 'list', 'prioritize', 'schedule', 'tag']);
});
