# Temporal, with a polyfill where it's missing

## Context

Dates are calendar dates, and date-times are RFC 9557 strings with an IANA time zone ([Floating dates, zoned times](floating-dates-zoned-times.md)). The same date logic runs on the server and on every device, so the results must match. In December 2026, JavaScript's built-in `Temporal` is in Node 26, Chrome and Edge 144+, Firefox 139+, Electron 45's renderer, and Safari and iOS from 27.3 (released 2026-12-14). Android 7 to 9 never get it, since their WebView stops updating before version 144 (about 3.4% of Android devices), and most iPhones don't have it yet.

## Decision

- Date code is written against the standard global `Temporal`, everywhere.
- On the client, a boot step loads [temporal-polyfill](https://github.com/fullcalendar/temporal-polyfill) (MIT, by FullCalendar) only when `globalThis.Temporal` is missing, before anything that uses dates runs. The offline cache keeps the polyfill's chunk, so an old device works offline too.
- The domain's date tests run twice: once on the built-in `Temporal`, and once with the polyfill forced, so the two can't silently disagree.
- Date-times synced from other devices are read trusting their stored offset (`offset: 'use'`), so a device with out-of-date time zone rules shows the moment that was meant rather than refusing the value.
- TypeScript gets `Temporal`'s types from the `esnext.temporal` library.

## Alternatives considered

- **Built-in `Temporal` only:** nothing extra to ship, but drops Android 7 to 9 and, for now, most iPhones.
- **Always the polyfill:** one code path, but every device pays for it in size and speed, and it must be removed deliberately later.
- **A non-Temporal library:** Luxon, date-fns and Day.js can't parse RFC 9557 strings and have no date-only type. Adobe's `@internationalized/date` (11 kB) has no durations. js-joda works but is 53 to 81 kB. Any of them is a second API to migrate off once `Temporal` is everywhere.
- **Other polyfills:** `@js-temporal/polyfill` tracks a March 2025 draft, says it isn't production-ready, and is 2.4 times the size. `temporal-polyfill-lite` was under a year old.

## Consequences

- Up-to-date devices download nothing extra; old ones fetch about 20 kB once.
- temporal-polyfill has a single maintainer. It's widely used (about 10 million downloads a week) and only a stand-in, so the risk is bounded.
- Time zone rules come from each device's own data, so an old phone with stale rules may show a time an hour off near a rule change. Trusting the stored offset keeps the moment right; only the zone's local reading can be off.
- The web build has no offline cache yet, so the polyfill's chunk loads at boot there; the native (Electron and Android) bundles carry it.
- Revisit when the oldest supported Android and iOS ship `Temporal`: then delete the boot step and the polyfill.
