# Plan 11: Natural-language entry in titles — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dates, repeats, deadlines, lists and tags typed in a title are highlighted, shown as chips, and saved as the task's details, for new tasks and title edits.

**Architecture:** One pure function in `packages/domain` finds the parts of a title, using the date fields' own parser. A client class (`TitleDraft`) keeps the text and which of its characters are new, across every change to the box; dismissing and picking by chip only mark characters as no longer new. One component draws the highlights and the menu, used by the create dialog and task detail. Saving reuses `createTask`, and one new function for title edits. The server only gains the new setting's validation, which it shares; in sync, `Replica.createList` accepts an ID, as `createTask` and `createTag` do. Nothing changes in the protocol.

**Tech Stack:** TypeScript, Vue 3 + Quasar 2, Temporal, chrono-node, Vitest, Playwright, pnpm. No new dependencies.

**Spec:** [Plan 11 design](../specs/2026-12-30-plan-11-natural-language-entry-design.md); behaviour from [Natural-language entry](../../features/tasks/natural-language-entry.md); layout from the [wireframe](../specs/wireframes/2026-12-30-natural-language-entry.html), binding. Where they differ, the feature spec wins, then the design.

## Global Constraints

- **Branch:** `plan-11-natural-language-entry`. Never push. Merging follows `CLAUDE.md`, "Merging a finished plan".
- **Commands:** when `IN_NIX_SHELL` is set, run `pnpm …` directly, otherwise `nix-shell --run '<command>'`. Install nothing.
- **Tests per task:** the test files for what the task touched, plus `pnpm typecheck` and `pnpm lint`, all at the same time. Browser tests run on their own, after `node apps/client/tools/build-if-changed.ts`. Each test signs up its own username. Full suites run in Task 5.
- No `PROTOCOL_VERSION` bump, no migration, no new dependencies.
- Domain code returns codes, IDs and values, never English. Every visible string is a key in `apps/client/src/i18n/en-US.json`, and `keys.test.ts` keeps passing.
- Logic goes in `packages/*` or `apps/client/src/{display,forms,shell}/*.ts` with unit tests, never in `.vue` files.
- WCAG 2.2 AA: targets at least 24 px, 4.5:1 text contrast in both themes, nothing told by colour alone (highlights are underlined too), everything reachable by keyboard.
- Acceptance tests: `describe` is the spec's title, the test name is the scenario's title, only scenarios go in `*.acceptance.test.ts`. A task adds its scenarios to `scenario-scope.json`.
- Commits name their files, never `git add -A`, and end with the attribution lines the session gives.
- Agents run on a named model, never Fable; the final review on Opus.

## Review Focus

1. **Ordinary titles stay whole:** "Book 2 weeks holiday", "Vitamins twice a day", "Add 1/2 cup", "march on", "C# notes", "mail a@b.com", "Take 2 a day", "Buy 5 p stamps", "Plan the day", "Fix #Home's roof" (a list Home exists), "Lunch @ noon" (no tag; noon counts), "Book two weeks holiday", "Rent car for 3 days", "Stay about a week", "Delay launch by 2 weeks". "Gym every monday for 1h", "Gym every monday at 9am for 1h" and "Take pills every night at 9" repeat; "Trip monday for 2 weeks" is on Monday. And "Dentist on May 5" leaves "Dentist", not "Dentist on". Tests in Task 1.
2. **An old title never changes a task,** whatever is typed elsewhere in it, pasted over it, or undone with Ctrl+Z. Tests in Task 2.
3. **Highlights sit exactly on their words:** wrapped, scrolled, with an input method composing, at 1.5 times text. Test in Task 3.
4. **Enter never makes a list or tag, or picks between two of the same name, by accident.** Tests in Tasks 2 and 3.
5. **A title edit is all or nothing, and never lost silently:** refused parts, also when the dialog is closing; the tab closing right after typing; a task moved or trashed elsewhere meanwhile; and Undo. Tests in Task 4.
6. **Typing on a phone keyboard,** which composes ordinary English words: "tomorrow" is highlighted and `#Ho` opens the menu before the word ends, and ↑ right after typing reads all of it. Test in Task 3.

---

### Task 1: Reading a title, in the domain

**Files:** Create `packages/domain/src/title-details.ts`, `packages/domain/test/title-details.test.ts`; Modify `packages/domain/src/{typed-dates,settings,index}.ts`, `packages/domain/vitest.config.ts` (the New York project also runs the new test), their tests.

**Interfaces — produces:**

```ts
// title-details.ts
export type TitlePartKind = 'schedule' | 'deadline' | 'list' | 'tag';
export type TitleDate = Extract<ParsedDateInput, { kind: 'date' | 'recurrence' }>;
/** `start` and `end` are string indexes, as a text box's selection is. */
export type TitlePart = { start: number; end: number } & (
  | { kind: 'schedule'; date: TitleDate }
  | { kind: 'deadline'; value: string }
  | { kind: 'list' | 'tag'; name: { id: Id } | { create: string } }
);
/** Something with a title: a list the task may go to, or a tag. */
export interface Named { id: Id; title: string }
/** A name picked from the menu, at its place in the text ("#" included). */
export interface PickedName { start: number; end: number; kind: 'list' | 'tag'; name: { id: Id } | { create: string } }
export interface TitleContext {
  lists: readonly Named[];
  tags: readonly Named[];
  picked: readonly PickedName[];
  /** Whether the character at an index may count for a kind: false for old and dismissed text. */
  fresh: (kind: TitlePartKind, index: number) => boolean;
  /** Its `schedule` is the one "every week" takes its day and time from, as in the date field. */
  dates: DateInputContext;
  /** False where a repeat can't be set: a repeat phrase is then text, and none of its words is read as a one-off. */
  repeats: boolean;
}
/** A name typed in full that several lists or tags share: fresh, and not picked. Saving waits for a choice. */
export interface AmbiguousName { start: number; end: number; kind: 'list' | 'tag' }
/** The parts that count, in the order of the text; the shared names still to choose between; and the title without the parts. */
export function readTitle(text: string, ctx: TitleContext): { parts: TitlePart[]; ambiguous: AmbiguousName[]; title: string };
/** The "#…" or "@…" being typed at the caret, for the menu; null when there is none. */
export function nameAt(text: string, caret: number): { kind: 'list' | 'tag'; start: number; query: string } | null;

// settings.ts: Settings gains `recognizeInTitles: boolean`, default true, parsed as `keepCreateOpen`.
```

- **Order of the steps:** find the candidates; drop those without a character that is fresh for their kind; then of schedules, deadlines and lists take the last. So in "friday Meet tomorrow", where only "friday" is new, "friday" counts. Every tag left counts.
- **Order of the kinds:** picked names, `{…}`, `#` and `@`, "by" and "due", then dates; no overlaps. `{…}`, and "by" or "due" with a date or repeat, are never read as schedules, whether they count or not: with "by friday" dismissed in "Draft by monday, final by friday", "monday" isn't a schedule either.
- Names compare by `titleKey` and take the longest that fits. They end at a space or the text's end, or at punctuation followed by one of those. Two with that title: no part, but an entry in `ambiguous`.
- A symbol followed by a space is text.
- **"By" and "due":** an optional "by", "on" or "the" after them is skipped before the date, and leaves the title with it: "by the end of the month", "by the 5th of may", "by the weekend", "due by friday".
- **Dates:** runs of whole words, longest first, at most 12 words, trailing punctuation left out ("tomorrow." reads "tomorrow"). Runs that are a repeat are tried before one-offs, and a one-off right after "every" is text, so "Gym every monday for 1h" repeats. Skip runs whose first word can't start a date; "from", "for" and "about" can't.
- **A bare `d/d` fraction** doesn't count outside `{}`, "by" and "due".
- **A length alone** never counts, after "by" and "due" too ("Delay launch by 2 weeks" stays whole). It is its own test here, as `parseLength` knows no weeks and the duration field needs it as it is: an amount, then a unit from minutes to years. The amount is a number in digits or words, a, an, the, few, a few, several, half a, half an, couple of or a couple (of). "For", "about", "last", "past" or "next" before it changes nothing ("Rent car for 3 days", "Review the last 3 days"); "in", "from now", "later" or "ago" makes it a date.
- A run with both a deadline and a length ("by friday for 2h") is a deadline up to the length, which stays text.
- `typed-dates.ts`, so that titles and date fields agree: "last" or "past" with a weekday is the latest one before today, with an optional time, as `next` is handled; "on may 5" is accepted, as "on 5 may" is; a lone "a" or "p" after a number and a space ("2 a", "5 p") isn't a time; after "night" or "evening" a bare hour is in the evening in repeats too ("every night at 9" is 21:00), as it is in one-offs.
- **Spaces** are tidied only where a part was taken out: "Buy  milk" with nothing recognized keeps both.

- [ ] **Step 1: Failing unit tests:** every rule above and in the spec; Review Focus 1; "Read Tomorrow and Tomorrow" old, partly new and dismissed; "Send Monday report tomorrow"; "tomorrow by friday" sets both; "by every friday" and `{every monday}` stay text; an unclosed `{`; "#Home Garage" with and without that list; "#Home" twice named; tabs, emoji and combining characters before a part (indexes still right); "last monday" on a Monday, and "past monday"; every phrase that `typed-dates.test.ts` accepts also counts in a title, except lengths and fractions; `ambiguous` for two called "Home", and not once picked or dismissed; repeats off; "2 weeks", "a week", "the week", "a few days", "couple of days" and "the day" stay text while "in 2 weeks" and "2 weeks from now" count; the title when everything is a part is `''`; `nameAt` inside, before and after a name, and after a dismissed one; a 500-character title of ordinary words calls the date parser at most 200 times (all 1,374 runs took 54 to 68 ms here), and finishes in a loose 500 ms; the setting's default and parsing.
- [ ] **Step 2: Run them.** Expected: fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the domain tests (all three projects), typecheck and lint together. Expected: pass.
- [ ] **Step 5: Commit** — "Titles can be read for dates, deadlines, lists and tags".

### Task 2: The draft and the menu, in the client's logic

**Files:** Create `apps/client/src/forms/title-draft.ts`, `apps/client/src/forms/name-menu.ts`, `apps/client/src/display/title-parts.ts`, and their tests; Modify `en-US.json`, `i18n/keys.test.ts`.

**Interfaces — consumes:** Task 1. **Produces:**

```ts
// title-draft.ts: what the user has typed, and which characters may count. No Vue.
export class TitleDraft {
  text: string;
  /** `old`: text from before (an existing title, a converted subtask's), where nothing counts. */
  reset(text: string, old: boolean): void;
  /** The box's new text, its line breaks made spaces. What changed is found by comparing both; `caret` settles a repeated letter. Typed characters become fresh, deleting makes nothing fresh, and picked names a change touches are dropped. */
  type(text: string, caret: number | null): void;
  read(ctx: Omit<TitleContext, 'picked' | 'fresh'>): { parts: TitlePart[]; title: string };
  /** The part becomes text for every kind; for a date, deadline or list, so does all text for that kind, so no other takes its place. */
  dismiss(part: TitlePart): void;
  /** A chip picked this kind: the same, for whatever counts now. */
  overrule(kind: 'schedule' | 'deadline' | 'list'): void;
  /** Puts a name picked from the menu into the text; returns where the caret goes. */
  pick(at: { start: number; end: number; kind: 'list' | 'tag' }, name: { id: Id; title: string } | { create: string }): number;
  snapshot(): TitleDraftState; restore(state: TitleDraftState): void;
}
// name-menu.ts
export interface NameOption { id: Id; title: string; icon: string; color: string | undefined; owner: string | null }
export type NameRow = { kind: 'existing'; id: Id; title: string; icon: string; color: string | undefined; owner: string | null } | { kind: 'create'; title: string };
export function nameRows(options: readonly NameOption[], query: string): NameRow[];
/** The row chosen to start with, or null: none for a full unique name, for several with that name, or when only "create" is left. */
export function initialRow(rows: readonly NameRow[], query: string): number | null;
/** What Enter does: picks the row, adds the task (a full unique name, or only "create" left), or waits for a choice (several with that name). */
export function enterAction(rows: readonly NameRow[], query: string, row: number | null): 'pick' | 'submit' | 'wait';
/** Whether the menu shows: not once the caret is past a recognized name and no longer name matches, nor when a space was typed and no name matches. */
export function menuOpen(rows: readonly NameRow[], query: string): boolean;
export function moveRow(rows: readonly NameRow[], from: number | null, by: 1 | -1): number;
// title-parts.ts: the text cut into plain and highlighted runs, and each part's chip label and ✕ label
export function titleRuns(text: string, parts: readonly TitlePart[]): { text: string; part: TitlePart | null }[];
```

- [ ] **Step 1: Failing unit tests:** Review Focus 2 and 4; typing before, inside and after an old, dismissed or picked part; paste, cut, replacing everything, and going back to earlier text; "Raed" corrected to "Read"; adding "3pm" after an old "tomorrow"; dismissing a deadline doesn't make its date a schedule; overruling, then typing another date; own names before shared ones, matches at the start of a name first; an empty query lists all in the user's order; an invalid title offers no "create". "Fix #Home sink tomorrow" closes the menu after "#Home " unless a longer name matches; "#Home Ga" keeps it open when there is a "Home Garage"; a new name with a space in it can be made only from the pickers.
- [ ] **Step 2: Run them.** Expected: fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the client's unit tests, typecheck and lint together. Expected: pass.
- [ ] **Step 5: Commit** — "What a typed title means is kept as it's edited".

### Task 3: The box, and the create dialog

**Files:** Modify `packages/sync/src/replica.ts` and its test, `boot/back-button.ts`, `shell/back-button.ts` and its test; Create `components/TitleBox.vue`, `components/NameMenu.vue`, `composables/useTitleDetails.ts` (the reading context: lists, tags, clock, week start, setting), `apps/client/e2e/title-details.test.ts`; Modify `CreateTaskDialog.vue`, `forms/{create-task,tag-picker,date-picker}.ts` and tests, `settings/TasksSettings.vue`, `display/settings-display.ts`, `en-US.json`, `i18n/keys.test.ts`, `e2e/{create-task,natural-language-entry.acceptance,settings}.test.ts`, `scenario-scope.json`.

**The box:** a `q-input` over an `aria-hidden` copy of its text, in its default slot with `q-field__native` and the same `input-class`, that scrolls with it and takes its width from the textarea's `clientWidth`, so a scrollbar doesn't change the wrapping. Quasar grows the box with CSS where it can, so its height isn't in its style.

- **The box's own text is transparent only while there are parts,** and its value is the one the copy shows. Otherwise (nothing recognized, or Chinese, Japanese or Korean text being composed, which Quasar holds back) the box shows its own text and the copy hides.
- **Reading never waits for composition events:** it follows every `update:modelValue`. Saving reads the element's value at that moment.
- **A click dismisses a highlight** when its point is inside one of the highlight's `getClientRects()` and the selection is collapsed, so the blank space after a last word only places the caret.
- **It has two looks:** the create dialog's (filled, a placeholder) and task detail's (a label). It stays a textbox with the name it has now, which about 40 browser test lines use.

**The menu:** `NameMenu` is a listbox tied to the box (`aria-controls`, `aria-activedescendant`), so focus stays in the box.

- **Escape** closes only the menu. It must stop the `keydown`: Quasar notes Escape there and acts on `keyup`.
- **Android's Back** closes the menu first: it is a layer in `boot/back-button.ts` and `shell/back-button.ts`, which know only Quasar's own dialogs, menus and tooltips.
- **Several with the name typed:** Enter, Add and ↑ keep or reopen the menu and add nothing, until one is picked or the menu is closed, which leaves the text in the title.

**Saving:** `CreateEntry` validates the title without the parts and keeps the text as typed for a failure, with the draft's snapshot. `CreateTarget` gains `newList?: string`: `createTask` makes that list in the same action, giving `createList` an ID so that the list, task, tags and link all start before the first `await`. Values read from the title go over those picked by chip, through `pickCreate`, so a typed repeat and its first occurrence are handled as from the picker; tags are added to the chosen ones. Repeats aren't read where the picker doesn't offer them (`repeatable`), and stay text. A typed date without a length keeps a length picked before, as the date field does. The date picker opens on the value showing, typed or picked. Duplicates are looked up by the title without the parts.

- [ ] **Step 1: Failing unit tests** for `createTask` with a new list (one Undo takes back both; refused, neither stays), a failed add restoring text and dismissals, and typed values over picked ones, and back.
- [ ] **Step 2: Failing acceptance tests:** "Parse a new task's title", "Recurrence in a new task's title", "New list needs confirmation", "Dismiss a recognized part", "The last date in a title counts", "The longest matching name is used", "Lists with the same title are picked from the menu", "Deadline in the title", "Deadline in words", "Lengths and fractions stay in the title", "Picking a date after typing one", "Typing a date after picking one", "Recognition turned off".
- [ ] **Step 3: Failing browser tests** in `title-details.test.ts`, desktop and phone: Review Focus 3, comparing each highlight's place with the box's own words, also with a visible scrollbar (`ignoreDefaultArgs: ['--hide-scrollbars']`); Review Focus 6, with composition driven through the browser's input events; clicks on the first and last letter of "sat", and on the blank space after it; Ctrl+Z after typing and after picking from the menu; the menu by keyboard and by touch, and Enter as the design says; Escape closes the menu, then the dialog; a new tag and list with one Undo; a chip's ✕ by keyboard, with focus going somewhere sensible; "tomorrow" alone says a title is required; rapid entry clears everything; 320 px with 1.5 times text scrolls nothing sideways; contrast in both themes.
- [ ] **Step 4: Implement.**
- [ ] **Step 5: Run** unit tests, typecheck and lint together, then `title-details`, `create-task`, `link-tasks`, `subtasks`, `tag-picker`, `date-picker`, `settings` and their acceptance files. Expected: pass.
- [ ] **Step 6: Commit** — "Dates, lists and tags can be typed in a new task's title".

### Task 4: Editing a title in task detail

**Files:** Create `forms/title-save.ts` and its test; Modify `forms/title-edit.ts` and its test, `TitleField.vue`, `TaskDetailDialog.vue`, `shell/notices.ts` and its test, `en-US.json`, `i18n/keys.test.ts`, `e2e/{title-details,natural-language-entry.acceptance,edit-base}.test.ts`, `scenario-scope.json`. `SubtaskRow.vue` and `EntryRenameInput.vue` use `TitleEdit` too, and must not change in what they do.

**Interfaces — produces:**

```ts
// title-save.ts
/** Saves a title and what was typed in it as one held edit: all or nothing, with one Undo. Returns the title as stored. */
export function saveTitle(undo: UndoController, replica: Replica, task: { id: Id; title: string }, change: TitleChange, ctx: OccurrenceContext, basedOn: PickerBasis & { title: Id | null }): Promise<Validated<string>>;
export interface TitleChange { title: string; listId?: Id; newList?: string; tags?: TagChanges; schedule?: TitleDate; deadline?: string }
```

- **Every write starts before the first `await`,** so a page that is going stores all or nothing; the results are checked after, and one refusal takes back the rest. `setDateFields` awaits field by field, so its order is the model but not its waiting.
- **The task is read from the replica by its ID,** not from the dialog's view, which may show the next task by then.
- **`TitleEdit`** takes the stored title from the save and shows it, as typing only details leaves the stored title unchanged and nothing else would clear the box.
- **Leaving:** it saves when focus leaves the box, its menu and the "On saving" line together (`focusout`), not the box alone, so the ✕ can be reached with Tab.
- **Enter** saves from the box's own `keydown`, as a textarea doesn't submit its form.
- **Escape** closes the menu if it's open, else drops unsaved typing, else closes the dialog. Today it closes the dialog and saves what was typed.
- **Refused while closing:** an error notice says the title wasn't saved, as for tags.
- **Lists** given to `readTitle` are those the task can move to and its own, so that two called "Home" are never guessed between. A new list is offered only to the task's owner, as only they can move it to one of their own.
- **A length** the schedule has stays when the typed date has none.

It clears a repeat before a one-off date, as `setDateFields` does. A list the task is in already, or a tag it has, is no change, but its text still leaves the title. The notice is "renamed" when only the title changed, else a new one saying the task was changed. `basedOn` for each field is taken when typing starts, as `TitleEdit` does for the title.

- [ ] **Step 1: Failing unit tests:** each part alone and all together, one Undo restoring everything; Review Focus 5, with a repeat on a linked task refused and its reason shown; only details typed, so the title itself stays the same; an edit saved on Enter, then on leaving the field, saves once; Escape and following a change from elsewhere forget the draft; all writes have started when `saveTitle` first waits.
- [ ] **Step 2: Failing acceptance tests:** "Type a date while editing a title", "Words already in a title are left alone", "Move a task by editing its title".
- [ ] **Step 3: Failing browser tests,** desktop and phone: the line under the title and its ✕ (neither pressing it nor reaching it with Tab saves first); picking from the menu doesn't either; hiding the tab saves title and details; Escape in its three steps; a refused repeat as the dialog closes shows a notice; a second device changing the date meanwhile flags it in the history as a date edit does; read-only tasks recognize nothing.
- [ ] **Step 4: Implement.**
- [ ] **Step 5: Run** unit tests, typecheck and lint together, then `title-details`, `edit-base`, `lists`, `subtasks`, `task-history`, `undo` and the acceptance files. Expected: pass.
- [ ] **Step 6: Commit** — "A title edit can set dates, tags and the list too".

### Task 5: Docs, screens and full suites

- [ ] **Step 1: Docs:** Natural-language entry stays Specified, as reminders (plan 15) are left; Edit a task and Create a task say what a title takes, and Edit a task what Escape does; Schedule and Recurring tasks no longer say titles come later or only for new tasks; Typed dates gains "last monday" and titles; plan 11 done in the build order; Open items: next steps and "Follow-ups from plan 11", with the design's builder's calls.
- [ ] **Step 2: Screens:** screenshots of the wireframe's three states, desktop and phone, dark and light, compared with it; fix differences, and show the author.
- [ ] **Step 3: Full suites:** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm check:audit` and `pnpm check:licences` together; then `pnpm test:e2e`; then `pnpm test:electron`; then `pnpm check:scenarios`. Expected: all pass.
- [ ] **Step 4: Commit** — "Plan 11: docs", then the final review of the branch on Opus.
