import { shortDay, type DateTextOptions, type Text } from '../date-text.ts';
import type { ActivityEntry } from './entries.ts';

export interface ActivityDay {
  date: Temporal.PlainDate;
  /** Its heading. */
  day: Text;
  entries: ActivityEntry[];
}

/** Entries (newest first) under the days they were made on, in the viewer's time zone: "Today", "Yesterday", then the date. */
export function byDay(entries: readonly ActivityEntry[], o: DateTextOptions): ActivityDay[] {
  const days: { date: Temporal.PlainDate; entries: ActivityEntry[] }[] = [];
  for (const entry of entries) {
    const date = Temporal.Instant.fromEpochMilliseconds(entry.at.getTime())
      .toZonedDateTimeISO(o.timeZone)
      .toPlainDate();
    const last = days.at(-1);
    if (last?.date.equals(date) === true) last.entries.push(entry);
    else days.push({ date, entries: [entry] });
  }
  return days.map(({ date, entries: made }) => ({ date, day: heading(date, o), entries: made }));
}

function heading(date: Temporal.PlainDate, o: DateTextOptions): Text {
  if (date.equals(o.today)) return { key: 'dates.today' };
  if (date.equals(o.today.subtract({ days: 1 }))) return { key: 'dates.yesterday' };
  return { text: shortDay(date, o) };
}
