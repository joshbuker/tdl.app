// Recurring tasks: the rule format and its occurrences (docs/features/scheduling/recurring-tasks.md).
// Nothing here touches `Temporal` at module load (see dates.ts).
import { dateValueText, parseDateValue, todayIn, type DateValue } from './dates.ts';
import type { Task } from './model.ts';

export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

/** Weekdays in ISO order: index + 1 is Temporal's `dayOfWeek`. */
export const WEEKDAYS: readonly Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/** A monthly rule's day: a day number (a month without it uses its last day), the last day, or the Nth (or last) weekday. */
export type MonthlyOn = { day: number } | { last: true } | { nth: 1 | 2 | 3 | 4 | -1; weekday: Weekday };

interface Base {
  /** Every N units, 1 to 999. */
  every: number;
  /** 'HH:MM', or absent for a date-only rule */
  time?: string;
}

/**
 * A fixed rule's `anchor` is a `YYYY-MM-DD` date, the cadence's start: week parity for `every > 1`,
 * the month count for months, the year for years.
 */
export type Recurrence =
  | (Base & { kind: 'fixed'; unit: 'day'; anchor: string })
  | (Base & { kind: 'fixed'; unit: 'week'; weekdays: Weekday[]; anchor: string })
  | (Base & { kind: 'fixed'; unit: 'month'; on: MonthlyOn; anchor: string })
  | (Base & { kind: 'fixed'; unit: 'year'; month: number; day: number; anchor: string })
  | (Base & { kind: 'afterCompletion'; unit: 'day' | 'week' | 'month' | 'year' });

type FixedRule = Extract<Recurrence, { kind: 'fixed' }>;

export interface OccurrenceContext {
  now: Temporal.Instant;
  /** The account's zone. */
  timeZone: string;
}

export type QuickRepeat = 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly';

/** A task recurs only while it has both a rule and a schedule; a rule without a schedule is ignored. */
export function isRecurring(task: Pick<Task, 'recurrence' | 'schedule'>): boolean {
  return task.recurrence !== null && task.schedule !== null;
}

/** Whether `date` is one of the rule's days. Any day can be an interval rule's occurrence. */
export function isOccurrence(rule: Recurrence, date: Temporal.PlainDate): boolean {
  if (rule.kind === 'afterCompletion') return true;
  return Temporal.PlainDate.compare(firstOnOrAfter(rule, date), date) === 0;
}

/**
 * The next slot after completing or skipping, as a stored date value (date or RFC 9557 date-time).
 * Throws when the task doesn't recur: a programmer error, as callers check `isRecurring` first.
 */
export function nextOccurrence(task: Pick<Task, 'recurrence' | 'schedule' | 'occurrence'>, ctx: OccurrenceContext): string {
  const rule = task.recurrence;
  const schedule = task.schedule === null ? null : parseDateValue(task.schedule);
  if (rule === null || schedule === null) throw new Error('nextOccurrence: the task does not recur');
  const zone = zoneOf(schedule, ctx.timeZone);
  const today = todayIn(ctx.timeZone, ctx.now);

  if (rule.kind === 'afterCompletion') {
    return slotText(rule, today.add(durationOf(rule.unit, rule.every)), zone);
  }

  const current = (task.occurrence === null ? null : parseDateValue(task.occurrence)) ?? schedule;
  if (rule.time === undefined) {
    const bound = latest(wallDay(current), today);
    return firstOnOrAfter(rule, bound.add({ days: 1 })).toString();
  }
  const slotted = current.kind === 'dateTime' ? current.at.toInstant() : slotAt(current.date, rule.time, zone).toInstant();
  const bound = Temporal.Instant.compare(slotted, ctx.now) > 0 ? slotted : ctx.now;
  return slotText(rule, firstSlotAfter(rule, rule.time, zone, bound, false), zone);
}

/** Schedule and occurrence for a task given `rule` now: keeps a current schedule that is an occurrence, else the first occurrence that hasn't passed. */
export function firstOccurrence(rule: Recurrence, schedule: string | null, ctx: OccurrenceContext): string {
  const current = schedule === null ? null : parseDateValue(schedule);
  const zone = current === null ? ctx.timeZone : zoneOf(current, ctx.timeZone);
  if (current !== null && isOccurrence(rule, wallDay(current))) return slotText(rule, wallDay(current), zone);

  // Today is the account's; the schedule's zone only places a timed slot.
  const today = todayIn(ctx.timeZone, ctx.now);
  if (rule.kind === 'afterCompletion') return slotText(rule, today, zone);
  if (rule.time === undefined) return firstOnOrAfter(rule, today).toString();
  return slotText(rule, firstSlotAfter(rule, rule.time, zone, ctx.now, true), zone);
}

/** A rule repeating `from`'s date every day, weekday, week, month or year; keeps its time. */
export function quickRepeat(choice: QuickRepeat, from: DateValue): Recurrence {
  const date = wallDay(from);
  const timed = from.kind === 'dateTime' ? { time: timeText(from.at.toPlainTime()) } : {};
  const anchor = date.toString();
  switch (choice) {
    case 'daily':
      return { kind: 'fixed', unit: 'day', every: 1, ...timed, anchor };
    case 'weekdays':
      return { kind: 'fixed', unit: 'week', every: 1, weekdays: WEEKDAYS.slice(0, 5), ...timed, anchor };
    case 'weekly':
      return { kind: 'fixed', unit: 'week', every: 1, weekdays: [weekdayOf(date)], ...timed, anchor };
    case 'monthly':
      return { kind: 'fixed', unit: 'month', every: 1, on: { day: date.day }, ...timed, anchor };
    case 'yearly':
      return { kind: 'fixed', unit: 'year', every: 1, month: date.month, day: date.day, ...timed, anchor };
  }
}

// ---- Finding occurrences. Each unit jumps to the right period from the anchor by arithmetic, then
// looks at no more than two periods' candidates, so an anchor decades old costs the same as today's.

/** The first occurrence of a fixed rule on or after `start`. */
function firstOnOrAfter(rule: FixedRule, start: Temporal.PlainDate): Temporal.PlainDate {
  const anchor = Temporal.PlainDate.from(rule.anchor);
  const every = rule.every;
  switch (rule.unit) {
    case 'day': {
      const behind = mod(epochDay(start) - epochDay(anchor), every);
      return behind === 0 ? start : start.add({ days: every - behind });
    }
    case 'week': {
      const days = rule.weekdays.map((d) => WEEKDAYS.indexOf(d) + 1).sort((a, b) => a - b);
      let week = mondayOf(start);
      let fromDay = start.dayOfWeek;
      const behind = mod((epochDay(week) - epochDay(mondayOf(anchor))) / 7, every);
      if (behind !== 0) {
        week = week.add({ days: 7 * (every - behind) });
        fromDay = 1;
      }
      for (;;) {
        const day = days.find((d) => d >= fromDay);
        if (day !== undefined) return week.add({ days: day - 1 });
        week = week.add({ days: 7 * every });
        fromDay = 1;
      }
    }
    case 'month': {
      let index = monthIndex(start);
      const behind = mod(index - monthIndex(anchor), every);
      if (behind !== 0) index += every - behind;
      for (;;) {
        const date = monthlyDate(rule.on, Math.floor(index / 12), mod(index, 12) + 1);
        if (Temporal.PlainDate.compare(date, start) >= 0) return date;
        index += every;
      }
    }
    case 'year': {
      let year = start.year;
      const behind = mod(year - anchor.year, every);
      if (behind !== 0) year += every - behind;
      for (;;) {
        const date = clampedDate(year, rule.month, rule.day);
        if (Temporal.PlainDate.compare(date, start) >= 0) return date;
        year += every;
      }
    }
  }
}

/** The first slot of a timed fixed rule after `bound` (or at it, when `orAt`). */
function firstSlotAfter(rule: FixedRule, time: string, zone: string, bound: Temporal.Instant, orAt: boolean): Temporal.PlainDate {
  const passed = (date: Temporal.PlainDate) => {
    const order = Temporal.Instant.compare(slotAt(date, time, zone).toInstant(), bound);
    return orAt ? order < 0 : order <= 0;
  };
  let date = firstOnOrAfter(rule, bound.toZonedDateTimeISO(zone).toPlainDate());
  while (passed(date)) date = firstOnOrAfter(rule, date.add({ days: 1 }));
  return date;
}

function monthlyDate(on: MonthlyOn, year: number, month: number): Temporal.PlainDate {
  if ('day' in on) return clampedDate(year, month, on.day);
  const first = Temporal.PlainDate.from({ year, month, day: 1 });
  if ('last' in on) return first.with({ day: first.daysInMonth });
  const weekday = WEEKDAYS.indexOf(on.weekday) + 1;
  if (on.nth === -1) {
    const last = first.with({ day: first.daysInMonth });
    return last.subtract({ days: mod(last.dayOfWeek - weekday, 7) });
  }
  return first.add({ days: mod(weekday - first.dayOfWeek, 7) + 7 * (on.nth - 1) });
}

/** The day in that month, or the month's last day if it is shorter. */
function clampedDate(year: number, month: number, day: number): Temporal.PlainDate {
  return Temporal.PlainDate.from({ year, month, day }, { overflow: 'constrain' });
}

// ---- Slots and their stored text.

/** A wall-clock time on a date; a time skipped by a clock change moves later (`compatible`). */
function slotAt(date: Temporal.PlainDate, time: string, zone: string): Temporal.ZonedDateTime {
  const [hour, minute] = time.split(':').map(Number) as [number, number];
  return Temporal.ZonedDateTime.from(
    { year: date.year, month: date.month, day: date.day, hour, minute, timeZone: zone },
    { disambiguation: 'compatible' },
  );
}

function slotText(rule: Recurrence, date: Temporal.PlainDate, zone: string): string {
  if (rule.time === undefined) return date.toString();
  return dateValueText({ kind: 'dateTime', at: slotAt(date, rule.time, zone) });
}

/** The zone of a date-time this device knows, else `fallback`. */
function zoneOf(value: DateValue, fallback: string): string {
  return value.kind === 'dateTime' && value.text === undefined ? value.at.timeZoneId : fallback;
}

/** The calendar date a value shows, in its own zone. */
function wallDay(value: DateValue): Temporal.PlainDate {
  return value.kind === 'date' ? value.date : value.at.toPlainDate();
}

function timeText(time: Temporal.PlainTime): string {
  return time.toString({ smallestUnit: 'minute' });
}

function weekdayOf(date: Temporal.PlainDate): Weekday {
  return WEEKDAYS[date.dayOfWeek - 1] as Weekday;
}

function durationOf(unit: 'day' | 'week' | 'month' | 'year', amount: number): Temporal.DurationLike {
  return { [`${unit}s`]: amount };
}

function latest(a: Temporal.PlainDate, b: Temporal.PlainDate): Temporal.PlainDate {
  return Temporal.PlainDate.compare(a, b) >= 0 ? a : b;
}

// ---- Arithmetic.

function mod(a: number, n: number): number {
  return ((a % n) + n) % n;
}

/** Days since 1970-01-01. */
function epochDay(date: Temporal.PlainDate): number {
  const d = new Date(0);
  d.setUTCFullYear(date.year, date.month - 1, date.day);
  return Math.round(d.getTime() / 86_400_000);
}

function mondayOf(date: Temporal.PlainDate): Temporal.PlainDate {
  return date.subtract({ days: date.dayOfWeek - 1 });
}

function monthIndex(date: Temporal.PlainDate): number {
  return date.year * 12 + date.month - 1;
}
