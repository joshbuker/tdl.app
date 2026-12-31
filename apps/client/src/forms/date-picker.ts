// What the date picker holds and how it turns into the stored text. No `Temporal` at module load.
import {
  dateValueText,
  dayOf,
  nextOccurrence,
  parseDateInput,
  parseDateValue,
  parseDuration,
  type DateField,
  type OccurrenceContext,
  type Recurrence,
  type TitleDate,
} from '@tdl/domain';
import {
  durationText,
  renderText,
  scheduleText,
  shortDay,
  type DateTextOptions,
  type Text,
} from '../display/date-text.ts';
import { datedRepeatText, recurrenceText } from '../display/recurrence-text.ts';

export type PickerKind = 'schedule' | 'deadline' | 'prioritize';

export interface PickerValue {
  date: Temporal.PlainDate | null;
  time: Temporal.PlainTime | null;
  duration: Temporal.Duration | null;
}

/**
 * What a picker saves: dates (`replacesRepeat` when a typed one-off replaces the schedule's repeat,
 * as in Todoist; a picked day, quick date or time moves only the current occurrence), or a repeat
 * rule (null stops it). A typed repeat names its first occurrence, `start`, so what the result line
 * showed is what is saved.
 */
export type PickerResult =
  | { kind: 'dates'; value: PickerValue; replacesRepeat: boolean }
  | { kind: 'repeat'; rule: Recurrence | null; start?: string };

/** A value picked with the calendar, quick dates, time or duration: only this occurrence moves. */
export function pickedDates(value: PickerValue): PickerResult {
  return { kind: 'dates', value, replacesRepeat: false };
}

/** The key a typed repeat's line names (checked by keys.test.ts). */
export const TYPED_REPEAT_KEY = 'datePicker.typed.repeat';

/** What the picker's text box holds: nothing, not understood, refused, or a result and its line. */
export type TypedDate =
  | { kind: 'empty' }
  | { kind: 'none' }
  | { kind: 'rejected'; code: 'recurrence-not-allowed' | 'linked-cannot-repeat' }
  | { kind: 'understood'; result: PickerResult; line: Text };

export type TypedContext = OccurrenceContext & {
  /** ISO day 1–7 the week starts on. */
  weekStart: number;
  /** The task repeats now, so a typed one-off schedule replaces its repeat. */
  recurring: boolean;
  /** False for a task that is or will be linked: it can't repeat (see `showsRepeat`). Default true. */
  repeatable?: boolean;
  /** Only a day is asked for: a time or length typed with it is left out. */
  dayOnly?: boolean;
};

/**
 * Whether the picker for `kind` has the Repeat row: only the schedule repeats, and not for a task
 * that will be linked (a create dialog opened to link a task), as a linked task can't repeat.
 */
export function showsRepeat(kind: PickerKind, repeatable: boolean): boolean {
  return kind === 'schedule' && repeatable;
}

/**
 * Typed text in the picker for `kind`, read against the picker's current value: a one-off keeps the
 * current duration unless it gives one; a repeat (schedule only) starts on its first occurrence.
 */
export function typedDate(
  text: string,
  kind: PickerKind,
  current: PickerValue,
  ctx: TypedContext,
  o: DateTextOptions,
): TypedDate {
  if (text.trim() === '') return { kind: 'empty' };
  const stored = storedDate(current, ctx.timeZone);
  const parsed = parseDateInput(text, kind, {
    now: ctx.now,
    timeZone: ctx.timeZone,
    weekStart: ctx.weekStart,
    schedule: stored.ok ? stored.value : null,
  });
  switch (parsed.kind) {
    case 'none':
    case 'rejected':
      return parsed;
    case 'recurrence': {
      if (ctx.repeatable === false) return { kind: 'rejected', code: 'linked-cannot-repeat' };
      const start = parseDateValue(parsed.schedule);
      const rule = recurrenceText(parsed.rule, o);
      return {
        kind: 'understood',
        result: typedResult(parsed, current, ctx.timeZone),
        line: {
          key: TYPED_REPEAT_KEY,
          params: {
            rule,
            // Spelled out ("Sat, Dec 26"): "first Saturday" would read like the month's first. The
            // rule already says the time.
            date: {
              text: start === null ? parsed.schedule : shortDay(dayOf(start, o.timeZone), o),
            },
          },
        },
      };
    }
    case 'date': {
      const full = typedValue(parsed, current, ctx.timeZone);
      const value = ctx.dayOnly === true ? dayOnly(full) : full;
      return {
        kind: 'understood',
        result: { kind: 'dates', value, replacesRepeat: kind === 'schedule' && ctx.recurring },
        line: pickerText(value, o) ?? { text: parsed.value },
      };
    }
  }
}

/** A typed one-off's value: it keeps the length that was there unless it gives one. */
function typedValue(
  date: Extract<TitleDate, { kind: 'date' }>,
  current: PickerValue,
  zone: string,
): PickerValue {
  const typed = pickerValueOf(date.value, date.duration, zone);
  return { ...typed, duration: typed.duration ?? current.duration };
}

/** What a date or repeat understood in typed text does to a picker's `current` value. */
export function typedResult(date: TitleDate, current: PickerValue, zone: string): PickerResult {
  if (date.kind === 'recurrence') return { kind: 'repeat', rule: date.rule, start: date.schedule };
  return { kind: 'dates', value: typedValue(date, current, zone), replacesRepeat: true };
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
  id: 'today' | 'tomorrow' | 'weekend' | 'nextWeek' | 'endOfNextWeek' | 'none';
  date: Temporal.PlainDate | null;
}

/**
 * Schedule: today, tomorrow, the coming Saturday (today if Saturday), the next `weekStart` day
 * (ISO, 1 = Monday), none. Prioritize: the same without the Saturday. Deadline: today, tomorrow, the
 * Friday of the week after this one, none. So "next week" typed for each means what its button does.
 */
export function quickChoices(
  today: Temporal.PlainDate,
  weekStart: number,
  kind: PickerKind,
): QuickChoice[] {
  const tomorrow = { id: 'tomorrow', date: today.add({ days: 1 }) } as const;
  const now = { id: 'today', date: today } as const;
  const none = { id: 'none', date: null } as const;
  const untilWeekStart = (weekStart - today.dayOfWeek + 7) % 7 || 7;
  const nextWeek = { id: 'nextWeek', date: today.add({ days: untilWeekStart }) } as const;
  if (kind === 'schedule') {
    const untilSaturday = (6 - today.dayOfWeek + 7) % 7;
    const weekend = { id: 'weekend', date: today.add({ days: untilSaturday }) } as const;
    return [now, tomorrow, weekend, nextWeek, none];
  }
  if (kind === 'prioritize') return [now, tomorrow, nextWeek, none];
  // The week after this one starts `untilWeekStart` days away; its Friday is a few days on.
  const fridayOffset = (5 - weekStart + 7) % 7;
  return [
    now,
    tomorrow,
    { id: 'endOfNextWeek', date: today.add({ days: untilWeekStart + fridayOffset }) },
    none,
  ];
}

export const DURATION_CHOICES: readonly string[] = ['PT15M', 'PT30M', 'PT1H', 'PT2H', 'P1D'];
export const TIME_CHOICES: readonly string[] = ['09:00', '12:00', '17:00', '23:00'];

/** Keeps the time and duration; clearing the date clears the time, which needs a date. */
export function withDate(v: PickerValue, date: Temporal.PlainDate | null): PickerValue {
  return { ...v, date, time: date === null ? null : v.time };
}

/** The day alone, without a time or length. */
export function dayOnly(v: PickerValue): PickerValue {
  return { ...v, time: null, duration: null };
}

export function withTime(v: PickerValue, time: Temporal.PlainTime | null): PickerValue {
  return { ...v, time };
}

export function withDuration(v: PickerValue, duration: Temporal.Duration | null): PickerValue {
  return { ...v, duration };
}

/** An amount in the unit entered, or null outside what `parseDuration` accepts. */
export function customDuration(
  amount: number,
  unit: 'minutes' | 'hours' | 'days',
): Temporal.Duration | null {
  if (!Number.isInteger(amount)) return null;
  return parseDuration(
    unit === 'days' ? `P${amount}D` : `PT${amount}${unit === 'hours' ? 'H' : 'M'}`,
  );
}

/** As `customDuration`, for a number field's value: an empty field (`''`) or none is no duration. */
export function customDurationOf(
  amount: number | '' | null | undefined,
  unit: 'minutes' | 'hours' | 'days',
): Temporal.Duration | null {
  return typeof amount === 'number' ? customDuration(amount, unit) : null;
}

export interface DurationChoice {
  id: string;
  duration: Temporal.Duration;
  on: boolean;
}

/** The quick duration choices, plus the current duration when it isn't one of them. */
export function durationChoicesFor(current: string | null): DurationChoice[] {
  const ids =
    current !== null && !DURATION_CHOICES.includes(current)
      ? [...DURATION_CHOICES, current]
      : DURATION_CHOICES;
  return ids.flatMap((id) => {
    const duration = parseDuration(id);
    return duration === null ? [] : [{ id, duration, on: id === current }];
  });
}

/** A time from the time widget's `HH:mm` text. */
export function timeOfText(text: string | null): Temporal.PlainTime | null {
  return text === null ? null : Temporal.PlainTime.from(text);
}

/** "Fri 27": the short weekday and the day number. */
export function dayLabel(date: Temporal.PlainDate, locale: string): string {
  return date.toLocaleString(locale, { weekday: 'short', day: 'numeric' });
}

/** The month the calendar opens on, `YYYY/MM`. */
export function defaultMonthText(date: Temporal.PlainDate): string {
  return `${date.year}/${String(date.month).padStart(2, '0')}`;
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

/** The day completing the task now would bring, in the account's zone; null when it doesn't repeat. */
export function nextRepeatDay(
  recurrence: Recurrence | null,
  schedule: string | null,
  occurrence: string | null,
  ctx: OccurrenceContext,
): Temporal.PlainDate | null {
  if (recurrence === null || schedule === null) return null;
  const next = parseDateValue(nextOccurrence({ recurrence, schedule, occurrence }, ctx));
  return next === null ? null : dayOf(next, ctx.timeZone);
}

const MARK_COLORS: Record<PickerKind | 'today', string> = {
  schedule: 'primary',
  deadline: 'orange',
  prioritize: 'purple',
  // Rings, not dots: see DatePicker.vue's styles.
  today: 'picker-today',
};

/**
 * The calendar's marked days in `QDate`'s event form (`YYYY/MM/DD`): today in the account's zone
 * (the widget's own mark uses the device's date) and the task's other dates, each kind with its
 * own colour; and where the task's repeat falls `next`. Another date wins over both.
 */
export function calendarMarks(
  today: Temporal.PlainDate,
  others: readonly { date: Temporal.PlainDate; kind: PickerKind }[],
  next: Temporal.PlainDate | null = null,
): { events: string[]; colorOf: (day: string) => string } {
  const form = (d: Temporal.PlainDate): string => d.toString().replaceAll('-', '/');
  const colors = new Map<string, string>([[form(today), MARK_COLORS.today]]);
  if (next !== null) colors.set(form(next), 'picker-next');
  for (const o of others) colors.set(form(o.date), MARK_COLORS[o.kind]);
  return { events: [...colors.keys()], colorOf: (day) => colors.get(day) ?? MARK_COLORS.today };
}

const FIELD_OF: Record<PickerKind, DateField> = {
  schedule: 'schedule',
  deadline: 'deadline',
  prioritize: 'prioritizeDate',
};

/** What a picker's value changes on the task, by field; null clears one. */
export type DateChanges = Partial<Record<DateField, string | null>>;

/**
 * The fields to set when a picker goes from `before` to `after`: only those that changed, so
 * changing one part keeps the others (Schedule spec). A time without a date is refused.
 */
export function pickerChange(
  kind: PickerKind,
  before: PickerValue,
  after: PickerValue,
  zone: string,
): { ok: true; fields: DateChanges } | { ok: false; error: 'time-needs-date' } {
  const next = storedDate(after, zone);
  if (!next.ok) return next;
  const previous = storedDate(before, zone);
  const fields: DateChanges = {};
  if (!previous.ok || previous.value !== next.value) fields[FIELD_OF[kind]] = next.value;
  if (pickerHasDuration(kind) && before.duration?.toString() !== after.duration?.toString()) {
    fields.duration = after.duration?.toString() ?? null;
  }
  return { ok: true, fields };
}

/** The fields a new task is created with: those the user set in the create dialog's pickers. */
export function createDateFields(
  values: Record<PickerKind, PickerValue>,
  zone: string,
): Partial<Record<DateField, string>> {
  const empty: PickerValue = { date: null, time: null, duration: null };
  const fields: Partial<Record<DateField, string>> = {};
  for (const kind of ['schedule', 'deadline', 'prioritize'] as const) {
    const change = pickerChange(kind, empty, values[kind], zone);
    if (!change.ok) continue;
    for (const [field, value] of Object.entries(change.fields)) {
      if (value !== null) fields[field as DateField] = value;
    }
  }
  return fields;
}

/** The dates of the task's other pickers, for the calendar to mark. */
export function otherDatesOf(
  values: Record<PickerKind, PickerValue>,
  kind: PickerKind,
): { date: Temporal.PlainDate; kind: PickerKind }[] {
  return (['schedule', 'deadline', 'prioritize'] as const).flatMap((other) => {
    const date = values[other].date;
    return other === kind || date === null ? [] : [{ date, kind: other }];
  });
}

/** What a picker's value reads as on a chip: its date (and time, range), else its duration, else null. */
export function pickerText(v: PickerValue, o: DateTextOptions): Text | null {
  const stored = storedDate(v, o.timeZone);
  const value = stored.ok && stored.value !== null ? parseDateValue(stored.value) : null;
  if (value !== null) return scheduleText(value, v.duration, o);
  return v.duration === null ? null : durationText(v.duration);
}

/** The three pickers' values from a task's stored dates and duration. */
export function pickerValuesOf(
  dates: {
    schedule: string | null;
    duration: string | null;
    deadline: string | null;
    prioritizeDate: string | null;
  },
  zone: string,
): Record<PickerKind, PickerValue> {
  return {
    schedule: pickerValueOf(dates.schedule, dates.duration, zone),
    deadline: pickerValueOf(dates.deadline, null, zone),
    prioritize: pickerValueOf(dates.prioritizeDate, null, zone),
  };
}

export interface DateChip {
  kind: PickerKind;
  icon: string;
  /** Its text when set, else null. */
  text: string | null;
  label: string;
  ariaLabel: string;
  /** The schedule repeats: its chip shows ↻. */
  repeats: boolean;
}

/** Translates an i18n key, with its parameters. */
export type Translate = (key: string, params?: Record<string, string>) => string;

/**
 * The create dialog's date chips, in task detail's order: Date and Deadline always, and Prioritize
 * between them once it is set. A set chip says what its date is for, except the date itself; the aria label always does. A repeat chosen
 * for the new task follows the date ("Tomorrow · Every Sat").
 */
export function dateChips(
  values: Record<PickerKind, PickerValue>,
  o: DateTextOptions,
  t: Translate,
  repeat: Recurrence | null = null,
): DateChip[] {
  const chip = (kind: PickerKind, icon: string, name: string): DateChip => {
    const repeats = kind === 'schedule' && repeat !== null;
    const date = pickerText(values[kind], o);
    const shown = repeats ? datedRepeatText(date, repeat, o) : date;
    const text = shown === null ? null : renderText(t, shown);
    return {
      repeats,
      kind,
      icon,
      text,
      label:
        text === null || kind === 'schedule'
          ? (text ?? name)
          : t('create.chipSet', { name, when: text }),
      ariaLabel: t('task.dateRow', { field: name, value: text ?? t('task.dateNotSet') }),
    };
  };
  const prioritize = chip('prioritize', 'notification_important', t('task.prioritize'));
  return [
    chip('schedule', 'event', t('create.date')),
    ...(prioritize.text === null ? [] : [prioritize]),
    chip('deadline', 'flag', t('create.deadline')),
  ];
}

/** Whether two picker values hold the same date, time and duration. */
export function samePickerValue(a: PickerValue, b: PickerValue): boolean {
  const text = (v: PickerValue): string[] => [
    v.date?.toString() ?? '',
    v.time?.toString() ?? '',
    v.duration?.toString() ?? '',
  ];
  return text(a).join('|') === text(b).join('|');
}

/** Picker values held while their edits reach the task, by kind. */
export type HeldValues = Partial<Record<PickerKind, PickerValue>>;

/** A refused edit: its value is no longer held, so the picker shows the task's again. */
export function dropHeld(held: HeldValues, kind: PickerKind): HeldValues {
  const { [kind]: dropped, ...rest } = held;
  void dropped;
  return rest;
}

/**
 * What stays held when the task's dates change or an edit finishes: with an edit in flight, the
 * values the task doesn't show yet; with none, nothing, so a change made elsewhere shows.
 */
export function settleHeld(
  held: HeldValues,
  shown: Record<PickerKind, PickerValue>,
  editInFlight: boolean,
): HeldValues {
  if (!editInFlight) return {};
  return Object.fromEntries(
    Object.entries(held).filter(
      ([kind, value]) => !samePickerValue(value, shown[kind as PickerKind]),
    ),
  );
}
