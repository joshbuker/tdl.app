# Plan 2: Dates

Date: 2026-12-23. Brainstormed on 2026-12-23.

Approved by the user on 2026-12-23.

## Intent

Plan 2 is the third plan of the [v1 build order](2026-12-15-v1-build-order-design.md). It gives tasks dates: when the user plans to do them (the schedule), when they must be done by (the deadline) and when they should start getting attention (the prioritize date), with deadlines and prioritize dates passed down the dependency graph. With dates, Today and Upcoming mean something, and they replace their placeholders. Most later plans show or filter on dates.

As with the earlier plans, the author switches from Todoist only once all of v1 is built, so plan 2 is judged by whether it's a sound base for later plans.

## Goals

- **Schedule, deadline and prioritize date on every task**, set in task detail and the create dialog, with the pickers agreed in the [date pickers wireframe](wireframes/2026-12-23-date-pickers.html) ([Schedule](../../features/scheduling/schedule.md), [Deadlines](../../features/scheduling/deadlines.md), [Prioritize date](../../features/scheduling/prioritize-date.md)).
- **Implied deadlines and prioritize dates**, computed from the graph and shown read-only, naming the task they come from ([Edit a task](../../features/tasks/edit-task.md)).
- **Overdue and "High priority"** shown on tasks.
- **Today and Upcoming** as written in [Filtering and sorting](../../features/views/filtering-and-sorting.md), including deadlines, and the new "tasks scheduled later" show/hide toggle that lets a future schedule defer a task.
- **The account's time zone** ([Time zone](../../features/account/time-zone.md)): set at sign-up, changed in Settings, and offered for switching in a bar when the device is elsewhere.
- **First day of the week** ([Personalization](../../features/app/personalization.md)).
- **Relative date text** ("Tomorrow", "Thursday", "Thu 3 Dec").

## Non-goals

- **Typing dates in the title or date fields** ([Natural-language entry](../../features/tasks/natural-language-entry.md)), plan 4. Pickers only.
- **Manual priority** (p1 to p4), benched to v2 on 2026-12-23 ([Priority](../../features/organization/priority.md)).
- **Times without a date** (recurring tasks, plan 3) and **reminders** (plan 6).
- **Sorts and quick filters** by deadline, effective deadline or prioritize date, and "fits in the time available" (plan 4, the rest of Filtering and sorting). Upcoming's own date order is built here.
- **The Calendar page** (plan 5).

## Anti-goals

- **Date logic in Vue components.** Parsing, "today", implied dates, Today and Upcoming membership and relative text live in framework-independent modules with unit tests.
- **A date that means different days to different people,** or a time shown in the wrong zone.
- **"Today" taken from the device's clock zone** instead of the account's.
- **A synced value that fails to parse** on a device with out-of-date time zone rules.
- **A dialog or picker squeezed onto phones** (bottom sheets on phones, as in the wireframe).

## Constraints

- From the screen map: Vue and Quasar, WCAG 2.2 AA, translations from day one, offline first, business logic out of components.
- Dates as in [Floating dates, zoned times](../../design-decisions/floating-dates-zoned-times.md): calendar dates as `2026-11-17`, date-times as RFC 9557 strings.
- The protocol changes freely until v1: development databases are reset, and nothing is migrated.
- New dependencies go through the dependency-safety rules ([Dependency safety](../../design-decisions/dependency-safety.md)).
- Dates are task content that end-to-end encryption will hide from the server later ([End-to-end encryption](../../design-decisions/end-to-end-encryption.md)), so nothing on the server may depend on reading them beyond checking their format today. Today, Upcoming and implied dates are computed on the device.

## Approaches

How dates are handled in code was chosen by the author on 2026-12-23, from a side-by-side comparison of every candidate (recorded in [Temporal, with a polyfill where it's missing](../../design-decisions/temporal-with-polyfill.md)):

- **Built-in `Temporal`, with temporal-polyfill loaded only where it's missing** (chosen): standard code, nothing extra on up-to-date devices, old Android and older iPhones still work.
- **Built-in `Temporal` only:** drops Android 7 to 9 and, for now, most iPhones.
- **A non-Temporal library** (e.g. Adobe's `@internationalized/date`): no durations, and a second API to migrate off later.

## Design

### Dates in code

- Follows [Temporal, with a polyfill where it's missing](../../design-decisions/temporal-with-polyfill.md): the standard global `Temporal`; a client boot step that imports `temporal-polyfill/global` only when `globalThis.Temporal` is missing; the polyfill's chunk in the offline cache; `esnext.temporal` in TypeScript's `lib` for every package; the domain's date tests also run with the polyfill forced (`temporal-polyfill/implementation`).
- temporal-polyfill is pinned at 1.0.9 (released before the 7-day release-age window, so no exception is needed).
- Synced date-times are parsed with `offset: 'use'`.

### Fields

Each is one synced task field (newest change wins per field, as for other fields), validated by `@tdl/domain`'s `validateField` on device and server:

- **`schedule`**: a calendar date (`2026-11-19`), a date-time (`2026-11-19T15:00+09:00[Asia/Tokyo]`), or none.
- **`duration`**: an ISO 8601 duration in the unit it was entered (`PT15M`, `PT2H`, `P2D`), or none. Days count as 24 hours in arithmetic.
- **`deadline`** and **`prioritizeDate`**: a calendar date, a date-time, or none.

All four are the same for everyone with access, like the title. [Sharing](../../features/app/sharing.md) named the schedule and deadline; it now names the duration and prioritize date too (my call: the prioritize date passes down the shared graph, so a personal one would make the High priority flag differ between collaborators).

A time needs a date, so a time-only value can't be stored (plan 3 adds it for recurring tasks). The date and time of the schedule are one field, so the picker's "changing one part keeps the others" happens on the device before the change is sent. Duration is a separate field, so changing the date never touches it.

### Domain logic (`@tdl/domain`)

- **Dates module:** parse and validate; "today" in a given time zone at a given instant; whether a value falls on, before or after a day in a zone; end of day for a calendar date in a zone.
- **Implied deadline:** for each incomplete task, the earliest over the incomplete tasks it directly blocks through hard links of that task's effective deadline minus its duration (none counts as zero). Calendar-date deadlines count as the end of that day in the viewer's zone, and an implied deadline that comes from one is a calendar date: the day the result falls on, which then counts as the end of that day in turn (so a prerequisite is overdue only once that day ends, and chains work day by day). Whole days are subtracted from a calendar date by the calendar, so "2 days before Friday" is Wednesday even across a daylight saving change (my call). Each implied value records the task it comes from, for "implied by Paint fence".
- **Implied prioritize date:** the earliest effective prioritize date among the incomplete tasks it blocks through hard links, directly or through others.
- Both follow **hard links only**; soft links never block ([Soft dependencies](../../features/dependencies/soft-dependencies.md)). Both are computed over the viewer's visible graph ([Visibility-scoped graph](../../design-decisions/visibility-scoped-graph.md)), and must terminate on loops, which can exist when they are flagged rather than rejected.
- **Flags:** overdue (incomplete, effective deadline passed), high priority (incomplete, effective prioritize date passed; a calendar date passes at the start of its day, decided by the author), and "a prerequisite is scheduled after it" (the [Schedule](../../features/scheduling/schedule.md) warning).
- **Today and Upcoming membership** and Upcoming's date order and grouping, as pure functions over tasks, "today" and the zone, beside the presets module.

### Presets

- **Today:** incomplete tasks scheduled for today or earlier, flagged high priority, or whose effective deadline is today or earlier; blocked tasks hidden, as Today's default for the existing Blocked toggle (my call). Missed plans show their date; overdue tasks are marked.
- **Upcoming:** tasks scheduled after today, and unscheduled tasks whose own deadline is after today under that date, marked as a deadline. Implied deadlines aren't listed, matching the calendar's rule (decided by the author). Grouped under date headings, in date order.
- **"Tasks scheduled later"** is a show/hide toggle beside completed and blocked, shown by default and remembered per preset, like the others. Upcoming doesn't offer it (everything there is later). In Today it hides nothing a deadline or the High priority flag brought in, since those mean the task needs attention now (my call).
- Today and Upcoming replace their placeholders.

### Time zone

- **An account setting**, `timeZone`, in the synced settings record ([Synced settings](../../design-decisions/synced-settings.md)), with **no device override**: the Account | This device switch doesn't apply to it, and `resolveSettings` ignores any override for it. Personalization and the Synced settings record now name this exception.
- **At sign-up**, the device writes its own zone (`Temporal.Now.timeZoneId()`), or UTC if that fails. Only valid IANA zones are accepted.
- **Changing it** (Settings, Language and region, replacing its placeholder: a searchable list of zones) updates "today" and every time shown at once.
- **The switch bar:** a slim bar above the page when the device's zone differs from the account's: "Your device is in Paris time. Switch from Tokyo? Switch · Keep Tokyo · ✕". "Keep" and ✕ both dismiss it for that device zone; the dismissed zones are kept on the device, not synced.
- **"Today" moves at midnight** in the account's zone while the app is open, as well as on a zone change.
- **Every time shown uses the account's zone**, including the existing ones (completion times, history), which today use the device's zone (my call, from "changing the time zone updates the times shown").

### First day of the week

A `weekStart` setting under Language and region: "Region default" (the default) or a weekday. The region default comes from the locale's week information where the browser provides it, else a small table by region. Date pickers, and later Upcoming's weeks and the calendar, use it.

### Showing dates

- **Relative text** as in [Schedule](../../features/scheduling/schedule.md), in a client display module with unit tests, honouring the time format setting and the language.
- **Task rows** show the schedule, the deadline (red when overdue, marked "implied" when it is), and a "High priority" mark.
- **Task detail** has Schedule, Deadline and Prioritize rows in its attributes, with implied values read-only beneath, naming their task. Together they are the Dates group that [Edit a task](../../features/tasks/edit-task.md) describes; recurrence and reminders join it in plans 3 and 6. On phones they are chips, like the other attributes.

### Pickers

- As in the [wireframe](wireframes/2026-12-23-date-pickers.html): a popover on desktop and a bottom sheet on phones.
- **Schedule:** quick choices (Today, Tomorrow, This weekend, Next week, No date), a month, a time, and a duration with quick choices (15 min, 30 min, 1 h, 2 h, 1 day, Other…).
- **Deadline and Prioritize:** quick choices, a month, and a time with quick choices (9:00, 12:00, 17:00, 23:00, Other…); no duration.
- The month marks the task's other dates. Weeks start on the user's first day of the week. In 12-hour format, AM and PM are shown clearly.
- **Create dialog:** a Date chip (the schedule picker) and a Deadline chip; Prioritize and Duration in the ⋯ menu.
- Every date change is an ordinary edit, held by Undo like any other.

### Scenarios and specs

- Time zone, Deadlines and Prioritize date move to Specified at the start of the plan, and every spec below to Implemented when its scenarios pass.
- In scope: every scenario in [Time zone](../../features/account/time-zone.md), [Schedule](../../features/scheduling/schedule.md), [Deadlines](../../features/scheduling/deadlines.md) and [Prioritize date](../../features/scheduling/prioritize-date.md); in [Filtering and sorting](../../features/views/filtering-and-sorting.md): "Today shows missed plans", "Today hides blocked tasks", "Today shows tasks due today or overdue", "Today shows prerequisites of a task due today", "Upcoming shows later tasks in date order", "Upcoming shows deadlines" and "Hide tasks scheduled later"; "Implied deadline is shown" in [Edit a task](../../features/tasks/edit-task.md); "Edits to different fields merge" in [Offline use](../../features/app/offline.md), which sets a deadline; "First day of the week" in [Personalization](../../features/app/personalization.md).

## Left to the builder

- The exact storage of the new fields on the server, the sync payload shapes, and the module and component names.
- How the month in the picker is drawn (Quasar's `QDate` or a small custom grid), as long as it matches the wireframe and meets WCAG 2.2 AA.
- The region table for the first day of the week, where the browser doesn't provide it.
- Which palette commands to add for dates (e.g. "Schedule…", "Set deadline…" on the open task).
