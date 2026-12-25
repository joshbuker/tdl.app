# Plan 5: Recurring tasks

Date: 2026-12-24. Brainstormed on 2026-12-24. A builder check read it before the author; the calls it led to are marked "builder's call".

## Intent

Plan 5 is the fifth plan of the [v1 build order](2026-12-15-v1-build-order-design.md). Tasks can repeat, Todoist style: completing or skipping one brings the same task back at its next occurrence with its subtasks unchecked. Recurrence is part of the schedule, and is typed in plain English in the Schedule field ("every monday", "every! 2 weeks") or picked from a Repeat menu inside the Schedule picker. Typing one-off dates ("monday 3pm", "in 2 weeks") into date fields comes with it, moved here from plan 11 on 2026-12-24 because typing is how the author wants to set recurrence.

The author uses Todoist today and switches once all of v1 is built, so recurrence should feel familiar to a Todoist user, and plan 5 is judged by whether it's a sound base for later plans: Task history (plan 6) shows completions and skips, Natural-language entry (plan 11) reuses the date parser for titles, and Reminders (plan 15) move relative reminders with each occurrence.

## Goals

- **Recurring tasks** as written in [Recurring tasks](../../features/scheduling/recurring-tasks.md) (all its rules and scenarios): fixed schedules (daily; weekly on chosen weekdays; monthly on a day number, the last day, or the Nth weekday; yearly on a date; each every N of its unit) and intervals after completion.
- **Completing** a recurring task moves its schedule to the next occurrence, unchecks its subtasks and records the outcome. **Skip this occurrence** does the same without counting as completed. **Complete forever** completes it for good. Each has an Undo notice naming the next occurrence.
- **One Schedule field**: the Schedule picker opens with a text box that takes a one-off or a recurrence, shows what it understood as you type, and saves on Enter. Its Repeat row offers quick choices worded from the schedule's date, Custom, and Don't repeat. A recurring schedule shows as e.g. "Every Sat ↻" in task detail and with ↻ on task rows.
- **Typed dates in every date field** that exists (Schedule, Deadline, Prioritize), in English, accepting Todoist's phrasing. Deadline and Prioritize accept one-offs only.
- **Recurring tasks stay out of the graph**: a recurring task can't be linked, and a linked task can't be given a recurrence, each refused with an explanation; link search shows recurring tasks disabled with the reason.
- The Repeat placeholder in task detail (from the [task detail wireframe](wireframes/2026-12-14-task-detail-b1-v4.html)) is replaced.

## Non-goals

- **Parsing a new task's title** (`#List`, `@tag`, dates in the title, highlighting): plan 11, reusing this plan's parser.
- **Relative reminders moving with each occurrence**: plan 15, Reminders.
- **Task history's Activity view**: plan 6. Completions and skips are recorded now (the outcome field), and the slice's history list may show them plainly.
- **Projected future occurrences** in Upcoming or the calendar; **recurrence that ends on its own** (an end date or a count). Both are in "Ideas for later" in [Open items](../../open-items.md).
- **Languages other than English** for typed dates (Japanese is v2).
- **Hourly or minute-level repeats**, and more than one recurrence per task.

## Anti-goals

- **A task that skips or doubles an occurrence** because two devices completed it at once, or because the device was offline.
- **A recurring time that drifts** across a daylight saving change or a time zone the user travels to.
- **Typing that silently does something other than what the line under the text box said.**
- **Recurrence or parsing logic in Vue components.**

## Constraints

- From the screen map: Vue and Quasar, WCAG 2.2 AA, translations from day one, offline first, business logic out of components.
- The protocol changes freely until v1: development databases are reset, nothing is migrated.
- The recurrence rule, the schedule and the outcome are task content that end-to-end encryption will hide from the server in v2 ([End-to-end encryption](../../design-decisions/end-to-end-encryption.md)). So the server never computes occurrences or enforces recurrence rules; the device does.
- Dates follow [Floating dates, zoned times](../../design-decisions/floating-dates-zoned-times.md) and [Temporal, with a polyfill](../../design-decisions/temporal-with-polyfill.md).
- New dependencies go through [Dependency safety](../../design-decisions/dependency-safety.md).

## Approaches

Chosen by the author on 2026-12-24:

1. **How the rule is stored and computed:**
   - **Our own small rule format, computed with `Temporal`** (chosen): a JSON task field, e.g. `{ kind: 'fixed', every: 2, unit: 'week', weekdays: ['mon','thu'] }` or `{ kind: 'afterCompletion', every: 4, unit: 'week' }`. Fits "the last day instead of skipping", "after completion" and v2's conditions on values sent in through the API; no dependency.
   - iCalendar `RRULE` strings with the `rrule` library: a standard, but those patterns sit outside it, and the library hasn't released since 2023.
   - `RRULE` strings with our own evaluator: a partial iCalendar engine for no gain.
2. **Typed dates:**
   - **chrono-node for one-off dates, plus our own recurrence grammar** (chosen; see [Typed dates](../../design-decisions/typed-dates.md)): the long tail of date formats for free, and a Japanese parser for v2. The author's caveat: if turning chrono's results into `Temporal` complicates things more than it saves, replace it with our own parser.
   - All our own parser on `Temporal`: no dependency, but the whole date grammar is ours to write and maintain.
   - rrule's `fromText`, compromise, and smaller parsers were ruled out (table in the decision record).
3. **Where recurrence lives in the UI:** one Schedule field, as in Todoist (chosen), rather than a separate Repeat row, with a click-only Repeat menu inside the Schedule picker as well as typing.

## Design

### The rule and occurrences (domain)

- A new task content field, `recurrence`: null, or a rule object. `fixed` rules carry `every`, `unit` (`day`, `week`, `month`, `year`) and, per unit, `weekdays`, a month day (1 to 31), `last`, or an Nth weekday (1st to 4th, or last), or a yearly month and day; plus an **anchor date** and an optional **time of day**, so "every 3 months" from January 15 stays on the 15th, "every 2 weeks" keeps its week parity, and "every Monday at 9" stays at 9:00 even when one occurrence is rescheduled (author, 2026-12-24: the time belongs to the rule, as in Todoist). `afterCompletion` rules carry `every` and `unit`. The format has room for v2's conditions but defines none.
- A second content field, `occurrence`, holds the slot the task is on (the rule's date and time for this occurrence), set whenever the schedule moves to a new occurrence or a recurrence is set. Rescheduling changes only `schedule`, so the next occurrence counts from `occurrence`: "every Monday" moved to the Friday before and completed then goes to the Monday after (builder's call from the review, 2026-12-24; it avoids doubling an occurrence).
- Validation (`validateField('task', 'recurrence', …)`) checks the shape, as the other date fields do. Setting a recurrence needs a schedule with a date; choosing "No date" on a recurring task clears `recurrence` too, in the same held action (builder's call, 2026-12-24).
- **Next occurrence** (pure functions on `Temporal`):
  - Fixed: the first occurrence of the rule strictly after both `occurrence` and today in the account's time zone (for a timed schedule, after now). Missed occurrences aren't replayed.
  - After completion: the completion day in the account's zone plus `every` `unit`s, at the rule's time of day (taken from the schedule when the rule is set; builder's call from the plan review, consistent with "the time belongs to the rule"); a date-only rule stays date-only.
  - A day a month lacks (31st, February 29) falls on its last day.
  - Timed rules produce their time of day in the zone of the task's schedule value (the account's zone when it has none), so 9:00 stays 9:00 across daylight saving.
- **First occurrence** when a recurrence is added to a task without a schedule: the first that hasn't passed (today counts for a date-only rule, or one whose time is still to come); today for after-completion.
- **Quick choices** for the Repeat menu, worded from the schedule's date (or today): every day, every weekday, every week on that weekday, every month on that day, every year on that date. Also a rule-to-text function for display ("Every 2 weeks on Mon and Thu", "Every Sat ↻"), through translations.

### Completing, skipping and Complete forever (sync)

- Completing a recurring task writes ordinary content changes, as one held action with one Undo: `schedule` set to the next occurrence, each checked subtask's `checked` set to false, and an `outcome` field recording `{ result: 'completed' | 'skipped', occurrence: <the schedule value completed> }`. `completedAt` stays null. Skip writes the same with `result: 'skipped'`.
- Because the new schedule is an absolute value, two devices completing the same occurrence offline both write the same schedule: the task moves forward once, and history holds both outcomes, as the spec asks.
- Complete forever sets `completedAt` as for any task, writes `outcome` with `result: 'completedForever'` so history can tell it apart (builder's call, 2026-12-24), and leaves the recurrence in place, so marking it incomplete again brings back a recurring task at its current occurrence.
- Undo restores the earlier schedule, the subtasks' checked states and the earlier outcome, by the held-action mechanism the earlier plans use (`UndoController`).
- Today's "Show completed" doesn't list a recurring task's completions.

### Typed dates (domain)

- A `parseDateInput(text, ctx)` in the domain package returns a one-off value (date, date-time, optionally a duration if chrono gives a range), a recurrence with its first occurrence, or nothing understood. `ctx` carries now, the account's time zone, and the field (schedule accepts recurrence; deadline and prioritize reject it with a reason).
- chrono-node handles one-off phrases; its `Date` results become `Temporal` values in the account's zone at that one boundary. Our grammar handles "every …", "every other …", "every 3rd friday", "every last day", "every weekday", "every! 2 weeks" and "2 weeks after I finish it", and hands any start or time inside the phrase to the one-off parser.
- Parsing runs only on the device; values are stored and synced as before.

### Linking rules

- The domain's link rules refuse a link with a recurring task at either end, and `recurrence` can't be set on a task with links. Both checks run on the device (the server can't read recurrence once content is encrypted), consistent with how loops are handled in [Link tasks](../../features/dependencies/link-tasks.md).
- Link search shows recurring tasks disabled, "Repeats, so it can't be linked".
- **Merged conflicts** (author, 2026-12-24): changes made at once on different devices can still leave a recurring task linked. It is allowed and flagged, as loops are: task detail says "Repeats, so its links are ignored", offering to remove the links or the recurrence, and graph calculations (blocked, next up, redundant links, implied dates) ignore its links until then. A recurrence left without a schedule the same way is ignored until the task has a date (builder's call).

### On screen

- As in the [schedule-and-repeat wireframe](wireframes/2026-12-24-schedule-and-repeat.html), desktop and phone side by side. The author asked for room to try variations of the picker while building, so the wireframe is a starting point, not a fixed layout.
- **Schedule picker** (the existing `DatePicker`/`TaskDates`): a text box first, focused when the picker opens, with the understood result beneath it; then the quick dates, the month, Time, Duration, and a Repeat row that opens quick choices, Custom and Don't repeat. Deadline and Prioritize get the same text box.
- **Custom** (in place of the picker on desktop, the next sheet on phones): "On a schedule" or "After I finish it"; every N units; weekday buttons; monthly choices; a yearly date; a summary of what completing would do; Save.
- **Task detail ⋯ menu** on recurring tasks: Skip this occurrence and Complete forever. **Task rows** show ↻ after the date. **Undo notices** name the next occurrence ("Take out trash: next is Mon 28 Dec").

### Testing

- One failing acceptance test per scenario in Recurring tasks, and the "Recurring date in a date field" and "Recurring tasks can't be linked" scenarios in Natural-language entry and Link tasks, named after the scenario.
- Unit tests for next-occurrence and first-occurrence across every pattern, short months, leap years, daylight saving changes in both directions, late and early completion, anchors after rescheduling; for the parser over a table of phrases (one-offs, recurrences, Todoist forms, and things it must not understand); and for the date tests on the built-in `Temporal` and the polyfill, as the decision record requires.
- A headless test that two devices completing the same occurrence offline converge on one next occurrence with two outcomes.
- Screenshots of the picker, Custom, the ⋯ menu and rows compared with the wireframe, desktop and phone, before calling it done.
- Specs move to Implemented when their scenarios pass: Recurring tasks, except its relative-reminders rule, which Reminders (plan 15) builds (its title-typing scenario moved to Natural-language entry on 2026-12-24); Natural-language entry stays Specified with its date-field scenarios passing, since titles come in plan 11.

## Left to the builder

- The exact JSON of the rule and outcome fields, and how they are stored in the device store and server schema.
- How the text box handles partial input (when to show "not understood", whether to offer completions).
- Task order within the plan, provided each task ends with the app working.
- Moving a piece to a neighbouring plan if it turns out to fit better there, saying why.
