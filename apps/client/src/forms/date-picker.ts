// What the date picker holds and how it turns into the stored text. No `Temporal` at module load.
import { dateValueText, parseDateValue, parseDuration } from '@tdl/domain';

export type PickerKind = 'schedule' | 'deadline' | 'prioritize';

export interface PickerValue {
  date: Temporal.PlainDate | null;
  time: Temporal.PlainTime | null;
  duration: Temporal.Duration | null;
}

/** Only a scheduled time has a length; a deadline or prioritize date has none. */
export function pickerHasDuration(kind: PickerKind): boolean {
  return kind === 'schedule';
}

/** The picker's parts from the stored date and duration; a date-time is shown in the account's zone. */
export function pickerValueOf(
  stored: string | null,
  duration: string | null,
  zone: string,
): PickerValue {
  const parsed = stored === null ? null : parseDateValue(stored);
  const length = duration === null ? null : parseDuration(duration);
  if (parsed === null) return { date: null, time: null, duration: length };
  if (parsed.kind === 'date') return { date: parsed.date, time: null, duration: length };
  const local = parsed.at.withTimeZone(zone);
  return { date: local.toPlainDate(), time: local.toPlainTime(), duration: length };
}

/** The stored text for the date field, or an error when a time has no date. */
export function storedDate(
  v: PickerValue,
  zone: string,
): { ok: true; value: string | null } | { ok: false; error: 'time-needs-date' } {
  if (v.date === null) {
    return v.time === null ? { ok: true, value: null } : { ok: false, error: 'time-needs-date' };
  }
  if (v.time === null) return { ok: true, value: dateValueText({ kind: 'date', date: v.date }) };
  const at = v.date.toZonedDateTime({ timeZone: zone, plainTime: v.time });
  return { ok: true, value: dateValueText({ kind: 'dateTime', at }) };
}

export interface QuickChoice {
  id: 'today' | 'tomorrow' | 'weekend' | 'nextWeek' | 'none';
  date: Temporal.PlainDate | null;
}

/** Weekend: the coming Saturday (today if Saturday). Next week: the next `weekStart` day (ISO, 1 = Monday). */
export function quickChoices(today: Temporal.PlainDate, weekStart: number): QuickChoice[] {
  const untilSaturday = (6 - today.dayOfWeek + 7) % 7;
  const untilWeekStart = (weekStart - today.dayOfWeek + 7) % 7 || 7;
  return [
    { id: 'today', date: today },
    { id: 'tomorrow', date: today.add({ days: 1 }) },
    { id: 'weekend', date: today.add({ days: untilSaturday }) },
    { id: 'nextWeek', date: today.add({ days: untilWeekStart }) },
    { id: 'none', date: null },
  ];
}

export const DURATION_CHOICES: readonly string[] = ['PT15M', 'PT30M', 'PT1H', 'PT2H', 'P1D'];
export const TIME_CHOICES: readonly string[] = ['09:00', '12:00', '17:00', '23:00'];

/** Keeps the time and duration; clearing the date clears the time, which needs a date. */
export function withDate(v: PickerValue, date: Temporal.PlainDate | null): PickerValue {
  return { ...v, date, time: date === null ? null : v.time };
}

export function withTime(v: PickerValue, time: Temporal.PlainTime | null): PickerValue {
  return { ...v, time };
}

export function withDuration(v: PickerValue, duration: Temporal.Duration | null): PickerValue {
  return { ...v, duration };
}

const UNIT_CODES = { minutes: 'M', hours: 'H', days: 'D' } as const;

/** An amount in the unit entered, or null outside what `parseDuration` accepts. */
export function customDuration(
  amount: number,
  unit: 'minutes' | 'hours' | 'days',
): Temporal.Duration | null {
  if (!Number.isInteger(amount)) return null;
  const code = UNIT_CODES[unit];
  return parseDuration(unit === 'days' ? `P${amount}D` : `PT${amount}${code}`);
}

export interface CalendarLocale {
  days: string[];
  daysShort: string[];
  months: string[];
  monthsShort: string[];
}

/** Weekday and month names from `Intl`, in the shape Quasar's `QDate` takes (Sunday and January first). */
export function calendarLocale(locale: string): CalendarLocale {
  // 2026-11-15 is a Sunday.
  const sunday = Temporal.PlainDate.from('2026-11-15');
  const weekdays = (weekday: 'long' | 'short'): string[] =>
    Array.from({ length: 7 }, (_, i) =>
      sunday.add({ days: i }).toLocaleString(locale, { weekday }),
    );
  const months = (month: 'long' | 'short'): string[] =>
    Array.from({ length: 12 }, (_, i) =>
      Temporal.PlainDate.from({ year: 2026, month: i + 1, day: 1 }).toLocaleString(locale, {
        month,
      }),
    );
  return {
    days: weekdays('long'),
    daysShort: weekdays('short'),
    months: months('long'),
    monthsShort: months('short'),
  };
}

/** Whether the time widget shows 24 hours: the setting, else the region's habit. */
export function uses24Hour(hour12: boolean | undefined, locale: string): boolean {
  if (hour12 !== undefined) return !hour12;
  return !new Intl.DateTimeFormat(locale, { hour: 'numeric' }).resolvedOptions().hour12;
}

/** A time choice (`17:00`) as the account shows times. */
export function timeChoiceText(time: string, locale: string, hour12: boolean | undefined): string {
  return Temporal.PlainTime.from(time).toLocaleString(locale, {
    hour: 'numeric',
    minute: '2-digit',
    ...(hour12 === undefined ? {} : { hour12 }),
  });
}

/** The date as `QDate` takes its value (`YYYY-MM-DD`), empty for none. */
export function calendarDay(date: Temporal.PlainDate | null): string {
  return date === null ? '' : date.toString();
}

export function plainDateOfCalendar(text: string | null): Temporal.PlainDate | null {
  return text === null || text === '' ? null : Temporal.PlainDate.from(text.replaceAll('/', '-'));
}

/** The other dates in `QDate`'s event form (`YYYY/MM/DD`). */
export function calendarEvents(others: readonly { date: Temporal.PlainDate }[]): string[] {
  return others.map((o) => o.date.toString().replaceAll('-', '/'));
}
