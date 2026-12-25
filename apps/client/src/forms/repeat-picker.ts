// The Schedule picker's Repeat menu and its Custom form (Recurring tasks spec). The quick repeats
// are worded from the schedule's date; Custom builds any rule. No `Temporal` at module load.
import {
  firstOccurrence,
  nextOccurrence,
  parseDateValue,
  quickRepeat,
  todayIn,
  WEEKDAYS,
  type DateValue,
  type MonthlyOn,
  type OccurrenceContext,
  type QuickRepeat,
  type Recurrence,
  type Weekday,
} from '@tdl/domain';
import type { DateTextOptions, Text } from '../display/date-text.ts';
import { ordinalText, recurrenceText } from '../display/recurrence-text.ts';

export type RepeatUnit = 'day' | 'week' | 'month' | 'year';
export type Nth = 1 | 2 | 3 | 4 | -1;

/**
 * The Custom form's state. Every part is kept while the unit changes, so switching from weeks to
 * months and back loses nothing; `ruleOf` reads only the parts the unit uses.
 */
export interface CustomRepeat {
  /** On a schedule, or a while after each completion. */
  mode: 'schedule' | 'afterCompletion';
  every: number;
  unit: RepeatUnit;
  /** Weeks: the days it falls on. */
  weekdays: Weekday[];
  /** Months: a day number, the last day, or the Nth weekday. */
  monthly: 'day' | 'last' | 'nth';
  monthDay: number;
  nth: Nth;
  nthWeekday: Weekday;
  /** Years: the date. */
  yearMonth: number;
  yearDay: number;
  /** 'HH:MM', or null for a date-only rule. */
  time: string | null;
}

/** The calendar date a value shows, in its own zone. */
function dayOfValue(from: DateValue): Temporal.PlainDate {
  return from.kind === 'date' ? from.date : from.at.toPlainDate();
}

function weekdayOf(date: Temporal.PlainDate): Weekday {
  return WEEKDAYS[date.dayOfWeek - 1] as Weekday;
}

/** The form for `rule`, or with none, one starting from `from`: weekly on its weekday, keeping its time. */
export function customRepeatOf(rule: Recurrence | null, from: DateValue): CustomRepeat {
  const date = dayOfValue(from);
  const week = Math.ceil(date.day / 7);
  const c: CustomRepeat = {
    mode: 'schedule',
    every: 1,
    unit: 'week',
    weekdays: [weekdayOf(date)],
    monthly: 'day',
    monthDay: date.day,
    // A fifth weekday is the month's last.
    nth: week > 4 ? -1 : (week as Nth),
    nthWeekday: weekdayOf(date),
    yearMonth: date.month,
    yearDay: date.day,
    time:
      from.kind === 'dateTime' ? from.at.toPlainTime().toString({ smallestUnit: 'minute' }) : null,
  };
  if (rule === null) return c;
  const shared = { ...c, every: rule.every, unit: rule.unit, time: rule.time ?? null };
  if (rule.kind === 'afterCompletion') return { ...shared, mode: 'afterCompletion' };
  switch (rule.unit) {
    case 'day':
      return shared;
    case 'week':
      return { ...shared, weekdays: [...rule.weekdays] };
    case 'month':
      return { ...shared, ...monthlyForm(rule.on) };
    case 'year':
      return { ...shared, yearMonth: rule.month, yearDay: rule.day };
  }
}

function monthlyForm(on: MonthlyOn): Partial<CustomRepeat> {
  if ('day' in on) return { monthly: 'day', monthDay: on.day };
  if ('last' in on) return { monthly: 'last' };
  return { monthly: 'nth', nth: on.nth, nthWeekday: on.weekday };
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * The rule the form describes, anchored on `from`'s date (the cadence's start), or null while it
 * is incomplete: no weekdays, an `every` outside 1 to 999, a day the month never has, a bad time.
 */
export function ruleOf(c: CustomRepeat, from: DateValue): Recurrence | null {
  if (!Number.isInteger(c.every) || c.every < 1 || c.every > 999) return null;
  if (c.time !== null && !TIME.test(c.time)) return null;
  const base = { every: c.every, ...(c.time === null ? {} : { time: c.time }) };
  if (c.mode === 'afterCompletion') return { kind: 'afterCompletion', unit: c.unit, ...base };
  const anchor = dayOfValue(from).toString();
  switch (c.unit) {
    case 'day':
      return { kind: 'fixed', unit: 'day', ...base, anchor };
    case 'week': {
      const weekdays = WEEKDAYS.filter((day) => c.weekdays.includes(day));
      if (weekdays.length === 0) return null;
      return { kind: 'fixed', unit: 'week', ...base, weekdays, anchor };
    }
    case 'month': {
      const on = monthlyOn(c);
      return on === null ? null : { kind: 'fixed', unit: 'month', ...base, on, anchor };
    }
    case 'year': {
      if (!validMonthDay(c.yearMonth, c.yearDay)) return null;
      return {
        kind: 'fixed',
        unit: 'year',
        ...base,
        month: c.yearMonth,
        day: c.yearDay,
        anchor,
      };
    }
  }
}

function monthlyOn(c: CustomRepeat): MonthlyOn | null {
  if (c.monthly === 'last') return { last: true };
  if (c.monthly === 'nth') return { nth: c.nth, weekday: c.nthWeekday };
  return Number.isInteger(c.monthDay) && c.monthDay >= 1 && c.monthDay <= 31
    ? { day: c.monthDay }
    : null;
}

/** A day the month has in some year (February 29 counts). */
function validMonthDay(month: number, day: number): boolean {
  if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(day) || day < 1) {
    return false;
  }
  return day <= Temporal.PlainDate.from({ year: 2024, month, day: 1 }).daysInMonth;
}

/** Where a repeat starts from: the schedule's date and time, else today in the account's zone. */
export function repeatFrom(schedule: string | null, ctx: OccurrenceContext): DateValue {
  const value = schedule === null ? null : parseDateValue(schedule);
  return value ?? { kind: 'date', date: todayIn(ctx.timeZone, ctx.now) };
}

/**
 * What the Custom form will do: its rule in words, and the date completing the task would bring
 * (a stored date value), for "Next after completing". Both null while the form is incomplete.
 */
export function customSummary(
  c: CustomRepeat,
  task: { schedule: string | null },
  ctx: OccurrenceContext,
  o: DateTextOptions,
): { rule: Text | null; next: string | null } {
  const rule = ruleOf(c, repeatFrom(task.schedule, ctx));
  if (rule === null) return { rule: null, next: null };
  // As saved: the schedule moves to the rule's first occurrence, then completing it moves on.
  const first = firstOccurrence(rule, task.schedule, ctx);
  const next = nextOccurrence({ recurrence: rule, schedule: first, occurrence: first }, ctx);
  return { rule: recurrenceText(rule, o), next };
}

export interface RepeatChoice {
  id: QuickRepeat;
  rule: Recurrence;
  /** "Every week". */
  label: Text;
  /** "on Saturday", or null. */
  detail: Text | null;
  /** The task repeats like this now. */
  on: boolean;
}

const QUICK: readonly QuickRepeat[] = ['daily', 'weekdays', 'weekly', 'monthly', 'yearly'];

/** The keys the menu's texts name (checked by keys.test.ts). */
export const REPEAT_MENU_KEYS = [
  ...QUICK.map((id) => `datePicker.repeat.quick.${id}`),
  'datePicker.repeat.range',
  'datePicker.repeat.on',
  'datePicker.repeat.onThe',
];

/** The same rule, whatever its anchor: field by field. */
export function sameRule(a: Recurrence, b: Recurrence): boolean {
  if (a.kind !== b.kind || a.unit !== b.unit || a.every !== b.every || a.time !== b.time) {
    return false;
  }
  if (a.kind === 'afterCompletion' || b.kind === 'afterCompletion') return true;
  if (a.unit === 'week' && b.unit === 'week') {
    return (
      a.weekdays.length === b.weekdays.length && a.weekdays.every((d) => b.weekdays.includes(d))
    );
  }
  if (a.unit === 'month' && b.unit === 'month') return sameMonthly(a.on, b.on);
  if (a.unit === 'year' && b.unit === 'year') return a.month === b.month && a.day === b.day;
  return a.unit === 'day';
}

function sameMonthly(a: MonthlyOn, b: MonthlyOn): boolean {
  if ('day' in a) return 'day' in b && a.day === b.day;
  if ('last' in a) return 'last' in b;
  return 'nth' in b && a.nth === b.nth && a.weekday === b.weekday;
}

/** The Repeat menu's quick choices, worded from `from` (the schedule's date, else today). */
export function repeatMenu(
  from: DateValue,
  current: Recurrence | null,
  o: DateTextOptions,
): RepeatChoice[] {
  const date = dayOfValue(from);
  const name = (day: Temporal.PlainDate, weekday: 'short' | 'long'): string =>
    day.toLocaleString(o.locale, { weekday });
  const monday = date.subtract({ days: date.dayOfWeek - 1 });
  const details: Record<QuickRepeat, Text | null> = {
    daily: null,
    weekdays: {
      key: 'datePicker.repeat.range',
      params: { from: name(monday, 'short'), to: name(monday.add({ days: 4 }), 'short') },
    },
    weekly: { key: 'datePicker.repeat.on', params: { when: name(date, 'long') } },
    monthly: { key: 'datePicker.repeat.onThe', params: { day: ordinalText(date.day, o) } },
    yearly: {
      key: 'datePicker.repeat.on',
      params: { when: date.toLocaleString(o.locale, { month: 'short', day: 'numeric' }) },
    },
  };
  return QUICK.map((id) => {
    const rule = quickRepeat(id, from);
    return {
      id,
      rule,
      label: { key: `datePicker.repeat.quick.${id}` },
      detail: details[id],
      on: current !== null && sameRule(rule, current),
    };
  });
}

/** The Custom form's weekday toggles, in the week's order from `weekStart` (ISO): "M" and "Monday". */
export function weekdayToggles(
  locale: string,
  weekStart: number,
): { day: Weekday; label: string; name: string }[] {
  // 2024-01-01 is a Monday. Made here, not at load: the Temporal polyfill loads after this module.
  const monday = Temporal.PlainDate.from('2024-01-01');
  return Array.from({ length: 7 }, (_, i) => {
    const date = monday.add({ days: (weekStart - 1 + i) % 7 });
    return {
      day: weekdayOf(date),
      label: date.toLocaleString(locale, { weekday: 'narrow' }),
      name: date.toLocaleString(locale, { weekday: 'long' }),
    };
  });
}

/** Month names by number, for a yearly date. */
export function monthNames(locale: string): { value: number; label: string }[] {
  return Array.from({ length: 12 }, (_, i) => ({
    value: i + 1,
    label: Temporal.PlainDate.from({ year: 2024, month: i + 1, day: 1 }).toLocaleString(locale, {
      month: 'long',
    }),
  }));
}
