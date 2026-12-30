// Dates on the standard `Temporal` (docs/design-decisions/temporal-with-polyfill.md). Nothing here
// touches `Temporal` at module load: the client's polyfill is only in place once its boot steps run.

/**
 * A calendar date, or a moment with the zone it was set in. `text` is the original, kept only when
 * the zone is unknown on this device and `at` is read from the stored offset instead.
 */
export type DateValue =
  | { kind: 'date'; date: Temporal.PlainDate }
  | { kind: 'dateTime'; at: Temporal.ZonedDateTime; text?: string };

const DATE_FORM = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME_FORM = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}([+-]\d{2}:\d{2}))\[([^\]]+)\]$/;
// Letters, digits, `_`, `+` and `-`, parts split by `/`; starting with a letter (or `_`) keeps
// offsets like `+09:00`, `+0900` and `+09` from being zone names.
const ZONE_NAME_FORM = /^[A-Za-z_][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/;
const DURATION_FORM = /^(?:P(\d+)D|PT(\d+)([MH]))$/;

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;
const MAX_DURATION_MS = 366 * MS_PER_DAY;

/** Reads a stored date or date-time; null if it is neither form. Date-times trust their offset. */
export function parseDateValue(text: string): DateValue | null {
  try {
    if (DATE_FORM.test(text)) {
      return { kind: 'date', date: Temporal.PlainDate.from(text, { overflow: 'reject' }) };
    }
    const form = DATE_TIME_FORM.exec(text);
    if (!form) return null;
    const [, local, offset, zone] = form as unknown as [string, string, string, string];
    if (!ZONE_NAME_FORM.test(zone)) return null;
    if (isTimeZone(zone)) {
      const at = Temporal.ZonedDateTime.from(text, { offset: 'use', overflow: 'reject' });
      return { kind: 'dateTime', at };
    }
    // A zone newer than this device's rules: read the moment from the offset, keep the original.
    const at = Temporal.ZonedDateTime.from(`${local}[${offset}]`, {
      offset: 'use',
      overflow: 'reject',
    });
    return { kind: 'dateTime', at, text };
  } catch {
    return null;
  }
}

/** The stored text: `2026-11-19`, or `2026-11-19T15:00+09:00[Asia/Tokyo]`. */
export function dateValueText(value: DateValue): string {
  if (value.kind === 'date') return value.date.toString();
  return (
    value.text ??
    value.at.toString({
      smallestUnit: 'minute',
      timeZoneName: 'auto',
      offset: 'auto',
      calendarName: 'never',
    })
  );
}

/** `PTnM`, `PTnH` or `PnD` only, n at least 1, at most 366 days in all. */
export function parseDuration(text: string): Temporal.Duration | null {
  const form = DURATION_FORM.exec(text);
  if (!form) return null;
  const amount = Number(form[1] ?? form[2]);
  if (!Number.isSafeInteger(amount) || amount < 1) return null;
  // Checked in its own unit first: Temporal throws on amounts beyond its range.
  const unitMs = form[1] !== undefined ? MS_PER_DAY : form[3] === 'H' ? MS_PER_HOUR : MS_PER_MINUTE;
  if (amount * unitMs > MAX_DURATION_MS) return null;
  const duration =
    form[1] !== undefined
      ? Temporal.Duration.from({ days: amount })
      : Temporal.Duration.from(form[3] === 'H' ? { hours: amount } : { minutes: amount });
  return duration;
}

/** A duration's length, a day counting as 24 hours. */
export function durationMs(d: Temporal.Duration): number {
  return d.days * MS_PER_DAY + d.hours * MS_PER_HOUR + d.minutes * MS_PER_MINUTE;
}

/** Whether `id` is spelled like a zone name, whether or not this device knows the zone. */
export function isZoneNameForm(id: unknown): id is string {
  return typeof id === 'string' && ZONE_NAME_FORM.test(id);
}

/** An IANA zone name Temporal accepts, or 'UTC'; not an offset like '+09:00'. */
export function isTimeZone(id: unknown): id is string {
  if (typeof id !== 'string' || !ZONE_NAME_FORM.test(id)) return false;
  try {
    Temporal.Instant.fromEpochMilliseconds(0).toZonedDateTimeISO(id);
    return true;
  } catch {
    return false;
  }
}

/** The zone's canonical spelling, e.g. 'asia/tokyo' becomes 'Asia/Tokyo'. */
export function canonicalTimeZone(id: string): string {
  return Temporal.Instant.fromEpochMilliseconds(0).toZonedDateTimeISO(id).timeZoneId;
}

/** This device's zone, or 'UTC' if it can't say or names one that isn't valid. */
export function deviceTimeZone(): string {
  try {
    const id = Temporal.Now.timeZoneId();
    return isTimeZone(id) ? canonicalTimeZone(id) : 'UTC';
  } catch {
    return 'UTC';
  }
}

/** The calendar date it is in `zone` at `now`. */
export function todayIn(zone: string, now: Temporal.Instant): Temporal.PlainDate {
  return now.toZonedDateTimeISO(zone).toPlainDate();
}

/** The calendar date a value falls on, read in `zone`. */
export function dayOf(value: DateValue, zone: string): Temporal.PlainDate {
  return value.kind === 'date' ? value.date : value.at.withTimeZone(zone).toPlainDate();
}

/** The calendar date a stored instant (ISO, UTC) falls on in `zone`; null if Temporal can't read it. */
export function dayOfInstant(text: string, zone: string): Temporal.PlainDate | null {
  try {
    return todayIn(zone, Temporal.Instant.from(text));
  } catch {
    return null;
  }
}

/** A day as a number that sorts as days do, so that comparing many is quick. */
export function dayNumber({ year, month, day }: Temporal.PlainDate): number {
  return year * 10_000 + month * 100 + day;
}

/** The first instant of the day. */
export function startOfDay(date: Temporal.PlainDate, zone: string): Temporal.Instant {
  return date.toZonedDateTime(zone).toInstant();
}

/** The first instant after the day: a calendar date's deadline "end of day". */
export function endOfDay(date: Temporal.PlainDate, zone: string): Temporal.Instant {
  return date.add({ days: 1 }).toZonedDateTime(zone).toInstant();
}
