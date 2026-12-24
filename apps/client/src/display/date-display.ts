// How dates and times are shown.

/**
 * An instant (ISO 8601) as a short date and time in `locale`, e.g. "Dec 23, 2026, 10:05 AM", in
 * the account's time zone. `hour12` `undefined` leaves 12 or 24 hours to the region.
 */
export function dateTime(
  iso: string,
  locale: string,
  timeZone: string,
  hour12: boolean | undefined,
): string {
  return new Date(iso).toLocaleString(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
    ...(hour12 === undefined ? {} : { hour12 }),
  });
}
