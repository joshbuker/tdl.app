# Typed dates: chrono-node, plus our own recurrence grammar

## Context

Date fields and task titles accept typed English, as Todoist does: a one-off date ("monday", "tomorrow 3pm", "in 2 weeks", "25 dec") or, in the schedule, a recurrence ("every monday at 9", "every 2nd tuesday", "4 weeks after I finish it"). See [Natural-language entry](../features/tasks/natural-language-entry.md) and [Recurring tasks](../features/scheduling/recurring-tasks.md). Recurrences are stored in our own rule format, computed with `Temporal` ([Temporal, with a polyfill](temporal-with-polyfill.md)), not as iCalendar `RRULE` strings: the chosen patterns ("the last day instead of skipping", "after completion") and v2's conditions on values sent in through the API fit iCalendar badly. Japanese parsing comes in v2.

## Decision

- **One-off dates and times** are parsed by [chrono-node](https://github.com/wanasit/chrono) (MIT, no dependencies, about 5.6 million downloads a week in December 2026, released regularly). Only its parsed components (year, month, day, hour, minute) are read, never its `Date` results, and they become `Temporal` values in the account's time zone right where chrono is called. Text is accepted only when chrono's one result covers all of it, so a title-like phrase ("march on") never becomes a date.
- **Phrases that depend on the clock or the week start** ("in 2 hours", "next week", "next friday", "last monday") are parsed by our own code instead: chrono reads its reference with the machine's own `Date` getters and always starts weeks on Sunday. They take a time or a time range too ("next friday 3pm to 5pm"), whose times chrono reads. After a comma they take a date as well ("next friday, jan 1"), which chrono reads as a whole, and which counts only if it's on one of the two days named. "Around" and "about" before a clear time are dropped before anything is read. For weekdays, dates without a year, times alone and time ranges, chrono reads the words, and our code works out the day. "Day after tomorrow" and "day before yesterday", which chrono takes only with "the", get it from us. It also lets "next week" mean that week's Friday for a deadline, and its first day for the other dates.
- **Recurrence phrases** ("every …", "… of every month", "… after I finish it") are our own small grammar in the domain package, which builds our rule format and hands any start date or time inside the phrase to the one-off parser.
- **Titles are read with the same parser,** so a title and a date field can't disagree about a phrase. `title-details.ts` tries runs of whole words from the title against it, longest first, skipping words that can't start a date. A few phrases that a field accepts stay text in a title: a length of time alone ("2 weeks"), also after "within" or "after", a bare fraction ("1/2"), a bare number before a day ("12 tomorrow"), and a part of the day that sets no time ("tomorrow morning").
- Parsing lives in the domain package, outside Vue components.

## Alternatives considered

- **Letting chrono search a whole title for dates:** it knows nothing of our recurrences, "next friday" or the account's time zone, so titles and date fields would read the same words differently.
- **Our own parser for one-off dates too:** no dependency, and `Temporal` throughout, but we'd write and maintain the whole grammar of date formats, relative phrases and times, and Japanese in v2. **This is the fallback:** if turning chrono's results into `Temporal` (time zones, daylight saving, the polyfill) or bending it to our phrasing turns out to complicate things more than it saves, replace it with our own parser and update this record.
- **rrule's `fromText`:** described by its own docs as incomplete, no release since November 2023, and it produces iCalendar rules and `Date`s rather than our format.
- **compromise with compromise-dates:** a whole natural-language library for one field.
- **Smaller parsers** (crontalk, dateparser, its-a-date, @nrk/simple-date-parse, calendo, @calchemy/date-core, @chatwoot/natural-date): barely used, unmaintained, archived, or under a year old.

## Consequences

- The long tail of date formats comes for free, and chrono has a Japanese parser for v2.
- chrono has a single maintainer (98 contributors). One past advisory, a denial of service, was fixed in 2.2.4.
- Typed text is parsed on the device; the server only ever sees the resulting values.
