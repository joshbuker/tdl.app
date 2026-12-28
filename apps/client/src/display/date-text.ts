// How scheduled dates and times read: relative near today, in the viewer's account time zone.
import { dayOf, durationMs, type DateValue, type Settings } from '@tdl/domain';

export interface DateTextOptions {
  locale: string;
  /** The account's time zone: the viewer's. */
  timeZone: string;
  /** `undefined` leaves 12 or 24 hours to the region. */
  hour12: boolean | undefined;
  today: Temporal.PlainDate;
}

/** An i18n key with its parameters, or text that needs no translation (`Intl` made it). */
export type Text = { key: string; params?: Record<string, string | Text> } | { text: string };

/** Turns a Text into words with the app's `t`, resolving days nested in its parameters. */
export function renderText(
  t: (key: string, params: Record<string, string>) => string,
  text: Text | null,
): string {
  if (text === null) return '';
  if ('text' in text) return text.text;
  const params: Record<string, string> = {};
  for (const [name, value] of Object.entries(text.params ?? {})) {
    params[name] = typeof value === 'string' ? value : renderText(t, value);
  }
  return t(text.key, params);
}

const RELATIVE_KEYS: Record<number, string> = {
  [-1]: 'dates.yesterday',
  0: 'dates.today',
  1: 'dates.tomorrow',
};

/** "Today", "Tomorrow", "Yesterday", the weekday within the next 6 days, else "Thu 19 Nov" (+ year if not this year). */
export function relativeDay(day: Temporal.PlainDate, o: DateTextOptions): Text {
  const offset = day.since(o.today, { largestUnit: 'day' }).days;
  const key = RELATIVE_KEYS[offset];
  if (key !== undefined) return { key };
  if (offset >= 2 && offset <= 6) {
    return { text: day.toLocaleString(o.locale, { weekday: 'long' }) };
  }
  return { text: shortDay(day, o) };
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/** A formatter made on first use and kept: a task's history formats thousands of dates, and `toLocaleString` makes one each time. */
function formatter(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = JSON.stringify([locale, options]);
  let made = formatters.get(key);
  if (made === undefined) {
    made = new Intl.DateTimeFormat(locale, options);
    formatters.set(key, made);
  }
  return made;
}

/** "Thu 19 Nov", however near, with the year if it isn't this one. */
export function shortDay(day: Temporal.PlainDate, o: DateTextOptions): string {
  const format = formatter(o.locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(day.year === o.today.year ? {} : { year: 'numeric' }),
  });
  return format.format(day);
}

/** "15:00", in the viewer's zone. */
export function timeText(at: Temporal.ZonedDateTime, o: DateTextOptions): string {
  const format = formatter(o.locale, {
    hour: 'numeric',
    minute: '2-digit',
    ...(o.hour12 === undefined ? {} : { hour12: o.hour12 }),
    timeZone: o.timeZone,
  });
  // The instant itself: from a number, V8 writes some locales' hours in another form ("9:30", not "09:30").
  return format.format(at.toInstant());
}

/** "Thu 19 Nov", or "Thu 19 Nov 15:00" in the viewer's zone, however near. */
export function absoluteDate(value: DateValue, o: DateTextOptions): Text {
  const day = shortDay(dayOf(value, o.timeZone), o);
  if (value.kind === 'date') return { text: day };
  return { key: 'dates.dayAt', params: { day, start: timeText(value.at, o) } };
}

const AT_KEYS: Record<string, [string, string]> = {
  'dates.today': ['dates.todayAt', 'dates.todayAtTo'],
  'dates.tomorrow': ['dates.tomorrowAt', 'dates.tomorrowAtTo'],
  'dates.yesterday': ['dates.yesterdayAt', 'dates.yesterdayAtTo'],
};

/** relativeDay plus the time in the viewer's zone, and "to 16:00" when a duration is given: "Thursday 15:00 to 16:00". */
export function scheduleText(
  schedule: DateValue | null,
  duration: Temporal.Duration | null,
  o: DateTextOptions,
): Text | null {
  if (schedule === null) return null;
  const day = relativeDay(dayOf(schedule, o.timeZone), o);
  // A date has no time to show, and no end to give a duration to.
  if (schedule.kind === 'date') return day;
  const start = timeText(schedule.at, o);
  const params: Record<string, string> = { start };
  let endDay: Text | null = null;
  if (duration !== null) {
    const end = schedule.at.add({ milliseconds: durationMs(duration) });
    params['end'] = timeText(end, o);
    const endDate = end.withTimeZone(o.timeZone).toPlainDate();
    // An end on another day says which: "Today 15:00 to Tomorrow 15:00".
    if (!endDate.equals(dayOf(schedule, o.timeZone))) endDay = relativeDay(endDate, o);
  }
  const ended = duration !== null;
  if (endDay !== null) {
    return { key: 'dates.rangeAcrossDays', params: { ...params, startDay: day, endDay } };
  }
  if ('key' in day) {
    const keys = AT_KEYS[day.key] ?? ['dates.dayAt', 'dates.dayAtTo'];
    return { key: keys[ended ? 1 : 0], params };
  }
  return { key: ended ? 'dates.dayAtTo' : 'dates.dayAt', params: { ...params, day: day.text } };
}

/** "2 hours", "2 days", "15 min". */
export function durationText(d: Temporal.Duration): Text {
  if (d.days > 0) {
    return { key: d.days === 1 ? 'dates.day' : 'dates.days', params: { count: String(d.days) } };
  }
  if (d.hours > 0) {
    return {
      key: d.hours === 1 ? 'dates.hour' : 'dates.hours',
      params: { count: String(d.hours) },
    };
  }
  return { key: 'dates.minutes', params: { count: String(d.minutes) } };
}

/** "Thursday, 19 November 2026, 15:00", in the viewer's zone. */
export function fullDateText(value: DateValue, o: DateTextOptions): string {
  const dateOptions = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' } as const;
  if (value.kind === 'date') return value.date.toLocaleString(o.locale, dateOptions);
  const at = value.at.withTimeZone(o.timeZone);
  // Joined here: the locale would put "at" between a long date and a time.
  return `${at.toLocaleString(o.locale, dateOptions)}, ${timeText(at, o)}`;
}

/** The `hour12` option for a time format setting; undefined leaves it to the region. */
export function hour12Of(timeFormat: Settings['timeFormat']): boolean | undefined {
  if (timeFormat === 'region') return undefined;
  return timeFormat === '12h';
}
