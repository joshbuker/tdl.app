# Plan 11: Natural-language entry in titles — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dates, repeats, deadlines, prioritize dates, lists and tags typed in a title are highlighted, shown as chips, and saved as the task's details, for new tasks and title edits.

**Architecture:** One pure function in `packages/domain` finds the parts of a title, using the date fields' own parser. A client class (`TitleDraft`) keeps the text, which of its characters are new, and its own undo list, across every change to the box; dismissing and picking by chip only mark characters as no longer new. The box is our own: an editable element holding plain text, in which the recognized parts are `<mark>`s with real padding (the author's choice, in place of a text box with a copy behind it, or a library). One component draws it and the menu, for the create dialog and task detail. Saving reuses `createTask`, and one new function for title edits. The server only gains the new setting's validation, which it shares; in sync, `Replica.createList` accepts an ID, as `createTask` and `createTag` do. Nothing changes in the protocol.

**Tech Stack:** TypeScript, Vue 3 + Quasar 2, Temporal, chrono-node, Vitest, Playwright, pnpm. No new dependencies.

**Spec:** [Plan 11 design](../specs/2026-12-30-plan-11-natural-language-entry-design.md); behaviour from [Natural-language entry](../../features/tasks/natural-language-entry.md); layout from the [wireframe](../specs/wireframes/2026-12-30-natural-language-entry.html), binding, except that recognized words look and behave as in [the cells wireframe](../specs/wireframes/2026-12-30-recognized-words-cells.html), 1, which the author approved on desktop and in the Android emulator. Its script is a working prototype to take the behaviour from, not code to copy: it knows a few words only, and highlights every date rather than the last. Where they differ, the feature spec wins, then the design.

## Global Constraints

- **Branch:** `plan-11-natural-language-entry`. Never push. Merging follows `CLAUDE.md`, "Merging a finished plan".
- **Commands:** when `IN_NIX_SHELL` is set, run `pnpm …` directly, otherwise `nix-shell --run '<command>'`. Install nothing.
- **Tests per task:** the test files for what the task touched, plus `pnpm typecheck` and `pnpm lint`, all at the same time. Browser tests run on their own, after `node apps/client/tools/build-if-changed.ts`. Each test signs up its own username. Full suites run in Task 5.
- No `PROTOCOL_VERSION` bump, no migration, no new dependencies.
- Domain code returns codes, IDs and values, never English. Every visible string is a key in `apps/client/src/i18n/en-US.json`, and `keys.test.ts` keeps passing.
- Logic goes in `packages/*` or `apps/client/src/{display,forms,shell}/*.ts` with unit tests, never in `.vue` files.
- WCAG 2.2 AA: targets at least 24 px, 4.5:1 text contrast in both themes, nothing told by colour alone (a cell has a shape, and each part a chip that names it), everything reachable by keyboard.
- Acceptance tests: `describe` is the spec's title, the test name is the scenario's title, only scenarios go in `*.acceptance.test.ts`. A task adds its scenarios to `scenario-scope.json`.
- Commits name their files, never `git add -A`, and end with the attribution lines the session gives.
- Agents run on a named model, never Fable; the final review on Opus.

## Review Focus

1. **Ordinary titles stay whole:** "Book 2 weeks holiday", "Vitamins twice a day", "Add 1/2 cup", "march on", "C# notes", "mail a@b.com", "Take 2 a day", "Buy 5 p stamps", "Plan the day", "Fix #Home's roof" (a list Home exists), "Lunch @ noon" (no tag; noon counts), "Book two weeks holiday", "Rent car for 3 days", "Stay about a week", "Delay launch by 2 weeks". "Gym every monday for 1h", "Gym every monday at 9am for 1h" and "Take pills every night at 9" repeat; "Trip monday for 2 weeks" is on Monday. And "Dentist on May 5" leaves "Dentist", not "Dentist on". Tests in Task 1.
2. **An old title never changes a task,** whatever is typed elsewhere in it, pasted over it, or undone with Ctrl+Z. Tests in Task 2.
3. **The box is still plain text:** Ctrl+A then Ctrl+C gives the title as typed, nothing pasted brings formatting or line breaks, the caret never jumps, and no letter is lost or doubled when cells appear, go or wrap. Tests in Task 3.
4. **Enter never makes a list or tag, or picks between two of the same name, by accident.** Tests in Tasks 2 and 3.
5. **A title edit is all or nothing, and never lost silently:** refused parts, also when the dialog is closing; the tab closing right after typing; a task moved or trashed elsewhere meanwhile; and Undo. Tests in Task 4.
6. **Typing on a phone keyboard:** autocorrect and suggestions replace a word that is a cell without dismissing or doubling it; the first Backspace on a cell takes no letter; ↑ right after typing reads all of it, also while a word is being composed. Tests in Task 3, and the emulator in Task 5.
7. **One date at a time:** in "Call doctor about Tuesday appointment tomorrow", "Tuesday" stops being a cell once "tomorrow" is typed, comes back when "tomorrow" is dismissed or deleted, and can then be dismissed too. Tests in Tasks 1 to 3.

---

### Task 1: Reading a title, in the domain

**Files:** Create `packages/domain/src/title-details.ts`, `packages/domain/test/title-details.test.ts`; Modify `packages/domain/src/{typed-dates,settings,index}.ts`, `packages/domain/vitest.config.ts` (the New York project also runs the new test), their tests.

**Interfaces — produces:**

```ts
// title-details.ts
export type TitlePartKind = 'schedule' | 'deadline' | 'prioritize' | 'list' | 'tag';
export type TitleDate = Extract<ParsedDateInput, { kind: 'date' | 'recurrence' }>;
/** `start` and `end` are string indexes, as a text box's selection is. */
export type TitlePart = { start: number; end: number } & (
  | { kind: 'schedule'; date: TitleDate }
  | { kind: 'deadline' | 'prioritize'; value: string }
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

- **Order of the steps:** find the candidates; drop those without a character that is fresh for their kind; then of schedules, deadlines, prioritize dates and lists take the last. So in "friday Meet tomorrow", where only "friday" is new, "friday" counts; and once the last date is dismissed, the one before it counts again. Every tag left counts.
- **Order of the kinds:** picked names, `{…}`, `#` and `@`, the deadline and prioritize words, then dates; no overlaps. Below, "by" and "due" stand for all of those words: "by", "due" and "deadline" give a deadline, "prioritize" and "prioritise" a prioritize date. `{…}`, and one of those words with a date or repeat, are never read as schedules, whether they count or not: with "by friday" dismissed in "Draft by monday, final by friday", "monday" isn't a schedule either.
- Names compare by `titleKey` and take the longest that fits. They end at a space or the text's end, or at punctuation followed by one of those. Two with that title: no part, but an entry in `ambiguous`.
- A symbol followed by a space is text.
- **"By" and "due":** an optional "by", "on" or "the" after them is skipped before the date, and leaves the title with it: "by the end of the month", "by the 5th of may", "by the weekend", "due by friday".
- **"Start" and "starting"** right before a one-off schedule date, with an optional "on", are part of it. Repeats are found first, so "every week starting jan 11" stays one phrase; before anything else ("start every monday") they are text.
- **As the title's first word,** "start", "starting" and "prioritize" need the "on"; without it the word is text, and the date after it is read as if it weren't there: "Start Monday report" is "Start report" on Monday, and "Prioritize friday tasks" is "Prioritize tasks" on Friday.
- **Dates:** runs of whole words, longest first, at most 12 words, trailing punctuation left out ("tomorrow." reads "tomorrow"). Runs that are a repeat are tried before one-offs, and a one-off right after "every" is text, so "Gym every monday for 1h" repeats. Skip runs whose first word can't start a date; "from", "for" and "about" can't.
- **A bare `d/d` fraction** doesn't count outside `{}`, "by" and "due".
- **A length alone** never counts, after "by" and "due" too ("Delay launch by 2 weeks" stays whole). It is its own test here, as `parseLength` knows no weeks and the duration field needs it as it is: an amount, then a unit from minutes to years. The amount is a number in digits or words, a, an, the, few, a few, several, half a, half an, couple of or a couple (of). "For", "about", "last", "past" or "next" before it changes nothing ("Rent car for 3 days", "Review the last 3 days"); "in", "from now", "later" or "ago" makes it a date.
- A run with both a deadline and a length ("by friday for 2h") is a deadline up to the length, which stays text.
- `typed-dates.ts`, so that titles and date fields agree: "last" or "past" with a weekday is the latest one before today, with an optional time, as `next` is handled; "on may 5" is accepted, as "on 5 may" is; a lone "a" or "p" after a number and a space ("2 a", "5 p") isn't a time; after "night" or "evening" a bare hour is in the evening in repeats too ("every night at 9" is 21:00), as it is in one-offs.
- **"Next week" depends on the field,** so `parseDateInput` passes it to the one-off parser: for a deadline it's the Friday of the week it gives for the others, for every week start, with or without a time, and the same day as the picker's `endOfNextWeek`. "Next friday", "in 1 week" and "next month" don't change.
- **Spaces** are tidied only where a part was taken out: "Buy  milk" with nothing recognized keeps both.

- [ ] **Step 1: Failing unit tests:** every rule above and in the spec; Review Focus 1; each deadline, prioritize and start word with and without "on", with a time, as the first word, dismissed, and with no date after it ("Start the car", "Deadline list", "Kids start school monday"); all three dates in one title; "next week" for each field, as a deadline by every deadline word and in `{}`, with weeks starting on Monday, Sunday and Saturday, from each day of the week, and with a time; "Read Tomorrow and Tomorrow" old, partly new and dismissed; "Send Monday report tomorrow"; Review Focus 7, also with two deadlines and two lists; "tomorrow by friday" sets both; "by every friday" and `{every monday}` stay text; an unclosed `{`; "#Home Garage" with and without that list; "#Home" twice named; tabs, emoji and combining characters before a part (indexes still right); "last monday" on a Monday, and "past monday"; every phrase that `typed-dates.test.ts` accepts also counts in a title, except lengths and fractions; `ambiguous` for two called "Home", and not once picked or dismissed; repeats off; "2 weeks", "a week", "the week", "a few days", "couple of days" and "the day" stay text while "in 2 weeks" and "2 weeks from now" count; the title when everything is a part is `''`; `nameAt` inside, before and after a name, and after a dismissed one; a 500-character title of ordinary words calls the date parser at most 200 times (all 1,374 runs took 54 to 68 ms here), and finishes in a loose 500 ms; the setting's default and parsing.
- [ ] **Step 2: Run them.** Expected: fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the domain tests (all three projects), typecheck and lint together. Expected: pass.
- [ ] **Step 5: Commit** — "Titles can be read for dates, deadlines, lists and tags".

### Task 2: The draft and the menu, in the client's logic

**Files:** Create `apps/client/src/forms/title-draft.ts`, `apps/client/src/forms/name-menu.ts`, `apps/client/src/display/title-parts.ts`, and their tests; Modify `en-US.json`, `i18n/keys.test.ts`.

**Interfaces — consumes:** Task 1. **Produces:**

```ts
// title-draft.ts: what the user has typed, which characters may count, and what undo goes back to. No Vue, no DOM.
/** How the text changed: letters typed one after another, or deleted one after another, undo together. */
export type TypingKind = 'insert' | 'delete' | 'other';
export type TitleReadContext = Omit<TitleContext, 'picked' | 'fresh'>;
export class TitleDraft {
  readonly text: string;
  /** Where the caret goes after `undo`, `redo`, `pick` and `dismiss`. */
  readonly caret: number;
  /** `now` (milliseconds) is for tests. */
  constructor(now?: () => number);
  /** `old`: text from before (an existing title, a converted subtask's), where nothing counts. Empties the undo list. */
  reset(text: string, old: boolean): void;
  /** The box's new text, its line breaks made spaces. What changed is found by comparing both; `caret` settles a repeated letter. Typed characters become fresh, deleting makes nothing fresh, and picked names a change touches are dropped. */
  type(text: string, caret: number | null, kind: TypingKind): void;
  read(ctx: TitleReadContext): { parts: TitlePart[]; ambiguous: AmbiguousName[]; title: string };
  /** The part, or the shared name, becomes text for every kind. */
  dismiss(part: { start: number; end: number }, caret: number | null): void;
  /** A chip picked this kind: all text so far becomes text for it, in the undo list too, so undoing never brings back a value the chip replaced. */
  overrule(kind: 'schedule' | 'deadline' | 'prioritize' | 'list'): void;
  /** Puts a name picked from the menu into the text, with a space after it unless one follows. */
  pick(at: { start: number; end: number; kind: 'list' | 'tag' }, name: { id: Id; title: string } | { create: string }): void;
  /** One step back or forward: text, caret, marks and picked names. False when there is none. */
  undo(): boolean;
  redo(): boolean;
  /** Text, marks and picked names, without the undo list. */
  snapshot(): TitleDraftState; restore(state: TitleDraftState): void;
}
/** The part one press of Backspace (`back`) or Delete would take a letter from, which is dismissed instead; null when the letter just goes. */
export function partToDismiss(parts: readonly TitlePart[], caret: number, back: boolean): TitlePart | null;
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

- **Undo steps:** letters of one kind typed within a second of each other are one step, and a new word starts a new one; a paste, a dismissal and a pick are each their own. Typing after an undo empties the redo list.
- **After undoing a pick** the text is "#Ho" again, with the caret after it, so the menu opens again.
- **The menu stays closed** for a name that was picked or dismissed, until it's typed in again.
- **Tab** picks the chosen row. With none chosen it does what Tab always does: focus moves on.

- [ ] **Step 1: Failing unit tests:** Review Focus 2, 4 and 7; typing before, inside and after an old, dismissed or picked part; paste, cut, replacing everything, and going back to earlier text; "Raed" corrected to "Read"; adding "3pm" after an old "tomorrow"; "tomorrow" dismissed, its "w" deleted and typed back; a letter typed or deleted among the same letters ("aaa"), with the caret at each place; undo and redo over typing, a dismissal, a retyped word, a pick, a paste and an overrule, and over an old title; dismissing a deadline doesn't make its date a schedule; overruling, then typing another date; `partToDismiss` before, at both ends of, inside and after a part, and between two that touch; own names before shared ones, matches at the start of a name first; an empty query lists all in the user's order; an invalid title offers no "create". "Fix #Home sink tomorrow" closes the menu after "#Home " unless a longer name matches; "#Home Ga" keeps it open when there is a "Home Garage"; a new name with a space in it can be made only from the pickers.
- [ ] **Step 2: Run them.** Expected: fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the client's unit tests, typecheck and lint together. Expected: pass.
- [ ] **Step 5: Commit** — "What a typed title means is kept as it's edited".

### Task 3: The box, and the create dialog

**Files:** Modify `packages/sync/src/replica.ts` and its test, `boot/back-button.ts`, `shell/back-button.ts` and its test; Create `components/TitleBox.vue`, `components/NameMenu.vue`, `shell/editable-text.ts` (reading and drawing the element: its text, the caret as an index, the runs), `composables/useTitleDetails.ts` (the reading context), `apps/client/e2e/title-details.test.ts`; Modify `CreateTaskDialog.vue`, `forms/{create-task,tag-picker,date-picker}.ts` and tests, `components/settings/TasksSettings.vue`, `display/settings-display.ts`, `en-US.json`, `i18n/keys.test.ts`, `e2e/{fixtures,create-task,natural-language-entry.acceptance,lists.acceptance,settings}.test.ts` and the other browser tests that read "Task name" with `toHaveValue`, `scenario-scope.json`.

**The box:** `TitleBox` is a `q-field` whose `control` slot holds one element with `contenteditable="plaintext-only"`, `role="textbox"` and `tabindex="0"`, which Quasar hands focus to. It has the name, error (`aria-invalid`, `aria-describedby`), `spellcheck`, `autocapitalize="sentences"` and `enterkeyhint` a text box would have; its placeholder is drawn with CSS while empty, with `aria-placeholder`.

- **Look:** as the cells wireframe says: padding 4 px 7 px, margin 0 1 px, radius 5 px, `box-decoration-break: clone`, line height 1.95, fill `#3b4d7c` on dark and `#a6c0ff` on light, ordinary text colour. It has two looks around that: the create dialog's (filled, a placeholder, at most 6 rem high, then it scrolls) and task detail's (a label). A box nothing can be recognized in (the setting off, read-only) keeps the line height, so nothing moves.
- **Drawing:** Vue renders the empty element once and never its contents; `editable-text.ts` draws the runs with `textContent`, never HTML. It draws again only when the runs differ from those there, and not while `isComposing`, then puts the caret back.
- **Reading:** every `input` goes to `TitleDraft.type`, and `compositionend` too. While a word is composed the draft isn't told, but saving reads the element's text at that moment and tells it first.
- **Changing it by keyboard:** in `beforeinput`, `historyUndo` and `historyRedo` go to the draft, and line breaks do nothing. `deleteContentBackward` and `deleteContentForward` dismiss the part `partToDismiss` names, only with nothing selected and when the event can be cancelled: Android's keyboard selects a word before it replaces it, which must stay an ordinary edit. Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y (Cmd on Apple's) are handled in `keydown`, as the browser sends no `historyUndo` once its own list is empty.
- **Paste and drop** are put in by the box as plain text, line breaks made spaces, as one undo step.
- **A click dismisses** the cell it's in, with nothing selected; the blank space after a last word only places the caret.
- **Read-only** (task detail) isn't editable, has `aria-readonly`, and its text can still be selected and copied.
- **Tests that read a title** with `toHaveValue`, or its `readonly` attribute, can't: an editable element has neither. `fixtures.ts` gains `expectTitle(box, text)`, which compares the element's exact text. `fill`, `press` and `getByRole('textbox', …)` work as before.

**The reading context** (`useTitleDetails`): lists, tags, clock, week start, the setting, whether repeats can be set, and `schedule`: the date picked by chip, or in task detail the task's stored one, which "every week" takes its day and time from.

**The menu:** `NameMenu` is a listbox tied to the box (`aria-controls`, `aria-activedescendant`), so focus stays in the box; pressing a row doesn't take it either.

- **Escape** closes only the menu. It must stop the `keydown`: Quasar notes Escape there and acts on `keyup`.
- **Android's Back** closes the menu first: `shell/back-button.ts` gains the layer `'name-menu'` and the action `'close-name-menu'`, which calls the menu's own close. It isn't sent as Escape, which `boot/back-button.ts` dispatches on `window`, where the box wouldn't see it.
- **Several with the name typed:** while `read` returns `ambiguous`, Enter, Add and ↑ open the menu at that name and add nothing, until one is picked, or Escape or Back dismisses the name, which leaves it in the title.

**Saving:** `CreateEntry` validates the title without the parts and keeps the text as typed for a failure, with the draft's snapshot. `CreateTarget` gains `newList?: string`: `createTask` makes that list in the same action, giving `createList` an ID so that the list, task, tags and link all start before the first `await`. Values read from the title go over those picked by chip, through `pickCreate`, so a typed repeat and its first occurrence are handled as from the picker; tags are added to the chosen ones. The picked values are kept as picked, and what shows is worked out from both, so dismissing gives a chip back. A chip picked changes the values showing, not only those picked before. Repeats aren't read where the picker doesn't offer them (`repeatable`), and stay text. A typed date without a length keeps a length picked before, as the date field does. The date picker opens on the value showing, typed or picked. For the prioritize date, `quickChoices` gives today, tomorrow, `nextWeek` and none, so that its button means what typing "next week" does; only the deadline keeps `endOfNextWeek`. Duplicates are looked up by the title without the parts.

- [ ] **Step 1: Docs first:** [Create a task](../../features/tasks/create-task.md) says what a title takes, and what the chips' ✕ does; [Dialogs in the address](../../design-decisions/dialogs-in-the-address.md) says that Android's Back closes the menu of names first.
- [ ] **Step 2: Failing unit tests** for `createTask` with a new list (one Undo takes back both; refused, neither stays), a failed add restoring text and dismissals, typed values over picked ones, and back, a chip picked while a typed date shows, "every week" with a date picked, the prioritize picker's quick choices (the two tests in `date-picker.test.ts` that expect `endOfNextWeek` for it change), and the Back layer.
- [ ] **Step 3: Failing acceptance tests:** "Parse a new task's title", "Recurrence in a new task's title", "New list needs confirmation", "Dismiss a recognized part", "The last date in a title counts", "Dismissing the last date brings back the earlier one", "The longest matching name is used", "Lists with the same title are picked from the menu", "Deadline in the title", "Deadline in words", "Deadline with a time", "Start date in words", "Prioritize date in words", "Three dates in one title", "Next week starts on its first day, and is due on its Friday" (in task detail's date fields), "A task that begins with "Start"", "Lengths and fractions stay in the title", "Picking a date after typing one", "Typing a date after picking one", "Recognition turned off"; and in `lists.acceptance.test.ts`, "Pick between lists with the same title".
- [ ] **Step 4: Failing browser tests** in `title-details.test.ts`, desktop and phone: Review Focus 3 and 7; the cells wireframe's 27 checks, which are in `.superpowers/sdd/2026-12-30-plan-11-natural-language-entry/wireframe-checks.mjs`; Review Focus 6, with composition driven through the browser's input events, and a word selected, deleted and typed anew as Android's keyboard does; ↑ pressed while composing; clicks on the first and last letter of "sat", and on the blank space after it; cells wrapped over three lines and scrolled; pasting text with formatting and line breaks; Ctrl+Z after typing, dismissing and picking from the menu, which never undoes a held change of the app; the menu by keyboard and by touch, and Enter and Tab as the design says; Escape closes the menu, then the dialog; a new tag and list with one Undo; a chip's ✕ by keyboard, with focus going to the box; "tomorrow" alone says a title is required; rapid entry clears everything, the undo list too; 320 px with 1.5 times text scrolls nothing sideways; contrast in both themes.
- [ ] **Step 5: Implement.**
- [ ] **Step 6: Run** unit tests, typecheck and lint together, then `title-details`, `create-task`, `link-tasks`, `lists`, `subtasks`, `tag-picker`, `date-picker`, `settings`, `reload`, `login-pages` and their acceptance files. Expected: pass.
- [ ] **Step 7: Commit** — "Dates, lists and tags can be typed in a new task's title".

### Task 4: Editing a title in task detail

**Files:** Create `forms/title-save.ts` and its test; Modify `forms/title-edit.ts` and its test, `TitleField.vue`, `TaskDetailDialog.vue`, `shell/notices.ts` and its test, `en-US.json`, `i18n/keys.test.ts`, `e2e/{title-details,natural-language-entry.acceptance,edit-base}.test.ts`, every browser test that reads the "Title" box with `toHaveValue` or its `readonly` attribute (about 25 lines in 15 files), `scenario-scope.json`. `SubtaskRow.vue` and `EntryRenameInput.vue` use `TitleEdit` too, keep their ordinary text boxes, and must not change in what they do.

**Interfaces — produces:**

```ts
// title-save.ts
/** Saves a title and what was typed in it as one held edit: all or nothing, with one Undo. Returns the title as stored. */
export function saveTitle(undo: UndoController, replica: Replica, task: { id: Id; title: string }, change: TitleChange, ctx: OccurrenceContext, basedOn: PickerBasis & { title: Id | null }): Promise<Validated<string>>;
export interface TitleChange { title: string; listId?: Id; newList?: string; tags?: TagChanges; schedule?: TitleDate; deadline?: string; prioritize?: string }
```

- **What can be refused is checked first,** from `replica.state()`: the title's length, a repeat on a linked task, a list the task can't move to, a task gone or read-only. Nothing is written then.
- **Every write starts before the first `await`,** so a page that is going stores all or nothing; the results are checked after, and one refusal takes back the rest. `setDateFields` awaits field by field, so its order is the model but not its waiting.
- **The task typed in** is fixed when typing starts: its lists, tags and stored schedule are read from the replica by its ID, not from the dialog's view, which may show the next task by then.
- **`TitleEdit`** takes the stored title from the save and shows it, as typing only details leaves the stored title unchanged and nothing else would clear the box.
- **Following a change from elsewhere** (`follow`) resets the draft to the new title as old text, with an empty undo list.
- **Leaving:** it saves when focus leaves the box, its menu and the "On saving" line together (`focusout`), not the box alone, so the ✕ can be reached with Tab.
- **Enter** saves from the box's own `keydown`, as an editable element doesn't submit its form.
- **Escape** closes the menu if it's open, else drops unsaved typing, else closes the dialog. Today it closes the dialog and saves what was typed.
- **Refused while closing:** an error notice says the title wasn't saved, as for tags. So does one with a shared name still to choose; the page being hidden or closed keeps that name as text and saves the rest.
- **Lists** given to `readTitle` are those the task can move to and its own, so that two called "Home" are never guessed between. A new list is offered only to the task's owner, as only they can move it to one of their own.
- **A length** the schedule has stays when the typed date has none.

It clears a repeat before a one-off date, as `setDateFields` does. A date already set, a list the task is in already, or a tag it has, is no change, but its text still leaves the title. The notice is "renamed" when only the title changed, else a new one saying the task was changed. `basedOn` for each field is taken when typing starts, as `TitleEdit` does for the title.

- [ ] **Step 1: Docs first:** [Edit a task](../../features/tasks/edit-task.md) says what a title takes, and what Escape does.
- [ ] **Step 2: Failing unit tests:** each part alone and all together, one Undo restoring everything; Review Focus 5, with a repeat on a linked task refused, its reason shown and nothing written; only details typed, so the title itself stays the same; a date, list and tag it already has; an edit saved on Enter, then on leaving the field, saves once; Escape and following a change from elsewhere forget the draft; the dialog moving to a linked task saves to the one typed in; all writes have started when `saveTitle` first waits.
- [ ] **Step 3: Failing acceptance tests:** "Type a date while editing a title", "Words already in a title are left alone", "Move a task by editing its title".
- [ ] **Step 4: Failing browser tests,** desktop and phone: the line under the title and its ✕ (neither pressing it nor reaching it with Tab saves first); picking from the menu doesn't either; hiding the tab saves title and details; Escape in its three steps; a refused repeat as the dialog closes shows a notice; a second device changing the date meanwhile flags it in the history as a date edit does; read-only tasks recognize nothing, and their title can be copied; Ctrl+Z in the box never brings back a cell for old words.
- [ ] **Step 5: Implement.**
- [ ] **Step 6: Run** unit tests, typecheck and lint together, then `title-details`, `edit-base`, `edit-task`, `lists`, `subtasks`, `task-history`, `task-pages`, `undo`, `reload`, `login-pages`, `delete-task`, `sharing-pages`, `sharing`, `offline`, `search`, `tag-picker`, `tags` and the acceptance files. Expected: pass.
- [ ] **Step 7: Commit** — "A title edit can set dates, tags and the list too".

### Task 5: Docs, screens and full suites

- [ ] **Step 1: Docs:** Natural-language entry stays Specified, as reminders (plan 15) are left; Schedule and Recurring tasks no longer say titles come later or only for new tasks; Typed dates gains "last monday" and titles; plan 11 done in the build order; a new decision record for the title box (our own editable element, with the editor libraries compared on 2026-12-30, from the ledger); Open items: next steps, "Follow-ups from plan 11" with the design's builder's calls, and under "To check on a phone": swipe typing, voice typing, and a keyboard other than Google's in a title.
- [ ] **Step 2: Screens:** screenshots of the wireframe's three states, desktop and phone, dark and light, compared with it; fix differences, and show the author.
- [ ] **Step 3: The Android app in the emulator,** headless and on the graphics card (`docs/building-the-apps.md`), driven by tapping the on-screen keyboard's keys, as `adb shell input text` skips the keyboard: type, autocorrect ("tomorow", "friday"), pick a suggestion, Backspace on a cell and held down, tap a cell, the keyboard's ✓ adding the task, Back closing the menu first, and the same in task detail.
- [ ] **Step 4: Full suites:** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm check:audit` and `pnpm check:licences` together; then `pnpm test:e2e`; then `pnpm test:electron`; then `pnpm check:scenarios`. Expected: all pass.
- [ ] **Step 5: Commit** — "Plan 11: docs", then the final review of the branch on Opus.
