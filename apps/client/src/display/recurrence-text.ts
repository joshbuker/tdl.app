import {
  parseDateValue,
  dayOf,
  WEEKDAYS,
  type MonthlyOn,
  type Recurrence,
  type Weekday,
} from '@tdl/domain';
import type { DateTextOptions, Text } from './date-text.ts';

// How a repeat rule reads (Recurring tasks spec): "Every Sat", "Every 2 weeks on Mon and Thu",
// "2 weeks after completion". All words are i18n keys, or `Intl` text for weekdays, dates and times.

/** The keys these texts use (checked by keys.test.ts). */
export const RECURRENCE_KEYS = [
  'repeat.every',
  'repeat.everyInline',
  'repeat.count',
  'repeat.unit.day',
  'repeat.unit.week',
  'repeat.unit.month',
  'repeat.unit.year',
  'repeat.units.day',
  'repeat.units.week',
  'repeat.units.month',
  'repeat.units.year',
  'repeat.interval',
  'repeat.weekdays',
  'repeat.weekly',
  'repeat.weeklyEvery',
  'repeat.monthDay',
  'repeat.monthLast',
  'repeat.monthNth',
  'repeat.nth.first',
  'repeat.nth.second',
  'repeat.nth.third',
  'repeat.nth.fourth',
  'repeat.nth.last',
  'repeat.ordinal.one',
  'repeat.ordinal.two',
  'repeat.ordinal.few',
  'repeat.ordinal.other',
  'repeat.yearly',
  'repeat.after',
  'repeat.atTime',
  'history.completedOccurrence',
  'history.completedOccurrenceAt',
  'history.skipped',
  'history.completedForever',
  'history.repeatSet',
  'history.repeatStopped',
] as const;

function weekdayName(day: Weekday, o: DateTextOptions, width: 'short' | 'long'): string {
  const index = WEEKDAYS.indexOf(day);
  // 2024-01-01 is a Monday: its days name the weekdays in any locale. Made here, not at load: the Temporal polyfill loads after this module.
  return Temporal.PlainDate.from('2024-01-01')
    .add({ days: index })
    .toLocaleString(o.locale, { weekday: width });
}

/** "Mon and Thu", "Mon, Wed and Fri". */
function weekdaysText(days: readonly Weekday[], o: DateTextOptions): string {
  const ordered = [...days].sort((a, b) => WEEKDAYS.indexOf(a) - WEEKDAYS.indexOf(b));
  return new Intl.ListFormat(o.locale, { style: 'long', type: 'conjunction' }).format(
    ordered.map((day) => weekdayName(day, o, 'short')),
  );
}

const isMonToFri = (days: readonly Weekday[]): boolean =>
  days.length === 5 && WEEKDAYS.slice(0, 5).every((day) => days.includes(day));

/** "day", "3 days". */
function interval(unit: Recurrence['unit'], every: number): Text {
  if (every === 1) return { key: `repeat.unit.${unit}` };
  return {
    key: 'repeat.count',
    params: { count: String(every), units: { key: `repeat.units.${unit}` } },
  };
}

const NTH_KEYS = { 1: 'first', 2: 'second', 3: 'third', 4: 'fourth', [-1]: 'last' } as const;

const ORDINAL_FORMS = ['one', 'two', 'few', 'other'] as const;

/** "26th": a day of the month as an ordinal, in the locale's plural rules ("1st", "2nd", "3rd"). */
export function ordinalText(day: number, o: Pick<DateTextOptions, 'locale'>): Text {
  const form = new Intl.PluralRules(o.locale, { type: 'ordinal' }).select(day);
  const known = (ORDINAL_FORMS as readonly string[]).includes(form) ? form : 'other';
  return { key: `repeat.ordinal.${known}`, params: { day: String(day) } };
}

function monthlyText(on: MonthlyOn, every: Text, span: Text, o: DateTextOptions): Text {
  if ('day' in on) {
    return {
      key: 'repeat.monthDay',
      params: { every, interval: span, day: ordinalText(on.day, o) },
    };
  }
  if ('last' in on) return { key: 'repeat.monthLast', params: { every, interval: span } };
  return {
    key: 'repeat.monthNth',
    params: {
      every,
      interval: span,
      nth: { key: `repeat.nth.${NTH_KEYS[on.nth]}` },
      weekday: weekdayName(on.weekday, o, 'long'),
    },
  };
}

/**
 * A rule in words. `form` 'title' starts with a capital ("Every Sat", for lists and pickers);
 * 'inline' with a small letter, for the middle of a sentence ("Set to repeat every Sat").
 */
export function recurrenceText(
  rule: Recurrence,
  o: DateTextOptions,
  form: 'title' | 'inline' = 'title',
): Text {
  const every: Text = { key: form === 'title' ? 'repeat.every' : 'repeat.everyInline' };
  const body = ruleText(rule, every, o);
  if (rule.time === undefined) return body;
  return {
    key: 'repeat.atTime',
    params: { rule: body, time: timeText(Temporal.PlainTime.from(rule.time), o) },
  };
}

function ruleText(rule: Recurrence, every: Text, o: DateTextOptions): Text {
  if (rule.kind === 'afterCompletion') {
    return {
      key: 'repeat.after',
      params: {
        count: String(rule.every),
        unit: { key: `repeat.${rule.every === 1 ? 'unit' : 'units'}.${rule.unit}` },
      },
    };
  }
  const span = interval(rule.unit, rule.every);
  switch (rule.unit) {
    case 'day':
      return { key: 'repeat.interval', params: { every, interval: span } };
    case 'week':
      if (rule.every === 1 && isMonToFri(rule.weekdays)) {
        return { key: 'repeat.weekdays', params: { every } };
      }
      return rule.every === 1
        ? { key: 'repeat.weekly', params: { every, weekdays: weekdaysText(rule.weekdays, o) } }
        : {
            key: 'repeat.weeklyEvery',
            params: { every, interval: span, weekdays: weekdaysText(rule.weekdays, o) },
          };
    case 'month':
      return monthlyText(rule.on, every, span, o);
    case 'year': {
      // A leap year, so February 29 is a date.
      const date = Temporal.PlainDate.from({ year: 2024, month: rule.month, day: rule.day });
      return {
        key: 'repeat.yearly',
        params: {
          every,
          interval: span,
          date: date.toLocaleString(o.locale, { month: 'short', day: 'numeric' }),
        },
      };
    }
  }
}

/** What a change to a task's fields says in its history, or null when it isn't an outcome or recurrence change. */
export function historyLine(
  change: { field: string; value: unknown },
  o: DateTextOptions,
): Text | null {
  if (change.field === 'recurrence') {
    if (change.value === null) return { key: 'history.repeatStopped' };
    if (!isRule(change.value)) return null;
    return {
      key: 'history.repeatSet',
      params: { rule: recurrenceText(change.value, o, 'inline') },
    };
  }
  if (change.field !== 'outcome' || !isOutcome(change.value)) return null;
  const { result, occurrence } = change.value;
  if (result === 'completedForever') return { key: 'history.completedForever' };
  if (result === 'skipped') return { key: 'history.skipped' };
  if (result !== 'completed') return null;
  const slot = occurrence === null ? null : parseDateValue(occurrence);
  if (slot === null) return { key: 'history.completed' };
  const day = dayText(dayOf(slot, o.timeZone), o);
  // A timed occurrence says its time, in the viewer's zone.
  if (slot.kind === 'dateTime') {
    const time = timeText(slot.at.withTimeZone(o.timeZone).toPlainTime(), o);
    return { key: 'history.completedOccurrenceAt', params: { day, time } };
  }
  return { key: 'history.completedOccurrence', params: { day } };
}

function timeText(time: Temporal.PlainTime, o: DateTextOptions): string {
  return time.toLocaleString(o.locale, {
    hour: 'numeric',
    minute: '2-digit',
    ...(o.hour12 === undefined ? {} : { hour12: o.hour12 }),
  });
}

/** "Mon, Dec 28", with the year when it isn't this year's. */
function dayText(day: Temporal.PlainDate, o: DateTextOptions): string {
  return day.toLocaleString(o.locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(day.year === o.today.year ? {} : { year: 'numeric' }),
  });
}

function isRule(value: unknown): value is Recurrence {
  return typeof value === 'object' && value !== null && 'kind' in value && 'unit' in value;
}

function isOutcome(value: unknown): value is { result: string; occurrence: string | null } {
  return typeof value === 'object' && value !== null && 'result' in value && 'occurrence' in value;
}
