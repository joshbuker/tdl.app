# Plan 5: Recurring tasks — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tasks repeat, Todoist style: completing or skipping one brings it back at its next occurrence with its subtasks unchecked; recurrence is part of the schedule, typed in English ("every monday", "every! 2 weeks") or picked from a Repeat menu in the Schedule picker, and every date field accepts typed one-off dates.

**Architecture:** The rule, the current occurrence slot and the last outcome are three new task content fields, validated by the domain on device and server alike. All occurrence arithmetic is pure domain code on `Temporal`; the server never computes occurrences. Completing or skipping writes ordinary field changes (schedule, occurrence, outcome, each subtask's `checked`) as one held action, so two devices completing the same occurrence converge. `buildGraph` leaves out links with a recurring end by default, so merged conflicts never block; task detail's link rows build their graph with those links kept, so nothing disappears from view. Typed dates are parsed in the domain: chrono-node for one-offs, our own grammar for recurrence.

**Tech Stack:** TypeScript, Vue 3 + Quasar 2 (Vite), Fastify + Postgres, SQLite on devices, Vitest, Playwright, pnpm, `Temporal` (with temporal-polyfill), new: `chrono-node` ^2.10.3, inside `nix-shell`.

**Spec:** [Plan 5 design](../specs/2026-12-24-plan-5-recurring-tasks-design.md) (approved 2026-12-24); behaviour from [Recurring tasks](../../features/scheduling/recurring-tasks.md), [Natural-language entry](../../features/tasks/natural-language-entry.md) (date fields only), [Link tasks](../../features/dependencies/link-tasks.md), [Schedule](../../features/scheduling/schedule.md); decision [Typed dates](../../design-decisions/typed-dates.md); wireframe [schedule and repeat](../specs/wireframes/2026-12-24-schedule-and-repeat.html).

## Global Constraints

- Develop and run everything inside `nix-shell`; install nothing globally. Commands: `nix-shell --run '<command>'` from the repository root. Tests: `pnpm test <paths>`; types: `pnpm typecheck`; lint: `pnpm lint`; e2e: `pnpm test:e2e <files>`.
- The protocol changes freely until v1: no `PROTOCOL_VERSION` bump, no migration. Content fields need no server schema change (the server stores operations and validates content with `validateField`).
- Domain and sync code return codes, IDs and structured values, never English. Every user-visible string is an i18n key in `apps/client/src/i18n/en-US.json` (`keys.test.ts` keeps passing); notice factories go in `shell/notices.ts`.
- Business logic in `packages/*` or `apps/client/src/display|forms|shell/*.ts` with unit tests, never in `.vue` files.
- Domain code never touches `Temporal` at module load (the client's polyfill loads at boot). Domain tests already run twice (native and forced polyfill, `packages/domain/vitest.config.ts`); new date tests go in `packages/domain/test/` so they run in both.
- `chrono-node` is used only inside `packages/domain/src/typed-dates.ts`, and only its parsed **components** (`start.get('year' | 'month' | 'day' | 'hour' | 'minute')`, `start.isCertain(...)`), never its `Date` results, so time zones are ours alone (see Task 5).
- A task **recurs** when `recurrence !== null && schedule !== null` (`isRecurring(task)` in the domain). A rule without a schedule is ignored everywhere.
- Next occurrence of a fixed rule: the first occurrence strictly after both the task's `occurrence` and today in the account's zone (for a rule with a time: after now). After completion: the completion day in the account's zone plus `every` `unit`s, at the rule's time if it has one (the rule's time is the schedule's time when the rule is set; rescheduling one occurrence doesn't change it, per the author's "the time belongs to the rule"). A month day a month lacks falls on its last day. Timed occurrences use the zone of the task's current schedule value, else the account's zone.
- Every user change is held with an Undo notice through `UndoController.edit`, one `edit` per user action: completing a recurring task, Skip this occurrence, Complete forever, setting or clearing a recurrence, Remove links. `UndoController.edit(notice, run)` fixes the notice before `run`, and `NoticeText.params` are plain strings: compute the next occurrence with `nextOccurrence` and render its date to a string (a `dateText(value: string) => string` passed in from the composable) before calling `edit`. New notice keys go in `NOTICE_KEYS` (`shell/notices.ts`).
- New error codes extend the closed `FieldError['code']` union (`packages/domain/src/validation.ts`) and `LinkRejection` (`graph/link-rules.ts`); each needs its `errors.<code>` key in en-US and its entry in `apps/client/src/i18n/keys.test.ts`, in the same task.
- Typing in the Schedule field: a typed recurrence sets the rule; a typed one-off on a recurring task replaces the rule (clears it), as in Todoist; picking a calendar day, quick date or time reschedules only the current occurrence.
- Copy (en-US): menu items "Skip this occurrence", "Complete forever"; notices "{title}: next is {date}" (complete), "Skipped {title}: next is {date}" (skip), "Completed {title} forever", "{title} repeats {rule}", "{title} stopped repeating", "Removed {count} links"; link refusal and disabled reason "Repeats, so it can't be linked"; conflict flag "Repeats, so its links are ignored" with actions "Remove links" and "Stop repeating"; refusal in Deadline and Prioritize "Only the schedule can repeat".
- WCAG 2.2 AA: targets at least 24 px; ↻ on rows has a text alternative ("Repeats"); weekday buttons are toggle buttons with `aria-pressed`; the typed-date result line is announced (`aria-live="polite"`).
- Phone layout below Quasar's `sm` breakpoint (`$q.screen.lt.sm`), as the wireframe shows. The author wants to try variations of the picker: the wireframe is a starting point, and layout changes agreed with the author while building are fine.
- Acceptance tests: `describe` title = the spec's title, test name = the scenario's title; only scenario tests go in `*.acceptance.test.ts` files. Add each scenario to `scenario-scope.json` in the task whose test covers it.
- Electron tests never open windows on the user's screen: only through `pnpm test:electron`.
- Subagent commits name their files (`git add <paths>`), never `git add -A`.

## Review Focus

1. **An old anchor:** "every day" anchored ten years ago (or "every 2 weeks" from 2019) computes its next occurrence by arithmetic, not by stepping day by day. Test in Task 1 (a 30-year-old daily anchor answers within 5 ms).
2. **Daylight saving:** "every day at 02:30" in `Europe/Paris` across the spring-forward night gives 03:30 that day (Temporal's `disambiguation: 'compatible'`) and 02:30 again the next; "every Sunday at 09:00" across the autumn change stays 09:00 local. Test in Task 1.
3. **A recurring task opened on a device whose account zone is unknown** (the device falls back to its own zone, plan 4): completing still writes one absolute next schedule; the other device shows the same instant. Test in Task 2 with two replicas given different `timeZone`s.
4. **Typed text that only looks like a date** ("may", "march on", "sat down", "2", "every", "every blah"): nothing is understood, so Enter does nothing and the line says "Not understood"; a title-like phrase never becomes a date silently. Test in Task 5's phrase table.
5. **Clearing the schedule on one device while another completes the recurring task:** after settling, either the task has no schedule and no recurrence, or both are set; a recurrence without a schedule shows as not repeating and Repeat offers to set it again. Test in Task 2.

---

## File structure

| File | Responsibility |
| --- | --- |
| `packages/domain/src/recurrence.ts` (new) | Rule types, validation, occurrence arithmetic, first occurrence, quick repeats, `isRecurring` |
| `packages/domain/src/typed-dates.ts` (new) | `parseDateInput`: chrono-node for one-offs, our recurrence grammar |
| `packages/domain/src/model.ts`, `fields.ts`, `validation.ts`, `graph/graph.ts`, `view.ts`, `graph/link-rules.ts`, `index.ts` | Task fields, their validation, error codes, links with a recurring end left out of the graph (unless kept), the `recurring` link rejection |
| `packages/sync/src/state.ts`, `replica.ts` | Apply the new fields; `setRecurrence`, `completeOccurrence`, `completeForever`; clearing the schedule clears the rule |
| `apps/client/src/display/recurrence-text.ts` (new) | Rule, outcome and history lines as translatable text |
| `apps/client/src/forms/complete-task.ts`, `forms/date-picker.ts`, `forms/date-edit.ts`, `forms/create-task.ts`, `forms/repeat-picker.ts` (new), `composables/useDateEditing.ts` | Completing recurring tasks; picker results with typed text and repeats; saving a repeat from task detail and the create dialog; Custom's form model |
| `apps/client/src/components/DatePicker.vue`, `RepeatCustom.vue` (new), `TaskDates.vue`, `TaskDetailDialog.vue`, `CreateTaskDialog.vue`, `TaskListView.vue`, `TaskHistory.vue`, `TaskLinks.vue` | The text box and Repeat row, Custom, the ⋯ items, ↻ on rows, history lines, the conflict flag |
| `apps/server/test/acceptance/recurring-tasks.acceptance.test.ts`, `apps/client/e2e/recurring-tasks.acceptance.test.ts`, `apps/client/e2e/natural-language-entry.acceptance.test.ts` (new) | Acceptance tests |

---

### Task 1: Recurrence rules in the domain

**Files:**
- Create: `packages/domain/src/recurrence.ts`, `packages/domain/test/recurrence.test.ts`
- Modify: `packages/domain/src/model.ts`, `packages/domain/src/fields.ts`, `packages/domain/src/index.ts`, `packages/domain/test/fields.test.ts`

**Interfaces:**
- Produces (from `@tdl/domain`):

```ts
export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export type MonthlyOn = { day: number } | { last: true } | { nth: 1 | 2 | 3 | 4 | -1; weekday: Weekday };
interface Base { every: number; /** 'HH:MM', or absent for a date-only rule */ time?: string }
export type Recurrence =
  | (Base & { kind: 'fixed'; unit: 'day'; anchor: string })
  | (Base & { kind: 'fixed'; unit: 'week'; weekdays: Weekday[]; anchor: string })
  | (Base & { kind: 'fixed'; unit: 'month'; on: MonthlyOn; anchor: string })
  | (Base & { kind: 'fixed'; unit: 'year'; month: number; day: number; anchor: string })
  | (Base & { kind: 'afterCompletion'; unit: 'day' | 'week' | 'month' | 'year' });
export interface Outcome { result: 'completed' | 'skipped' | 'completedForever'; occurrence: string | null; at: string }
// Task gains: recurrence: Recurrence | null; occurrence: string | null; outcome: Outcome | null
export function isRecurring(task: Pick<Task, 'recurrence' | 'schedule'>): boolean;
export function isOccurrence(rule: Recurrence, date: Temporal.PlainDate): boolean;
export interface OccurrenceContext { now: Temporal.Instant; timeZone: string }
/** The next slot after completing or skipping, as a stored date value (date or RFC 9557 date-time). */
export function nextOccurrence(task: Pick<Task, 'recurrence' | 'schedule' | 'occurrence'>, ctx: OccurrenceContext): string;
/** Schedule and occurrence for a task given `rule` now: keeps a current schedule that is an occurrence, else the first occurrence that hasn't passed. */
export function firstOccurrence(rule: Recurrence, schedule: string | null, ctx: OccurrenceContext): string;
export type QuickRepeat = 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly';
export function quickRepeat(choice: QuickRepeat, from: DateValue): Recurrence; // worded from `from`; keeps its time
```

`anchor` is a `YYYY-MM-DD` date: the cadence's start (week parity for `every > 1`, month count for months, the year for years). `every` is an integer 1 to 999. Weekly `weekdays` is non-empty, without repeats. Monthly `day` 1 to 31.

- [ ] **Step 1: Write the failing tests** in `recurrence.test.ts` (dates: today is Thursday 2026-12-24, zone `Europe/Paris` unless stated):
  - Fixed weekly Monday, occurrence `2026-12-21`, completed on Wednesday 2026-12-23 → `'2026-12-28'`. Same, completed on Saturday 2026-12-19 with occurrence `2026-12-21` → `'2026-12-28'`. Completed on Monday 2026-12-21 → `'2026-12-28'`.
  - Interval: `afterCompletion` 4 weeks, `time: '10:00'`, completed 2027-03-10 → `'2027-04-07T10:00+02:00[Europe/Paris]'`; date-only completed 2027-03-10 → `'2027-04-07'`.
  - Monthly `{ day: 31 }` anchored 2027-01-31, occurrence `2027-01-31`, completed 2027-01-31 → `'2027-02-28'`; then occurrence `2027-02-28` → `'2027-03-31'`. Yearly 29 Feb → 28 Feb in 2027.
  - Every 3 months from 2027-01-15, occurrence `2027-01-15`, schedule moved to `2027-01-20`, completed 2027-01-20 → `'2027-04-15'`.
  - Weekly Monday at 09:00, occurrence `2026-12-28T09:00+01:00[Europe/Paris]`, schedule moved to 14:00 the same day, completed then → `'2027-01-04T09:00+01:00[Europe/Paris]'`.
  - Weekly Monday, occurrence `2026-12-28`, schedule moved to Friday 2026-12-25, completed Friday → `'2027-01-04'`.
  - Every 2 weeks on Mon and Thu anchored 2026-12-28, occurrence `2026-12-28` → `'2026-12-31'`; occurrence `2026-12-31` → `'2027-01-11'`.
  - Monthly 2nd Tuesday, last day, last Friday; every weekday from Friday → Monday.
  - Daily at 09:00, due yesterday, completed today at 08:00 → today 09:00; completed at 15:00 → tomorrow 09:00.
  - `firstOccurrence(daily 09:00, null, now = today 15:00)` → tomorrow 09:00; date-only daily → today; weekly Saturday with schedule `2026-12-26` → `'2026-12-26'`; `afterCompletion` with no schedule → today.
  - `quickRepeat('weekly', Sat 2026-12-26 09:00 Paris)` → weekly `['sat']`, `time: '09:00'`, anchor `2026-12-26`; `'monthly'` → `{ day: 26 }`; `'yearly'` → month 12 day 26; `'weekdays'` → Mon–Fri.
  - Review Focus 1: a daily rule anchored 1996-12-24 returns tomorrow in under 5 ms. Review Focus 2: daily 02:30 Paris across 2027-03-28 → `03:30` that day, `02:30` the next; Sunday 09:00 across 2027-10-31 stays 09:00.
  - `validateField('task', 'recurrence', …)`: accepts each shape above and `null`; rejects `every: 0`, `every: 1.5`, empty `weekdays`, `day: 32`, `time: '25:00'`, unknown `kind` (`invalid`). `'occurrence'` accepts `null` and any value `schedule` accepts. `'outcome'` accepts the `Outcome` shape and `null`.
- [ ] **Step 2: Run** `nix-shell --run 'pnpm test packages/domain'` — the new tests fail.
- [ ] **Step 3: Implement** `recurrence.ts` and the three fields in `fields.ts` and `model.ts`. Jump close to the bound arithmetically before stepping (whole periods from the anchor), so no loop runs more than about one period of candidates. Times are wall-clock: build `ZonedDateTime` with `disambiguation: 'compatible'`.
- [ ] **Step 4: Run** — pass, on both domain projects; then `nix-shell --run 'pnpm typecheck'` (fix every `Task` literal that now lacks the three fields: default them to `null` where tasks are created, e.g. `packages/sync/src/state.ts:68`).
- [ ] **Step 5: Commit** — "Recurrence rules in the domain: rule format, validation, occurrences".

### Task 2: Recurring tasks in sync, on the server and headless

**Files:**
- Modify: `packages/sync/src/state.ts` (apply `recurrence`, `occurrence`, `outcome`), `packages/sync/src/replica.ts`, `packages/domain/src/graph/link-rules.ts` (rejection `{ code: 'recurring'; taskId: Id }`), `packages/domain/src/validation.ts` (code `'linked'`), `apps/client/src/display/create-display.ts` (`CANT_LINK_KEYS` and `cantLinkKey` take `'recurring'` → `create.cantLink.recurring`), `apps/client/src/i18n/en-US.json` (`errors.linked`, `errors.recurring`, `create.cantLink.recurring`), `apps/client/src/i18n/keys.test.ts`, `scenario-scope.json`
- Create: `apps/server/test/acceptance/recurring-tasks.acceptance.test.ts`, `apps/server/test/recurring.test.ts`
- Test also: `packages/sync/test/replica.test.ts`, `apps/server/test/acceptance/link-tasks.acceptance.test.ts`

**Interfaces:**
- Consumes: Task 1's types and functions.
- Produces (`Replica`, each permission-checked as `can(..., 'edit', taskId)`, returning `Validated`, taking `options?: EditOptions`):

```ts
/** Sets or clears the rule. Setting writes recurrence, schedule and occurrence from firstOccurrence(rule, task.schedule, ctx); refused `{ field: 'recurrence', code: 'linked' }` when a live (not trashed) link touches the task. Clearing writes recurrence null only. */
setRecurrence(taskId: Id, rule: Recurrence | null, ctx: OccurrenceContext, options?: EditOptions): Promise<Validated<void>>;
/** Completing or skipping a recurring task: schedule and occurrence to nextOccurrence, every checked subtask to unchecked, outcome { result, occurrence: the slot completed, at: ctx.now }. Returns the new schedule. `invalid` unless isRecurring. */
completeOccurrence(taskId: Id, result: 'completed' | 'skipped', ctx: OccurrenceContext, options?: EditOptions): Promise<Validated<string>>;
/** completedAt = ctx.now, outcome { result: 'completedForever', … }; the rule stays. */
completeForever(taskId: Id, ctx: OccurrenceContext, options?: EditOptions): Promise<Validated<void>>;
```

  `setTaskField(taskId, 'schedule', null)` on a task with a recurrence also writes `recurrence: null` in the same call. `addLink` returns `{ ok: false, rejection: { code: 'recurring', taskId } }` when either end `isRecurring` (checked before `cycle`); `checkNewLink` does the check, reading `recurrence`/`schedule` from the graph's tasks.

- [ ] **Step 1: Write the failing sync tests**: `completeOccurrence` writes the four kinds of change in one `emit` (one held action); a viewer gets `forbidden`; `setRecurrence` on a linked task gets `linked`; clearing the schedule clears the rule; `completeOccurrence` on a non-recurring task is `invalid`.
- [ ] **Step 2: Run** `nix-shell --run 'pnpm test packages/sync'` — fail. **Step 3: Implement.** **Step 4: Run** — pass.
- [ ] **Step 5: Write the failing acceptance tests** — `describe('Recurring tasks')` in the server acceptance file, two devices each, `ctx` with a fixed `now` and `timeZone: 'Europe/Paris'`, one test per scenario: "Fixed schedule", "Interval after completion", "Subtasks reset", "Recurring tasks can't be linked", "Skip an occurrence" (outcome `skipped`, `completedAt` stays null), "Completed late", "Completed early", "Complete forever", "Undo a recurring completion" (through `withUndo`; the schedule and Wash's `checked` are back on both devices), "The last day of short months", "A rescheduled occurrence keeps the anchor", "A rescheduled time comes back", "Moved earlier, completed early", "Adding a recurrence sets the schedule". In `link-tasks.acceptance.test.ts`, "Recurring tasks can't be linked" (Link tasks' own scenario) the same way.
- [ ] **Step 6: Write the failing plain server tests** in `apps/server/test/recurring.test.ts`: two devices offline complete the same occurrence, then settle → one next schedule on both, two `outcome` operations in `replica.history(taskId)` (the design's convergence promise); Review Focus 3 (devices with `timeZone` `Europe/Paris` and `America/New_York` complete a timed occurrence → the same stored instant on both); Review Focus 5 (one clears the schedule, the other completes, offline → after settling, `isRecurring` is false or both fields are set, never a rule with a schedule cleared but `occurrence` advanced past it); the server rejects a pushed `recurrence` with `every: 0` as `invalid` (push it with `server.push(user, { type: 'task', id }, { meta: null, content: { field: 'recurrence', value: … } })`; `pushEdit` takes strings only).
- [ ] **Step 7: Run** `nix-shell --run 'pnpm test apps/server/test/acceptance/recurring-tasks.acceptance.test.ts apps/server/test/acceptance/link-tasks.acceptance.test.ts apps/server/test/recurring.test.ts'` — fail, implement what's missing, then pass; then the whole server suite and `nix-shell --run 'pnpm typecheck && pnpm test apps/client/src/i18n'`. Add the scenarios to `scenario-scope.json`.
- [ ] **Step 8: Commit** — "Recurring tasks in sync: complete, skip, complete forever, links refused".

### Task 3: Merged conflicts, and links in the app

**Files:**
- Modify: `packages/domain/src/graph/graph.ts` (`buildGraph(tasks, links, options?: { keepRecurringLinks?: boolean })`: by default leaves out links with an `isRecurring` end), `packages/domain/src/view.ts` (`userGraph` passes the option through), `apps/client/src/display/task-detail-display.ts` (link rows from a graph built with `keepRecurringLinks: true`, each such row marked `ignored`; status flags such as blocked and next up still from the default graph; a `repeatsWithLinks: boolean` flag), `apps/client/src/components/TaskLinks.vue` or `TaskDetailDialog.vue` (the flag with "Remove links" and "Stop repeating"), `apps/client/src/i18n/en-US.json`
- Test: `packages/domain/test/graph.test.ts`, `apps/client/src/display/create-display.test.ts`, `apps/client/src/display/task-detail-display.test.ts`, `apps/server/test/recurring.test.ts`
- Notice keys `undo.linksRemoved`, `undo.repeatStopped` in `shell/notices.ts` and en-US.

**Interfaces:**
- Consumes: `isRecurring`, the `recurring` rejection (Task 2).
- Produces: `TaskDetailView.repeatsWithLinks` (true when the task `isRecurring` and any link in device state touches it, trashed links excluded). "Remove links" removes each such link the user may remove, as one held action; "Stop repeating" is `setRecurrence(taskId, null)`, held.

- [ ] **Step 1: Write the failing tests**: `buildGraph` with A (recurring) → B gives B no prerequisites and next up includes B; link search over a recurring candidate gives `disabled: 'recurring'`; `taskDetailView` of a recurring task with a link sets `repeatsWithLinks` and **still lists that link** (marked `ignored`), and the task at its other end still lists it too. Server test: device one links A → B while device two, offline, sets A's recurrence; after settling, `nextUp` on both includes B (the harness's `nextUp` goes through `buildGraph`, so it sees the rule).
- [ ] **Step 2: Run** `nix-shell --run 'pnpm test packages/domain apps/client/src/display apps/server/test/recurring.test.ts'` — fail. **Step 3: Implement.** **Step 4: Run** — pass.
- [ ] **Step 5: Commit** — "Recurring tasks linked by merged changes are flagged and their links ignored".

### Task 4: Completing, skipping and Complete forever in the app

**Files:**
- Create: `apps/client/src/display/recurrence-text.ts`, `apps/client/src/display/recurrence-text.test.ts`
- Modify: `apps/client/src/forms/complete-task.ts`, `apps/client/src/composables/useCompleteTask.ts`, `apps/client/src/shell/notices.ts` (and `NOTICE_KEYS`), `apps/client/src/display/task-detail-display.ts` (`DetailDates` and `TaskDetailView` gain `recurrence: Recurrence | null` and `recurring: boolean`), `apps/client/src/components/TaskDetailDialog.vue` (⋯ menu items, only when `recurring`; widen the menu's `v-if="phone || view.canDelete"` so editors who can't delete still see them), `apps/client/src/display/task-display.ts` and `preset-display.ts` (`TaskRow.repeats: boolean`), `apps/client/src/components/TaskListView.vue` (↻ after the date), `apps/client/src/components/TaskHistory.vue` (renders outcome and recurrence lines from `recurrence-text.ts`; no new wording logic in the `.vue` file), `apps/client/src/i18n/en-US.json`
- Test: `apps/client/src/forms/complete-task.test.ts`, `apps/client/src/display/task-display.test.ts`

**Interfaces:**
- Consumes: `completeOccurrence`, `completeForever` (Task 2).
- Produces: `recurrenceText(rule: Recurrence, o: DateTextOptions): Text` (e.g. key `repeat.weekly` with weekdays "Mon and Thu", "Every 2 weeks on Mon and Thu", "Every Sat"; "2 weeks after completion"), used by Task 6 too; `historyLine(change): Text | null` for outcome and recurrence changes; `completeTask` routes a recurring task to `completeOccurrence('completed')` with notice `notices.nextOccurrence(title, dateText(next))`, `next` computed with `nextOccurrence` before `undo.edit`; `skipOccurrence(undo, replica, taskId, ctx, dateText)` and `completeForever(undo, replica, taskId, ctx)` in `complete-task.ts`. `ctx.timeZone` comes from the resolved settings (`controller.settings().timeZone`), `ctx.now` from the clock.

- [ ] **Step 1: Write the failing tests**: completing a recurring task holds one action whose notice is `undo.nextOccurrence` with the next date's text, and doesn't set `completedAt`; skip's notice is `undo.skipped`; Complete forever sets `completedAt`; a row of a recurring task has `repeats: true`; `recurrenceText` for every rule shape in Task 1's tests.
- [ ] **Step 2: Run** `nix-shell --run 'pnpm test apps/client/src'` — fail. **Step 3: Implement**, including the history lines ("Completed, for Mon 28 Dec", "Skipped", "Completed forever", "Set to repeat every Sat", "Stopped repeating") and the menu items. **Step 4: Run** — pass.
- [ ] **Step 5: Commit** — "Complete, Skip this occurrence and Complete forever in the app, with Undo".

### Task 5: Typed dates

**Files:**
- Create: `packages/domain/src/typed-dates.ts`, `packages/domain/test/typed-dates.test.ts`
- Modify: `packages/domain/package.json` (`"chrono-node": "^2.10.3"`), `packages/domain/src/index.ts`, `pnpm-lock.yaml`

**Interfaces:**
- Produces (from `@tdl/domain`):

```ts
export type DateInputField = 'schedule' | 'deadline' | 'prioritize';
export type ParsedDateInput =
  | { kind: 'date'; value: string; duration: string | null } // a stored date value (date or RFC 9557 date-time), optional ISO duration
  | { kind: 'recurrence'; rule: Recurrence; schedule: string } // schedule = firstOccurrence
  | { kind: 'rejected'; code: 'recurrence-not-allowed' }
  | { kind: 'none' };
/** `schedule`: the task's current schedule, so a recurrence's first occurrence is the one setRecurrence will save (firstOccurrence(rule, schedule, ctx)). `weekStart`: ISO day 1–7, from `weekStartOf` (display/week-start.ts). */
export function parseDateInput(text: string, field: DateInputField, ctx: OccurrenceContext & { weekStart: number; schedule: string | null }): ParsedDateInput;
```

- [ ] **Step 1: Add the dependency** — `nix-shell --run 'pnpm --filter @tdl/domain add chrono-node@^2.10.3'`; `nix-shell --run 'pnpm check:licences'` passes; read the installed package's `package.json` for install scripts (there must be none).
- [ ] **Step 2: Write the failing phrase-table test** (now = Thursday 2026-12-24 15:00 Paris), each row a `test.each` entry: "monday" → `2026-12-28` (the coming Monday, though last Monday is closer); "dec 1" → `2027-12-01`; "monday 3pm" → `2026-12-28T15:00+01:00[Europe/Paris]`; "tomorrow" → `2026-12-25`; "in 2 weeks" → `2027-01-07`; "25 dec" and "dec 25" → `2026-12-25`; "next friday"; "every monday" → weekly `['mon']` from `2026-12-28`; "every saturday" with `schedule: '2027-01-02'` → schedule `2027-01-02` (kept, it's an occurrence); "every monday at 9am" → `time: '09:00'`; "every day at 9" → schedule tomorrow 09:00; "every weekday"; "every other week" → `every: 2`; "every 3rd friday" → monthly `{ nth: 3, weekday: 'fri' }`; "every last day" → `{ last: true }`; "every 31st" → `{ day: 31 }`; "every year on 26 dec"; "every! 2 weeks" and "2 weeks after I finish it" → `afterCompletion` 2 weeks; "every monday" for `deadline` → `rejected`; Review Focus 4: "may", "march on", "sat down", "2", "every", "every blah", "" → `none`.
- [ ] **Step 3: Run** `nix-shell --run 'pnpm test packages/domain'` — fail.
- [ ] **Step 4: Implement.** Our grammar first (a leading "every"/"every!" or a trailing "after I finish it" / "after completion"), handing any "at …" or "starting …" to chrono; otherwise chrono with `{ forwardDate: true }` (without it a bare weekday resolves to the closest one, often in the past) and a reference built from the wall-clock now in `ctx.timeZone` (a `Date` whose UTC fields are that wall-clock time, with `timezone: 0`), reading only components, then building `Temporal` values in `ctx.timeZone`. chrono reads its reference with system-local `Date` getters, so relative phrases with hours ("in 2 hours") are computed by us from `ctx.now`, not taken from chrono, and the typed-dates tests also run under `TZ=America/New_York` (add a vitest project or a `process.env.TZ` setup file for that test file) to prove the machine's zone doesn't leak in. Accept a chrono result only if it covers the whole trimmed text. If chrono proves awkward here, the decision record allows replacing it with our own one-off grammar: say so in the report and update `docs/design-decisions/typed-dates.md`.
- [ ] **Step 5: Run** — pass on both domain projects. **Step 6: Commit** — "Typed dates: one-offs through chrono-node, our recurrence grammar".

### Task 6: The Schedule picker: typing and Repeat

**Files:**
- Create: `apps/client/src/forms/repeat-picker.ts`, `apps/client/src/forms/repeat-picker.test.ts`, `apps/client/src/components/RepeatCustom.vue`, `apps/client/e2e/recurring-tasks.acceptance.test.ts`, `apps/client/e2e/natural-language-entry.acceptance.test.ts`
- Modify: `apps/client/src/forms/date-picker.ts` (typed text; `PickerResult = { kind: 'dates'; value: PickerValue; replacesRepeat: boolean } | { kind: 'repeat'; rule: Recurrence | null }`), `apps/client/src/components/DatePicker.vue` (emits `PickerResult`; the text box first, focused on open, with the result line; for `schedule`, the Repeat row with quick repeats, Custom, Don't repeat), `apps/client/src/components/TaskDates.vue` (the Schedule row shows `recurrenceText` with ↻ when recurring; its `save` prop takes a `PickerResult`), `apps/client/src/composables/useDateEditing.ts` and `apps/client/src/forms/date-edit.ts` (a held `setRecurrenceHeld(undo, replica, taskId, rule, ctx)`, notice `undo.repeatSet` / `undo.repeatStopped`; a typed one-off with `replacesRepeat` clears the rule in the same held action), `apps/client/src/components/CreateTaskDialog.vue` and `apps/client/src/forms/create-task.ts` (a repeat chosen in the create dialog is set with `setRecurrence` right after `createTask`, in the same held action), `apps/client/src/i18n/en-US.json`, `scenario-scope.json`. The task detail wireframe's Repeat slot has no placeholder in code; the Schedule row takes its place.

**Interfaces:**
- Consumes: `parseDateInput`, `quickRepeat`, `firstOccurrence` (Tasks 1, 5), `setRecurrence` (Task 2), `recurrenceText` (Task 4).
- Produces: `CustomRepeat` (the Custom form's state: mode `schedule | afterCompletion`, `every`, `unit`, `weekdays`, monthly choice, yearly date, optional time) with `customRepeatOf(rule | null, from: DateValue): CustomRepeat`, `ruleOf(c: CustomRepeat, from: DateValue): Recurrence | null` (null when incomplete), and `customSummary(c, task, ctx): { rule: Text; next: string | null }` for the "Next after completing" line.

- [ ] **Step 1: Write the failing unit tests** in `repeat-picker.test.ts`: `customRepeatOf(ruleOf(c))` round-trips each shape; `ruleOf` with no weekdays is null; the summary for every 2 weeks Mon and Thu at 09:00 from Mon 2026-12-28 says next `2026-12-31T09:00…`. In `date-picker.test.ts`: typed "monday 3pm" gives a picker value with date and time; typed "every saturday" gives a repeat; typed "every monday" in Deadline gives the `recurrence-not-allowed` error; typed "monday" on a recurring task gives `replacesRepeat: true`, while picking a calendar day gives `replacesRepeat: false`; a create-dialog repeat produces `createTask` then `setRecurrence` in one held action (`create-task.test.ts`).
- [ ] **Step 2: Run** `nix-shell --run 'pnpm test apps/client/src/forms'` — fail. **Step 3: Implement** the form logic. **Step 4: Run** — pass.
- [ ] **Step 5: Build the picker** as in the wireframe, desktop and phone: Enter in the text box saves what the result line shows (nothing when it says "Not understood"); picking a quick repeat saves at once; Custom replaces the picker's body on desktop and is the next sheet on phones, with Save and Cancel (Back on phones). Choosing "No date" on a recurring task clears the rule (Task 2 does it in `setTaskField`). Keep `apps/client/e2e/date-picker.test.ts` and `schedule.acceptance.test.ts` green: the focused text box must not swallow their keyboard steps (adjust the tests only where the new box changes focus order, and say so).
- [ ] **Step 6: Write the failing e2e acceptance tests** — `describe('Recurring tasks')`: "Recurrence in the schedule field", "Set a recurrence without typing", "Interval in Todoist's phrasing", "Only the schedule recurs"; `describe('Natural-language entry')`: "Recurring date in a date field". Run `nix-shell --run 'pnpm test:e2e e2e/recurring-tasks.acceptance.test.ts e2e/natural-language-entry.acceptance.test.ts'` — pass after fixes. Add the scenarios to `scenario-scope.json`.
- [ ] **Step 7: Screenshots**, desktop and phone (dark theme): the picker with "every saturday" typed, the Repeat menu, Custom both modes, task detail's ⋯ menu on a recurring task, rows with ↻, the conflict flag. Compare with the wireframe and show them to the author, who may want to try variations before this task closes.
- [ ] **Step 8: Commit** — "Schedule picker: typed dates and repeats, the Repeat menu and Custom".

### Task 7: Finish

**Files:**
- Modify: `docs/features/scheduling/recurring-tasks.md` (Status: Implemented, noting that relative reminders come with Reminders), `docs/features/tasks/natural-language-entry.md` (Status: Specified), `docs/features/dependencies/link-tasks.md` (if all its scenarios pass), `scenario-scope.json` (drop Implemented specs), `docs/open-items.md` ("Next steps": plan 5 done, next plan 6; a "Follow-ups from plan 5" section for deferred findings)

- [ ] **Step 1: Run everything:** `nix-shell --run 'pnpm lint && pnpm typecheck && pnpm test && pnpm check:licences'`, then `nix-shell --run 'pnpm test:e2e && pnpm check:scenarios'` (`check:scenarios` reads `reports/playwright.json`, so it runs after the e2e run), then `nix-shell --run 'pnpm test:electron'`. Expected: all pass, no orphaned or missing scenarios.
- [ ] **Step 2: Update the docs** above.
- [ ] **Step 3: Commit** — "Plan 5 done: recurring tasks implemented".
