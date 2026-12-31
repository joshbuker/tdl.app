// Typed dates: what the user types into a date field (docs/features/tasks/natural-language-entry.md,
// docs/design-decisions/typed-dates.md). Recurrences ("every monday at 9", "every! 2 weeks") are our
// own grammar; one-off dates go to chrono-node, of which only the parsed components are read, so
// time zones are ours alone. Phrases whose answer depends on the clock ("in 2 hours") or on the week
// start ("next friday", "next week") are ours too. Nothing here touches `Temporal` at module load.
import { casual, type ParsedResult } from 'chrono-node/en';
import { dateValueText, parseDateValue, parseDuration, startOfDay, todayIn } from './dates.ts';
import { firstOccurrence, WEEKDAYS, type MonthlyOn, type OccurrenceContext, type Recurrence, type Weekday } from './recurrence.ts';

export type DateInputField = 'schedule' | 'deadline' | 'prioritize';

export type ParsedDateInput =
  /** A stored date value (date or RFC 9557 date-time), with an optional ISO duration. */
  | { kind: 'date'; value: string; duration: string | null }
  /** `schedule` is `firstOccurrence` of the rule: what setting it will save. */
  | { kind: 'recurrence'; rule: Recurrence; schedule: string }
  | { kind: 'rejected'; code: 'recurrence-not-allowed' }
  | { kind: 'none' };

export type DateInputContext = OccurrenceContext & {
  /** ISO day 1–7 the week starts on. */
  weekStart: number;
  /** The task's current schedule, kept by a recurrence it is an occurrence of. */
  schedule: string | null;
};

type OneOff = Extract<ParsedDateInput, { kind: 'date' }>;
type Unit = 'day' | 'week' | 'month' | 'year';

const NONE: ParsedDateInput = { kind: 'none' };

/**
 * What typed text means in a date field: a one-off date, a recurrence (schedule only; elsewhere
 * rejected), or nothing understood. Text is understood only as a whole, so a title-like phrase
 * ("march on", "sat down") never becomes a date.
 */
export function parseDateInput(text: string, field: DateInputField, ctx: DateInputContext): ParsedDateInput {
  const input = normalized(text).replace(ABOUT, ' ');
  if (input === '') return NONE;
  if (looksRecurring(input)) {
    const parsed = parseRecurrence(input, ctx);
    if (parsed === null) return NONE;
    return field === 'schedule' ? parsed : { kind: 'rejected', code: 'recurrence-not-allowed' };
  }
  return parseOneOff(input, field, ctx) ?? NONE;
}

/** A length of time typed on its own ("45m", "2 h", "1 day", "an hour") as tasks store it (`PT45M`), or null when not understood. */
export function parseLength(text: string): string | null {
  const match = WHOLE_LENGTH.exec(normalized(text));
  return match === null ? null : matchedLength(match);
}

function normalized(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

// ---- Words.

const WEEKDAY_WORDS: Record<string, Weekday> = {
  monday: 'mon',
  mon: 'mon',
  tuesday: 'tue',
  tues: 'tue',
  tue: 'tue',
  wednesday: 'wed',
  wed: 'wed',
  thursday: 'thu',
  thurs: 'thu',
  thur: 'thu',
  thu: 'thu',
  friday: 'fri',
  fri: 'fri',
  saturday: 'sat',
  sat: 'sat',
  sunday: 'sun',
  sun: 'sun',
};

const MONTH_WORDS: Record<string, number> = {
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sept: 9,
  sep: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
};

const NTH_WORDS: Record<string, 1 | 2 | 3 | 4 | -1> = {
  first: 1,
  '1st': 1,
  second: 2,
  '2nd': 2,
  third: 3,
  '3rd': 3,
  fourth: 4,
  '4th': 4,
  last: -1,
};

/** A word table's entry, only its own: "constructor" or "__proto__" isn't a word in it. */
function lookup<T>(table: Record<string, T>, word: string): T | undefined {
  return Object.hasOwn(table, word) ? table[word] : undefined;
}

const UNIT = '(day|week|month|year)s?';
const COUNT = '(\\d{1,3}|other)';
const AFTER_COMPLETION = / after (?:i finish it|i complete it|completion|completing it)$/;
const OF_MONTH = '(?: of (?:the|every|each) month)?';

/** A weekday name, full names also as plurals ("mondays"). */
function weekday(word: string): Weekday | null {
  return lookup(WEEKDAY_WORDS, word) ?? (word.endsWith('days') ? (lookup(WEEKDAY_WORDS, word.slice(0, -1)) ?? null) : null);
}

/** "mon and thu", "monday, thursday and friday": the weekdays in ISO order, or null. */
function weekdayList(text: string): Weekday[] | null {
  const words = text.split(/\s*(?:,|&|\band\b)\s*/);
  const days = new Set<Weekday>();
  for (const word of words) {
    const day = weekday(word.trim());
    if (day === null) return null;
    days.add(day);
  }
  return WEEKDAYS.filter((d) => days.has(d));
}

function count(word: string | undefined): number | null {
  if (word === undefined) return 1;
  if (word === 'other') return 2;
  const n = Number(word);
  return n >= 1 && n <= 999 ? n : null;
}

function mod(a: number, n: number): number {
  return ((a % n) + n) % n;
}

// ---- Recurrences.

function looksRecurring(input: string): boolean {
  return (
    input === 'every' ||
    input.startsWith('every ') ||
    input.startsWith('every!') ||
    / after (?:i finish it|i complete it|completion|completing it)(?: |$)/.test(input) ||
    / of every month(?: |$)/.test(input)
  );
}

/** A time that can be nothing else, so it needs no "at": "every friday 5pm" and "every day 9:30", but not "every friday 5". */
const PLAIN_TIME = / (\d{1,2}(?::\d{2})? ?(?:[ap]m|[ap]\.m\.)|\d{1,2}:\d{2}|noon|midday|midnight)$/;

/** A rule at every 1; a weekly, monthly or yearly rule that names no day takes the given date's. Anchored later. */
type Shape = (dayFrom: Temporal.PlainDate) => Recurrence;

function parseRecurrence(input: string, ctx: DateInputContext): Extract<ParsedDateInput, { kind: 'recurrence' }> | null {
  // "… starting jan 11" or "… start on monday", then "… at 9am".
  // "The 1st of every month" is "every 1st of every month".
  let rest = input.startsWith('every') ? input : input.replace(/^(?:on )?(?:the )?(?=.+ of every month(?: |$))/, 'every ');
  let startText: string | null = null;
  const starting = / (?:start(?:ing)?(?: on)?|beginning|from) (.+)$/.exec(rest);
  if (starting) {
    startText = starting[1] as string;
    rest = rest.slice(0, starting.index);
  }
  let time: string | undefined;
  const at = / at (.+)$/.exec(rest) ?? PLAIN_TIME.exec(rest);
  if (at) {
    rest = rest.slice(0, at.index);
    const day = withoutNight(rest);
    const parsed = day === null ? parseTime(at[1] as string) : parseNightTime(at[1] as string);
    if (parsed === null) return null;
    time = parsed;
    rest = day ?? rest;
  }

  const after = afterCompletion(rest);
  if (after !== null) {
    if (startText !== null) return null;
    time ??= timeOfSchedule(ctx.schedule);
    const rule: Recurrence = { kind: 'afterCompletion', unit: after.unit, every: after.every, ...(time ? { time } : {}) };
    return { kind: 'recurrence', rule, schedule: firstOccurrence(rule, ctx.schedule, ctx) };
  }

  const fixed = /^every (.+)$/.exec(rest);
  if (!fixed) return null;
  const parsedShape = shape(fixed[1] as string);
  if (parsedShape === null) return null;

  // Where the cadence starts: today, or the typed start (its time too, when no "at" was given).
  const today = todayIn(ctx.timeZone, ctx.now);
  let startDate = today;
  let startCtx: OccurrenceContext = ctx;
  let schedule = ctx.schedule;
  if (startText !== null) {
    const start = parseOneOff(startText, 'schedule', { ...ctx, schedule: null });
    const value = start === null || start.duration !== null ? null : parseDateValue(start.value);
    if (value === null) return null;
    startDate = value.kind === 'date' ? value.date : value.at.withTimeZone(ctx.timeZone).toPlainDate();
    if (value.kind === 'dateTime' && time === undefined) time = value.at.withTimeZone(ctx.timeZone).toPlainTime().toString({ smallestUnit: 'minute' });
    schedule = null;
    if (Temporal.PlainDate.compare(startDate, today) > 0) startCtx = { now: startOfDay(startDate, ctx.timeZone), timeZone: ctx.timeZone };
  }

  // A repeat that names no day ("every week") takes the typed start's, else the schedule's, else today's.
  const scheduled = schedule === null ? null : parseDateValue(schedule);
  const dayFrom = scheduled === null ? startDate : scheduled.kind === 'date' ? scheduled.date : scheduled.at.toPlainDate();
  // It keeps the schedule's time too, unless one was typed.
  if (parsedShape.unnamed) time ??= timeOfSchedule(schedule);
  const base = { ...parsedShape.make(dayFrom), anchor: startDate.toString() } as Recurrence;
  const timed = time === undefined ? base : { ...base, time };
  // The anchor is the first occurrence's date, so "every other week" keeps the parity it starts on.
  const first = parseDateValue(firstOccurrence(timed, schedule, startCtx));
  if (first === null) return null;
  const anchor = (first.kind === 'date' ? first.date : first.at.toPlainDate()).toString();
  const rule = { ...timed, every: parsedShape.every, anchor } as Recurrence;
  return { kind: 'recurrence', rule, schedule: firstOccurrence(rule, schedule, startCtx) };
}

/** "every monday night" as "every monday", "every night" as "every day"; null when it names no night or evening. */
function withoutNight(text: string): string | null {
  const m = / (?:night|evening)s?$/.exec(text);
  if (!m) return null;
  const before = text.slice(0, m.index);
  return /^every!?(?: (?:other|\d{1,3}))?$/.test(before) ? `${before} day` : before;
}

/** The schedule's time of day in its own zone, 'HH:MM', or none for a date. */
function timeOfSchedule(schedule: string | null): string | undefined {
  const value = schedule === null ? null : parseDateValue(schedule);
  return value?.kind === 'dateTime' ? value.at.toPlainTime().toString({ smallestUnit: 'minute' }) : undefined;
}

/** "every! 2 weeks", "2 weeks after I finish it", "every week after completion". */
function afterCompletion(text: string): { unit: Unit; every: number } | null {
  let body: string;
  if (text.startsWith('every! ')) body = text.slice('every! '.length);
  else {
    const m = AFTER_COMPLETION.exec(text);
    if (!m) return null;
    body = text.slice(0, m.index).replace(/^every /, '');
  }
  const m = new RegExp(`^(?:(\\d{1,3}|other|a|an|one) )?${UNIT}$`).exec(body);
  if (!m) return null;
  const every = count(m[1] === 'a' || m[1] === 'an' || m[1] === 'one' ? undefined : m[1]);
  return every === null ? null : { unit: m[2] as Unit, every };
}

/** The part after "every": how often (`every`), the rule at every 1, and whether it names no day ("2 weeks"). */
function shape(body: string): { every: number; make: Shape; unnamed?: boolean } | null {
  // "day", "2 weeks", "other week on mon and thu", "3 months on the 15th", "year on 26 dec"
  const interval = new RegExp(`^(?:${COUNT} )?${UNIT}(?: on (.+))?$`).exec(body);
  if (interval) {
    const every = count(interval[1]);
    const unit = interval[2] as Unit;
    const on = interval[3];
    if (every === null) return null;
    const unnamed = on === undefined;
    switch (unit) {
      case 'day':
        return on === undefined ? { every, unnamed, make: () => ({ kind: 'fixed', unit: 'day', every: 1, anchor: '' }) } : null;
      case 'week': {
        const days = on === undefined ? null : weekdayList(on);
        if (on !== undefined && days === null) return null;
        return { every, unnamed, make: (dayFrom) => weekly(days ?? [WEEKDAYS[dayFrom.dayOfWeek - 1] as Weekday]) };
      }
      case 'month': {
        const monthly = on === undefined ? null : monthlyOn(on);
        if (on !== undefined && monthly === null) return null;
        return { every, unnamed, make: (dayFrom) => ({ kind: 'fixed', unit: 'month', every: 1, on: monthly ?? { day: dayFrom.day }, anchor: '' }) };
      }
      case 'year': {
        const day = on === undefined ? null : monthDay(on);
        if (on !== undefined && day === null) return null;
        return {
          every,
          unnamed,
          make: (dayFrom) => ({ kind: 'fixed', unit: 'year', every: 1, ...(day ?? { month: dayFrom.month, day: dayFrom.day }), anchor: '' }),
        };
      }
    }
  }
  if (body === 'weekday' || body === 'workday') return { every: 1, make: () => weekly(WEEKDAYS.slice(0, 5)) };
  if (body === 'weekend') return { every: 1, make: () => weekly(['sat', 'sun']) };
  // "monday", "other monday", "mon and thu"
  const other = body.startsWith('other ');
  const days = weekdayList(other ? body.slice('other '.length) : body);
  if (days !== null) return { every: other ? 2 : 1, make: () => weekly(days) };
  // "3rd friday", "last day", "31st"
  const monthly = monthlyOn(body);
  if (monthly !== null) return { every: 1, make: () => ({ kind: 'fixed', unit: 'month', every: 1, on: monthly, anchor: '' }) };
  // "dec 26", "26 dec"
  const day = monthDay(body);
  if (day !== null) return { every: 1, make: () => ({ kind: 'fixed', unit: 'year', every: 1, ...day, anchor: '' }) };
  return null;
}

function weekly(weekdays: Weekday[]): Recurrence {
  return { kind: 'fixed', unit: 'week', every: 1, weekdays, anchor: '' };
}

/** "the 15th", "last day", "the 3rd friday of the month". */
function monthlyOn(text: string): MonthlyOn | null {
  if (new RegExp(`^(?:the )?last day${OF_MONTH}$`).test(text)) return { last: true };
  const nth = new RegExp(`^(?:the )?(\\w+) (\\w+)${OF_MONTH}$`).exec(text);
  if (nth) {
    const n = lookup(NTH_WORDS, nth[1] as string);
    const day = lookup(WEEKDAY_WORDS, nth[2] as string);
    if (n !== undefined && day !== undefined) return { nth: n, weekday: day };
  }
  // Only with its month: "every second" is a length of time.
  const inWords = /^(first|second|third|fourth) of (?:the|every|each) month$/.exec(text);
  if (inWords) return { day: NTH_WORDS[inWords[1] as string] as number };
  const number = new RegExp(`^(?:the )?(\\d{1,2})(?:st|nd|rd|th)${OF_MONTH}$`).exec(text);
  if (number) {
    const day = Number(number[1]);
    return day >= 1 && day <= 31 ? { day } : null;
  }
  return null;
}

/** "dec 26", "26 dec", "december 26th", "26th of december". */
function monthDay(text: string): { month: number; day: number } | null {
  const monthFirst = /^([a-z]+) (\d{1,2})(?:st|nd|rd|th)?$/.exec(text);
  const dayFirst = /^(?:the )?(\d{1,2})(?:st|nd|rd|th)?(?: of)? ([a-z]+)$/.exec(text);
  const [monthWord, dayText] = monthFirst ? [monthFirst[1], monthFirst[2]] : dayFirst ? [dayFirst[2], dayFirst[1]] : [];
  if (monthWord === undefined) return null;
  const month = lookup(MONTH_WORDS, monthWord);
  const day = Number(dayText);
  // A leap year, so February 29 counts; the rule falls on the 28th in other years.
  if (month === undefined || day < 1 || day > Temporal.PlainDate.from({ year: 2024, month, day: 1 }).daysInMonth) return null;
  return { month, day };
}

// ---- One-off dates.

const AMOUNT = '(\\d{1,4}(?:\\.\\d+)?|a|an|one|half an?)';
const RELATIVE_UNIT = '(minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|months?|years?)';
const RELATIVE = new RegExp(`^(?:in ${AMOUNT} ?${RELATIVE_UNIT}|${AMOUNT} ?${RELATIVE_UNIT} (?:from now|later))$`);
/** A phrase that is ours but doesn't hold together: not understood, and not handed to chrono either. */
const REFUSED = Symbol('refused');
/** "next week", "next friday", "last friday" and "end of next week", with a time after or before it. */
const NAMED = '(end of next week|(?:on )?(?:next|last|past) \\w+)';
const NAMED_THEN_TIME = new RegExp(`^${NAMED}(?:(,?) (.+))?$`);
const TIME_THEN_NAMED = new RegExp(`^(.+) ${NAMED}$`);
/** "2 a" or "5 p", as in "Take 2 a day": chrono reads a time of day, but only "2 am" is one. */
const LONE_LETTER = /\d [ap](?![\w.])/;
/** What a time range starts and ends with: "thursday 3pm" and "5pm" in "thursday 3pm to 5pm". */
const RANGE = /^(.*\S) *(?:\bto\b|\buntil\b|\btill\b|\bthrough\b|[-–~〜]) *(.+)$/;
/** The weekday that "2 days after thursday" counts from. Those of a next or a last week are chrono's. */
const FROM_WEEKDAY = /(?<=\b(?:after|before) )(?:this )?([a-z]+)(?: this week)?\b(?! (?:of )?(?:next|last|past) )/;
const BARE_DAY = /(?<!\b(?:the|an?|one|\d+) )\bday (?:after tomorrow|before yesterday)\b/;
/** "Around" and "about" before what is clearly a time: "friday around 7pm" is at 7pm. "About 12" may be anything. */
const ABOUT = /(?<=\S) (?:at )?(?:around|about) (?=\d{1,2}(?::\d{2}| ?[ap]\.?m\b)|(?:noon|midday|midnight)\b)/;
const LENGTH = '(\\d{1,4}|a|an|one) ?(minutes?|mins?|m|hours?|hrs?|h|days?|d)';
const FOR = new RegExp(` for ${LENGTH}$`);
const WHOLE_LENGTH = new RegExp(`^${LENGTH}$`);

function parseOneOff(input: string, field: DateInputField, ctx: DateInputContext): OneOff | null {
  // "Day after tomorrow", which chrono takes only with "the".
  let text = input.replace(BARE_DAY, 'the $&');
  let duration: string | null = null;
  const forPart = FOR.exec(text);
  if (forPart) {
    duration = matchedLength(forPart);
    if (duration === null) return null;
    text = text.slice(0, forPart.index);
  }
  const value = relative(text, ctx) ?? named(text, field, ctx) ?? chronoDate(withoutOn(text), ctx);
  if (value === null || value === REFUSED) return null;
  if (value.duration !== null && duration !== null) return null;
  return { kind: 'date', value: value.value, duration: value.duration ?? duration };
}

type Found = { value: string; duration: string | null };

/**
 * "in 2 hours", "in 2h", "2 hours from now", "in 1.5 hours", "half an hour from now": from now, as
 * exact time (chrono would add wall-clock hours on a machine-local `Date`). "in 2 weeks", "3 days
 * later": from today in the account's zone.
 */
function relative(text: string, ctx: DateInputContext): Found | typeof REFUSED | null {
  const m = RELATIVE.exec(text);
  if (!m) return null;
  const amountWord = (m[1] ?? m[3]) as string;
  const unitWord = (m[2] ?? m[4]) as string;
  const unit = unitWord.startsWith('mo') ? 'month' : unitWord.startsWith('m') ? 'minute' : unitWord;
  const amount = /^\d/.test(amountWord) ? Number(amountWord) : amountWord.startsWith('half') ? 0.5 : 1;
  if (unit === 'minute' || unit.startsWith('h')) {
    const minutes = Math.round(unit === 'minute' ? amount : amount * 60);
    if (minutes < 1) return REFUSED;
    const at = ctx.now
      .toZonedDateTimeISO(ctx.timeZone)
      .add({ minutes })
      .round({ smallestUnit: 'minute', roundingMode: 'floor' });
    return { value: dateValueText({ kind: 'dateTime', at }), duration: null };
  }
  if (!Number.isInteger(amount) || amount < 1) return REFUSED;
  const today = todayIn(ctx.timeZone, ctx.now);
  const date = unit.startsWith('d')
    ? today.add({ days: amount })
    : unit.startsWith('w')
      ? today.add({ weeks: amount })
      : unit.startsWith('mo')
        ? today.add({ months: amount })
        : today.add({ years: amount });
  return { value: date.toString(), duration: null };
}

/** A day that `namedDay` knows, alone or with a time or a time range. */
function named(text: string, field: DateInputField, ctx: DateInputContext): Found | typeof REFUSED | null {
  const after = NAMED_THEN_TIME.exec(text);
  const date = after === null ? null : namedDay(after[1] as string, field, ctx);
  if (after !== null && date !== null) {
    if (after[3] === undefined) return { value: date.toString(), duration: null };
    const isAfterComma = after[2] === ',';
    // "Next friday, 9 people": chrono takes a number alone for a time only from 10 on, as in "friday, 12".
    const found = isAfterComma && /^\d{1,2}$/.test(after[3]) ? null : onDay(date, after[3], ctx.timeZone);
    if (found !== null) return found;
    // Not understood rather than handed to chrono, whose weeks start on Sunday, except "next friday, jan 1".
    return (isAfterComma ? dayWithDate(text, date, after[3], ctx) : null) ?? REFUSED;
  }
  const before = TIME_THEN_NAMED.exec(text);
  if (before === null) return null;
  const day = namedDay(before[2] as string, field, ctx);
  return day === null ? null : onDay(day, before[1] as string, ctx.timeZone);
}

/** "Next friday, jan 1", as chrono reads it, if it's on the day named before the comma or on that after it. */
function dayWithDate(text: string, day: Temporal.PlainDate, rest: string, ctx: DateInputContext): Found | null {
  const found = chronoDate(withoutOn(text), ctx);
  const dayOf = (value: string | undefined): string | undefined => value?.slice(0, 10);
  if (found === null) return null;
  const isOnDay = dayOf(found.value) === day.toString() || dayOf(found.value) === dayOf(chronoDate(rest, ctx)?.value);
  return isOnDay ? found : null;
}

/** A day at a time, or for a range of times ("3pm to 5pm"), as they were typed; null if they're neither. */
function onDay(date: Temporal.PlainDate, text: string, zone: string): Found | null {
  const time = parseTime(text.replace(/^at /, ''));
  if (time !== null) return { value: dateTimeText(date, time, zone), duration: null };
  const range = parseTimeRange(text);
  return range === null ? null : timeRange(date, range.start, rangeEnd(date, range.start, range.end), range.end, zone);
}

/**
 * "next friday", the Friday of next week by the week start setting; "last friday", the latest one
 * before today; "end of next week", its Friday, as the picker's button; and "next week", which is
 * when something starts, its first day, or must be done by, its Friday. Null for any other phrase.
 */
function namedDay(phrase: string, field: DateInputField, ctx: DateInputContext): Temporal.PlainDate | null {
  const today = todayIn(ctx.timeZone, ctx.now);
  const nextWeek = today.add({ days: mod(ctx.weekStart - today.dayOfWeek - 1, 7) + 1 });
  const ofNextWeek = (day: Weekday) => nextWeek.add({ days: mod(WEEKDAYS.indexOf(day) + 1 - ctx.weekStart, 7) });
  if (phrase === 'end of next week') return ofNextWeek('fri');
  if (phrase === 'next week') return field === 'deadline' ? ofNextWeek('fri') : nextWeek;
  const [which, word] = phrase.replace(/^on /, '').split(' ') as [string, string];
  const day = lookup(WEEKDAY_WORDS, word);
  if (day === undefined) return null; // "next month", "last week" and the like are chrono's
  if (which === 'next') return ofNextWeek(day);
  return today.subtract({ days: mod(today.dayOfWeek - WEEKDAYS.indexOf(day) - 2, 7) + 1 });
}

/** "on may 5" without its "on", which chrono takes only before a weekday or a day ("on 5 may"). */
function withoutOn(text: string): string {
  const month = /^on ([a-z]+)\b/.exec(text)?.[1];
  return month !== undefined && lookup(MONTH_WORDS, month) !== undefined ? text.slice('on '.length) : text;
}

/** chrono-node, for everything else. Only its components are read, never its `Date`s. */
function chronoDate(text: string, ctx: DateInputContext): Found | null {
  const now = ctx.now.toZonedDateTimeISO(ctx.timeZone).toPlainDateTime();
  const today = now.toPlainDate();
  const read = (part: string) => chronoWhole(part, now) ?? chronoLeapDay(part, now);
  let result = read(text);
  if (result === null) return null;
  const dated = withWeekdayDated(text, today);
  if (dated !== text) result = read(dated);
  if (result === null) return null;
  let { start, end } = result;
  // A month alone ("may") or a year alone isn't a day.
  if (!start.isCertain('day') && !start.isCertain('weekday') && !start.isCertain('hour')) return null;
  let from = dated;
  let until = '';
  if (end != null) {
    [from, until] = rangeSides(dated, start, end);
    if (until !== '') {
      // Each side is read by itself: chrono swaps two days that it finds in the wrong order.
      const [first, last] = [read(from), read(until)];
      if (first === null || last === null) return null;
      [start, end] = [first.start, last.start];
    }
  }
  let date = chronoDay(start, from, ctx);
  if (date === null) return null;
  if (!start.isCertain('hour')) return end == null ? { value: date.toString(), duration: null } : null;
  const startTime = clock(start.get('hour'), start.get('minute'));
  if (end == null) return { value: dateTimeText(date, startTime, ctx.timeZone), duration: null };
  // A time range: "3pm to 4:30pm".
  if (!end.isCertain('hour')) return null;
  const endDate = chronoEndDay(end, until, date, startTime, today);
  if (endDate === null) return null;
  const endTime = clock(end.get('hour'), end.get('minute'));
  // A year typed with the end only: the start is the latest such day before it.
  if (until !== '' && withoutYear(start) && end.isCertain('year')) {
    date = nextYearly(start.get('month') as number, start.get('day') as number, endDate.subtract({ years: 1 }).add({ days: 1 }));
    if (date === null) return null;
  }
  // "3pm to today 5pm", typed in the evening: not tomorrow's 3pm.
  if (until !== '' && onlyTime(start) && `${endDate.toString()}T${endTime}` <= `${date.toString()}T${startTime}`) date = today;
  return timeRange(date, startTime, endDate, endTime, ctx.timeZone);
}

/** From a time on one day to a time on another, or null if that is no length a task can have. */
function timeRange(date: Temporal.PlainDate, startTime: string, endDate: Temporal.PlainDate, endTime: string, zone: string): Found | null {
  const minutes = zoned(endDate, endTime, zone).since(zoned(date, startTime, zone)).total('minutes');
  const duration = minutes % 60 === 0 ? durationText(minutes / 60, 'H') : durationText(minutes, 'M');
  return duration === null ? null : { value: dateTimeText(date, startTime, zone), duration };
}

/** The day a range ends that has no day of its own: its start's, or the next one past midnight. */
const rangeEnd = (date: Temporal.PlainDate, startTime: string, endTime: string): Temporal.PlainDate =>
  date.add({ days: endTime < startTime ? 1 : 0 });

type Components = ParsedResult['start'];

const onlyTime = (c: Components): boolean => !(['weekday', 'day', 'month', 'year'] as const).some((part) => c.isCertain(part));
const onlyWeekday = (c: Components): boolean => c.isCertain('weekday') && !c.isCertain('day') && !c.isCertain('month');
const withoutYear = (c: Components): boolean => c.isCertain('month') && !c.isCertain('year');

/**
 * What a range says about its start and about its end, the end's being empty if it has no day of its
 * own: "thursday 10pm to 1am", and "10pm to 1am thursday", whose day is the start's.
 */
function rangeSides(text: string, start: Components, end: Components): [from: string, until: string] {
  const [, from, until] = RANGE.exec(text) ?? [];
  if (from === undefined || until === undefined) return [text, ''];
  if (parseTime(until) !== null) return [from, ''];
  const fromTime = parseTime(from.replace(/^(?:at|from) /, ''));
  // chrono gives the start no day in "3pm to friday 5pm", which starts today, and swaps the sides of
  // "10pm to tomorrow 1am".
  const swapped = clock(end.get('hour'), end.get('minute')) === fromTime && clock(start.get('hour'), start.get('minute')) !== fromTime;
  return fromTime === null || onlyTime(start) || swapped ? [from, until] : [until, ''];
}

/**
 * "2 days after thursday" with that Thursday's date in place of its name, so that it counts from the
 * day "thursday" alone is: chrono takes the closest one, which can be today or have passed.
 */
function withWeekdayDated(text: string, today: Temporal.PlainDate): string {
  return text.replace(FROM_WEEKDAY, (phrase, word: string) => {
    const day = lookup(WEEKDAY_WORDS, word);
    if (day === undefined) return phrase;
    const days = mod(WEEKDAYS.indexOf(day) + 1 - today.dayOfWeek, 7);
    return today.add({ days: days === 0 && !/\bthis\b/.test(phrase) ? 7 : days }).toString();
  });
}

/** That weekday (1 is Monday) of next week, whose weeks start on Monday, as chrono's. */
const inNextWeek = (weekday: number, today: Temporal.PlainDate): Temporal.PlainDate =>
  today.add({ days: 7 - today.dayOfWeek + weekday });

/**
 * The day that chrono's components name, `text` being what was typed for it. A time alone, a weekday,
 * and a date without a year are counted here from the account's now: chrono takes a day without a
 * time for its noon, so what it makes of "thursday" on a Thursday changes during the day.
 */
function chronoDay(start: Components, text: string, ctx: DateInputContext): Temporal.PlainDate | null {
  const now = ctx.now.toZonedDateTimeISO(ctx.timeZone);
  const today = now.toPlainDate();
  const time = start.isCertain('hour') ? clock(start.get('hour'), start.get('minute')) : null;
  // Tomorrow's once it has passed; the minute that is now is still today's.
  if (onlyTime(start) && time !== null) return time < clock(now.hour, now.minute) ? today.add({ days: 1 }) : today;
  if (withoutYear(start)) {
    // The 28th or the 29th of February, in "end of february", is that of chrono's year.
    const last = start.tags().has('refiner/ENEndOfPeriodRefiner');
    return nextYearly(start.get('month') as number, last ? 'last' : (start.get('day') as number), today);
  }
  if (!onlyWeekday(start)) return dayOfComponents(start);
  const weekday = (start.get('weekday') as number) || 7; // chrono's Sunday is 0
  // chrono's components don't tell "friday next week" or "this friday" from "friday", so the text
  // does.
  if (/\bnext\b/.test(text)) return inNextWeek(weekday, today);
  const days = mod(weekday - today.dayOfWeek, 7);
  if (days > 0) return today.add({ days });
  // Today's own weekday is a week later, as today is called "today". It's today if the text says
  // so, or with a time that is still to come. On a Saturday, the weekend is the one that has begun.
  if (/\bthis\b/.test(text)) return today;
  const stillToCome =
    time === null
      ? weekday === 6 && /\bweekend\b/.test(text)
      : Temporal.Instant.compare(zoned(today, time, ctx.timeZone).toInstant(), ctx.now) > 0;
  return stillToCome ? today : today.add({ days: 7 });
}

/** The first such day of a year on or after `from`, or null if no year has it. */
function nextYearly(month: number, day: number | 'last', from: Temporal.PlainDate): Temporal.PlainDate | null {
  // Leap years are at most 8 years apart (2096 and 2104).
  for (let year = from.year; year <= from.year + 8; year++) {
    const first = Temporal.PlainDate.from({ year, month, day: 1 });
    if (day !== 'last' && day > first.daysInMonth) continue;
    const date = first.with({ day: day === 'last' ? first.daysInMonth : day });
    if (Temporal.PlainDate.compare(date, from) >= 0) return date;
  }
  return null;
}

/**
 * The day a time range ends that starts at `startTime` on `date`, `text` being what was typed for
 * its end, empty if that has no day of its own.
 */
function chronoEndDay(
  end: Components,
  text: string,
  date: Temporal.PlainDate,
  startTime: string,
  today: Temporal.PlainDate,
): Temporal.PlainDate | null {
  const endTime = clock(end.get('hour'), end.get('minute'));
  if (text === '') return rangeEnd(date, startTime, endTime);
  if (onlyWeekday(end)) {
    const weekday = (end.get('weekday') as number) || 7; // chrono's Sunday is 0
    const next = inNextWeek(weekday, today);
    if (/\bnext\b/.test(text) && Temporal.PlainDate.compare(next, date) > 0) return next;
    // Otherwise the first one after the start.
    const days = mod(weekday - date.dayOfWeek, 7);
    return date.add({ days: days === 0 && endTime <= startTime ? 7 : days });
  }
  if (withoutYear(end)) return nextYearly(end.get('month') as number, end.get('day') as number, date);
  return dayOfComponents(end);
}

/** A time of day typed after "every night at": a bare "9" is 21:00, and "12" is midnight, which chrono takes for noon. */
function parseNightTime(text: string): string | null {
  const time = parseTime(text, 'night ');
  const atTwelve = text === 'midnight' || /^12(?::\d{2})?$/.test(text);
  return time !== null && atTwelve ? time.replace(/^12/, '00') : time;
}

/** A time of day typed after "at": "9", "9am", "15:30", "noon". `before` is a word that changes what a bare hour means. */
function parseTime(text: string, before = ''): string | null {
  const result = chronoWhole(`${before}at ${text}`, Temporal.PlainDateTime.from('1970-01-01'));
  return result === null || result.end != null ? null : timeOfComponents(result.start);
}

/** "3pm to 5pm", "3 to 5pm", "from 10am-11am": two times of day, neither with a day of its own. */
function parseTimeRange(text: string): { start: string; end: string } | null {
  const result = chronoWhole(text.replace(/^from /, ''), Temporal.PlainDateTime.from('1970-01-01'));
  if (result?.end == null) return null;
  const [start, end] = [timeOfComponents(result.start), timeOfComponents(result.end)];
  return start === null || end === null ? null : { start, end };
}

/** Whether text is only a time of day, or a range of them, with no day: "at 5pm", "9:30-9:45". */
export function isTimeAlone(text: string): boolean {
  const times = normalized(text).replace(FOR, '');
  return parseTime(times.replace(/^(?:at|from) /, '')) !== null || parseTimeRange(times) !== null;
}

function timeOfComponents(c: Components): string | null {
  return onlyTime(c) && c.isCertain('hour') ? clock(c.get('hour'), c.get('minute')) : null;
}

/**
 * chrono's one result for the whole text (a leading "at" aside), or null. Its reference is `now`,
 * the wall clock in the account's zone, written as a `Date` that shows that time on this machine.
 * chrono reads its reference and the days it finds with the machine's own getters, so both must be
 * the machine's: with UTC for one of them, "the day after tomorrow" was a day late in Tokyo.
 *
 * A time that the machine's zone skips can't be shown so, and becomes one an hour later. Where that
 * is the next day (America/Nuuk skips 23:00 to 24:00), "today" and "tomorrow" are a day late in
 * that hour, if the account's zone is another.
 */
function chronoWhole(text: string, now: Temporal.PlainDateTime): ParsedResult | null {
  if (LONE_LETTER.test(text)) return null;
  const reference = new Date(now.year, now.month - 1, now.day, now.hour, now.minute);
  // `forwardDate` is only for "2 weeks" without "in". The days it moves forward aren't used: see
  // `chronoDay`.
  const results = casual.parse(text, reference, { forwardDate: true });
  const [result] = results;
  if (result === undefined || results.length !== 1) return null;
  // Hours or minutes from now that our own parser didn't take ("in 2 hours and 30 minutes"): chrono
  // adds them to the wall clock on a machine-local `Date`, wrong across a clock change.
  if (result.tags().has('result/relativeDateAndTime')) return null;
  const before = text.slice(0, result.index).trim();
  if ((before !== '' && before !== 'at') || result.index + result.text.length !== text.length) return null;
  return result;
}

/**
 * "feb 29", which chrono finds only from a year that has one: it's read again from the start of the
 * coming one. `chronoDay` then finds the day itself.
 */
function chronoLeapDay(text: string, now: Temporal.PlainDateTime): ParsedResult | null {
  if (!/\b29|\bfeb/.test(text)) return null; // most text: no need to read it twice
  const year = nextYearly(2, 29, now.toPlainDate())?.year;
  const result = year === undefined ? null : chronoWhole(text, Temporal.PlainDateTime.from({ year, month: 1, day: 1 }));
  return result !== null && withoutYear(result.start) && result.start.get('month') === 2 && result.start.get('day') === 29
    ? result
    : null;
}

// ---- Values.

/** The duration in a match of `LENGTH`, or null if it is more or less than one may be. */
function matchedLength(match: RegExpExecArray): string | null {
  const [, amountWord, unitWord] = match as unknown as [string, string, string];
  const amount = /^\d/.test(amountWord) ? Number(amountWord) : 1;
  return durationText(amount, unitWord.startsWith('d') ? 'D' : unitWord.startsWith('h') ? 'H' : 'M');
}

/** The day chrono's components name, or null if they name none. */
function dayOfComponents(c: ParsedResult['start']): Temporal.PlainDate | null {
  const year = c.get('year');
  const month = c.get('month');
  const day = c.get('day');
  if (year === null || month === null || day === null) return null;
  try {
    return Temporal.PlainDate.from({ year, month, day }, { overflow: 'reject' });
  } catch {
    return null;
  }
}

function clock(hour: number | null, minute: number | null): string {
  return `${String(hour ?? 0).padStart(2, '0')}:${String(minute ?? 0).padStart(2, '0')}`;
}

function zoned(date: Temporal.PlainDate, time: string, zone: string): Temporal.ZonedDateTime {
  const [hour, minute] = time.split(':').map(Number) as [number, number];
  return Temporal.ZonedDateTime.from({ year: date.year, month: date.month, day: date.day, hour, minute, timeZone: zone }, { disambiguation: 'compatible' });
}

function dateTimeText(date: Temporal.PlainDate, time: string, zone: string): string {
  return dateValueText({ kind: 'dateTime', at: zoned(date, time, zone) });
}

/** `PTnM`, `PTnH` or `PnD`, if within what a duration may be. */
function durationText(amount: number, unit: 'M' | 'H' | 'D'): string | null {
  if (!Number.isInteger(amount)) return null;
  const text = unit === 'D' ? `P${String(amount)}D` : `PT${String(amount)}${unit}`;
  return parseDuration(text) === null ? null : text;
}
