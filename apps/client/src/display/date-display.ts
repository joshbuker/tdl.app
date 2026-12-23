// How dates and times are shown.

/**
 * An instant (ISO 8601) as a short date and time in `locale`, e.g. "Dec 23, 2026, 10:05 AM", in
 * the device's time zone unless `timeZone` is given.
 */
export function dateTime(iso: string, locale: string, timeZone?: string): string {
  return new Date(iso).toLocaleString(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    ...(timeZone === undefined ? {} : { timeZone }),
  });
}
