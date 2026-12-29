# Plan 10: Advanced filter and saved presets — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Any preset can be narrowed by nested conditions on every field, and any filters and sorts can be saved as a preset of the user's own.

**Architecture:** The advanced filter is one more property of a preset's view (`preset.<PresetId>.filterAdvanced`), a tree read by one function in `packages/domain`. A saved preset is a few account settings (`saved.<id>.*`): the preset it was made from and a view that is its default, so chips, sorts, Reset and "Changed" work on it as on any preset. The server and sync need only the shared validation. The client adds one builder component, used by a popover, a phone sheet and the New filter dialog.

**Tech Stack:** TypeScript, Vue 3 + Quasar 2, Temporal, Vitest, Playwright, pnpm. No new dependencies.

**Spec:** [Plan 10 design](../specs/2026-12-29-plan-10-advanced-filter-design.md); behaviour from [Filtering and sorting](../../features/views/filtering-and-sorting.md); [wireframe](../specs/wireframes/2026-12-29-advanced-filter.html). Where the wireframe and the design differ, the design wins.

## Global Constraints

- **Branch:** `plan-10-advanced-filter`. Never push, never merge into `main`: the author decided both.
- **Commands:** when `IN_NIX_SHELL` is set, run `pnpm …` directly, otherwise `nix-shell --run '<command>'`. Install nothing.
- **Tests per task:** the test files for what the task touched, plus `pnpm typecheck` and `pnpm lint`, all at the same time. Browser tests run on their own, after `node apps/client/tools/build-if-changed.ts`. Each test signs up its own username, so `--repeat-each` fails by design. Full suites run in Task 6.
- No `PROTOCOL_VERSION` bump and no migration. No new dependencies.
- Domain code returns codes, IDs and values, never English. Every visible string is a key in `apps/client/src/i18n/en-US.json`, and `keys.test.ts` keeps passing.
- Logic goes in `packages/*` or `apps/client/src/{display,forms,shell}/*.ts` with unit tests, never in `.vue` files.
- Every change to a preset goes through `queueSettings`, worked out from the settings as they are when its turn comes.
- WCAG 2.2 AA: targets at least 24 px, 4.5:1 text contrast in both themes, nothing told by colour alone, everything reachable by keyboard.
- Acceptance tests: `describe` is the spec's title, the test name is the scenario's title, only scenarios go in `*.acceptance.test.ts`. A task adds its scenarios to `scenario-scope.json`.
- Commits name their files, never `git add -A`, and end with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`, then `Claude-Session: https://claude.ai/code/session_01B9qnzeNyYyhtXiFdusKozJ`.

## Review Focus

1. **Opening the builder on quick filters** in every combination, Any and Next up included: exactly the same tasks match before and after. Test in Task 1.
2. **A list or tag in a condition is deleted, then restored:** the condition is skipped meanwhile, the page never empties because of it, and it counts again after. Test in Task 1.
3. **A saved preset is deleted on one device and renamed or saved on another, offline:** it stays deleted, and nothing half-made shows in the sidebar. Test in Task 2.
4. **The builder is open while another device changes the same filter, or while typing:** nothing typed is lost, and the popover never closes or jumps under the user, also when the last finished condition goes. Test in Task 3.
5. **A saved preset is open, or is a tab or the start page, when it is deleted:** the app goes somewhere sensible, never to an error. Tests in Tasks 4 and 5.

---

### Task 1: The advanced filter in the domain

**Files:** Create `packages/domain/src/advanced-filter.ts`, `packages/domain/test/advanced-filter.test.ts`, `apps/server/test/preset-advanced-filter.test.ts`; Modify `packages/domain/src/{settings,filters,presets,index}.ts` and their tests, `apps/client/src/display/create-display.ts` and `apps/client/src/forms/setting-changes.ts` with their tests, `apps/server/test/acceptance/filtering-and-sorting.acceptance.test.ts`, `scenario-scope.json`.

**Interfaces — produces:**

```ts
// advanced-filter.ts
export type DateFilterField = 'effectiveDeadline' | 'deadline' | 'schedule' | 'prioritizeDate' | 'createdAt' | 'completedAt';
/** A date, or a number of days from today (negative is before it), worked out each time. */
export type FilterDay = { kind: 'date'; date: string } | { kind: 'relative'; days: number };
export type FilterCondition =
  | { field: 'list'; op: 'any' | 'none'; listIds: Id[] }
  | { field: 'tags'; op: 'any' | 'all' | 'none'; tagIds: Id[] }
  | { field: 'tags'; op: 'empty' | 'notEmpty' }
  | { field: 'title'; op: 'contains' | 'notContains' | 'is' | 'isNot'; text: string }
  | { field: 'notes'; op: 'contains' | 'notContains'; text: string }
  | { field: 'notes'; op: 'empty' | 'notEmpty' }
  | { field: 'effectiveDeadline'; op: 'due'; within: 'overdue' | 'today' | 'week' }
  | { field: DateFilterField; op: 'on' | 'notOn' | 'before' | 'after' | 'onOrBefore' | 'onOrAfter'; day: FilterDay }
  | { field: Exclude<DateFilterField, 'createdAt'>; op: 'empty' | 'notEmpty' }
  | { field: 'duration'; op: 'atMost' | 'atLeast'; duration: string }
  | { field: 'duration'; op: 'empty' | 'notEmpty' }
  | { field: 'nextUp' | 'highPriority' | 'repeats'; op: 'yes' | 'no' };
export interface FilterGroup { match: 'all' | 'any'; items: (FilterCondition | FilterGroup)[] }
/** How many levels of groups the builder offers inside the outermost one. What is stored may go deeper. */
export const OFFERED_GROUP_DEPTH = 2;
export const MAX_GROUP_DEPTH = 10;
export const MAX_CONDITIONS = 200;
/** Rebuilt from its known properties, or null if malformed or too big. */
export function parseFilterGroup(value: unknown): FilterGroup | null;
/** Without what doesn't count: conditions naming only gone lists or tags, and groups left empty; gone IDs beside others are left out too. Null if nothing is left. */
export function activeGroup(group: FilterGroup, records: FilterRecords): FilterGroup | null;
export function groupTest(group: FilterGroup, ctx: FilterContext): (task: CreatedTask) => boolean;
export function groupDefaults(group: FilterGroup, tagOrder: readonly Id[], records: FilterRecords): { listId: Id | null; tagIds: Id[] };
/** The quick filters that are on (`activeFilters`), and Next up, as a filter that matches the same tasks. */
export function groupOfQuickFilters(filters: PresetFilters, nextUp: boolean): FilterGroup;
export function conditionCount(group: FilterGroup): number;

// settings.ts
export interface PresetView extends PresetFilters { /* as now */ filterAdvanced: FilterGroup | null }
// filters.ts: FilterContext gains `nextUp: ReadonlySet<Id>`
```

The types, `parseFilterGroup` and the limits (`MAX_FILTER_IDS` too) go in a file that imports neither `settings.ts` nor `filters.ts`, as `settings.ts` needs them. `FilterContext`, `tagTest` and the day arithmetic are shared with the quick filters, not copied.

**Taggings are read once.** The app passes `Map.values()`, which can be walked only once, so today a tag's page with a Tags filter shows nothing: `matcher` has used it up. `prepare` copies them, and one map from task to tag titles is made per context and used by every tag condition. `due` means what the quick filter's `passesDeadline` does.

- [ ] **Step 1: Failing unit tests.**
  - A tag's page with a Tags filter, and two tag conditions, with taggings given as `map.values()`. The first fails today.
  - Parsing: each condition round-trips; an unknown field, comparison or property, an empty ID list, empty text (after trimming), over 100 IDs, text over the longest title, a bad date, days that aren't whole or are beyond ±3650, an 11th level and a 201st condition are refused; a group with no items is accepted; unknown properties never survive.
  - Every field and comparison, both ways, and for a task without the value, as the design's table and its "negative" rule say. Days: relative ones change at midnight in the account's zone; a timed value late in the evening counts for that zone's day; the hour a clock repeats.
  - Groups: all, any, nested to 10 levels; an empty one is skipped, not failed.
  - Review Focus 1: for every combination of the quick filters (each value of each, All and Any, Next up on and off), completed and blocked tasks included, `groupOfQuickFilters` matches the same tasks as the quick filters do.
  - Review Focus 2, in an All and in an Any group, and where every condition is gone.
  - With `filterAdvanced` on, stored quick filters and `showBlocked` are ignored by `presetTasks`, `upcomingTasks`, `isHiddenHere` and `filterDefaults`' caller; `showCompleted` and `showLater` still apply. A stored filter that counts for nothing is still on: quick filters stay ignored.
  - `isChanged`: true for any stored `filterAdvanced`, compared as a value with the default's. Reset and "Show them" set it to `null`.
  - `groupDefaults`: as the design's "New tasks" says, tags with the same title included.
  - 2,000 tasks and 50 conditions in under 500 ms (report the real time, meant to be well under 100).
- [ ] **Step 2: Failing acceptance tests** on the server: "Nest conditions in the advanced filter", "Is not". In `preset-advanced-filter.test.ts`: filters changed offline on two devices end as the newer, whole.
- [ ] **Step 3: Run them.** Expected: fail.
- [ ] **Step 4: Implement.**
- [ ] **Step 5: Run** the domain tests, the two server files, the client's unit tests, typecheck and lint together. Expected: pass.
- [ ] **Step 6: Commit** — "Presets can have an advanced filter, with nested conditions".

### Task 2: Saved presets in the domain

**Files:** Create `packages/domain/src/saved-presets.ts`, `packages/domain/test/saved-presets.test.ts`, `apps/server/test/saved-presets.test.ts`; Modify `packages/domain/src/{preset-prefixes,settings,filters,presets,index}.ts` and their tests, every caller of `defaultPresetView`, `isChanged`, `activeFilters`, `offeredFilters` and `offersShowLater` (`grep` them: `apps/client/src/{display,forms,shell}` and `AppHeader.vue`), `packages/app-core/src/settings-store.ts` if needed.

**Interfaces — consumes:** `PresetView` with `filterAdvanced`. **Produces:**

```ts
// Reading `saved.*` fields is in settings.ts, beside `preset.*`; saved-presets.ts has the rest, importing it.
export const SAVED_PREFIX = 'saved-';
/** A preset that isn't a saved one: what a saved one is made from. */
export type BasePreset = BuiltInPreset | `list-${Id}` | `tag-${Id}`;
export type PresetId = BasePreset | `saved-${Id}`;
export interface SavedPreset { id: Id; title: string; base: BasePreset; view: PresetView }
export interface Settings { /* as now */ savedOrder: Id[]; saved: ReadonlyMap<Id, SavedPreset> }
export function savedPresetId(id: Id): PresetId;
export function savedIdOfPreset(preset: PresetId): Id | null;
/** The preset whose tasks it shows: itself, or a saved one's base. Null for a saved one that isn't there. */
export function baseOf(settings: Settings, preset: PresetId): BasePreset | null;
/** A preset's view before the user changes it; a saved one's is what was saved. */
export function defaultViewOf(settings: Settings, preset: PresetId): PresetView;
export type SavedPresetField = 'title' | 'base' | 'view' | 'deleted';
export function savedField(id: Id, property: SavedPresetField): string; // `saved.<id>.<property>`
```

```ts
// filters.ts: these ask about the preset whose tasks show, so they take its base; `original` is `defaultViewOf`
export function offeredFilters(preset: BasePreset): FilterKind[];
export function activeFilters(preset: BasePreset, view: PresetView, records: FilterRecords): PresetFilters;
export function offersShowLater(preset: BasePreset): boolean; // settings.ts
export function isChanged(preset: BasePreset, view: PresetView, original: PresetView, records: FilterRecords): boolean;
/** Whether two views' property has the same value; list and tag IDs compare as sets. Reset uses it too. */
export function sameViewValue(property: keyof PresetView, a: PresetView, b: PresetView): boolean;
```

`isChanged` compares the active filters with the original's active ones. `presetTasks`, `upcomingTasks`, `isHiddenHere`, `listIdOfPreset` and `tagIdOfPreset` take a `BasePreset`, so the compiler finds callers that pass a saved one. Callers that cast a route's text don't fail to compile, so look at each: `presetListIdOf` and `presetTagIdOf` (`create-display.ts`, `useCreateDialog.ts`), `presetPageView` and its title and empty message, `presetLabel`, `presetIcon`, `isAvailablePreset`, `unknownPresetKey`, `usePresetNames` in `useApp.ts`, and `homePath`. `PresetNames` gains `saved`. `saved.*` fields are account-only (`isAccountOnly`). `title` is validated as a list's title; `view` with the same parsers as `preset.*` fields, one property at a time: an unknown or invalid one is dropped, never the whole view, so an older app still reads a newer one's.

- [ ] **Step 1: Failing unit tests:** a saved preset resolves from its fields; not there without a valid title or base, or with `deleted: true`, whatever else is newer; a view with a missing, unknown or invalid property falls back to its base's default for that one; a saved one as base is refused; `presetView`, `isChanged` and the default go by what was saved, for the page, toggles, sorts and both kinds of filter; a changed one that is saved again is no longer changed; one with quick filters saved isn't changed as it stands, nor after Home is unticked and ticked again beside Work; a device can't override `saved.*`; `isPresetId('saved-…')` in tabs, start and `preset.*` fields; `openTarget` falls back to Inbox when it isn't available; a saved one made on Today hides the "scheduled later" toggle as Today does; a new task on one starts in its base list or with its base tag; its page says when its base is gone, and a tab or the start then opens Inbox.
- [ ] **Step 2: Failing server tests:** the fields are accepted and reach the user's other device only, never another user; Review Focus 3: deleted on one device, renamed and saved on another offline, in both orders of arrival.
- [ ] **Step 3: Run them.** Expected: fail.
- [ ] **Step 4: Implement,** changing the client's callers only as far as types and behaviour need; nothing new shows yet.
- [ ] **Step 5: Run** the domain, app-core and client unit tests, the server file, typecheck and lint together. Expected: pass.
- [ ] **Step 6: Commit** — "Saved presets: a base and a view of their own, in the user's settings".

### Task 3: The builder

**Files:** Create `apps/client/src/forms/filter-builder.ts` and its test, `apps/client/src/display/advanced-filter-display.ts` and its test, `components/filter/FilterBuilder.vue`, `components/filter/FilterGroupBox.vue`, `components/filter/FilterConditionRow.vue`, `components/shell/AdvancedFilterMenu.vue`, `apps/client/e2e/advanced-filter.test.ts`; Modify `display/filter-display.ts`, `forms/setting-changes.ts`, their tests, `QuickFiltersRow.vue`, `FilterMenu.vue`, `shell/commands.ts` and its test, `en-US.json`, `i18n/keys.test.ts`, `eslint.config.js` (as for `quickFilters.*`), `e2e/{quick-filters,filtering-and-sorting.acceptance}.test.ts`, `scenario-scope.json`.

**Interfaces — produces:**

```ts
// filter-builder.ts: what is being built, unfinished conditions included. Pure functions; each item has a key that stays.
export interface DraftCondition { key: string; field: FilterField; op: string; value: DraftValue }
export interface DraftGroup { key: string; match: 'all' | 'any'; items: (DraftCondition | DraftGroup)[] }
export function draftOf(group: FilterGroup): DraftGroup;
/** What to store: finished conditions only, without groups left empty; null when nothing is left. */
export function filterOf(draft: DraftGroup): FilterGroup | null;
export function addCondition(draft: DraftGroup, groupKey: string): DraftGroup;
export function addGroup(draft: DraftGroup, groupKey: string): DraftGroup;
export function removeItem(draft: DraftGroup, key: string): DraftGroup;
export function setField(draft: DraftGroup, key: string, field: FilterField): DraftGroup;
export function setOp(draft: DraftGroup, key: string, op: string): DraftGroup;
export function setValue(draft: DraftGroup, key: string, value: DraftValue): DraftGroup;
export function setMatch(draft: DraftGroup, groupKey: string, match: 'all' | 'any'): DraftGroup;
/** Which item's box has focus after `key` is removed: the next, the previous, or its group. */
export function focusAfterRemoving(draft: DraftGroup, key: string): string;
// setting-changes.ts
/** Stores the builder's filter: the filter first, then every quick filter off. */
export function advancedFilterUpdate(preset: PresetId, filter: FilterGroup | null): SettingUpdate;
// FilterBuilder.vue: v-model is a DraftGroup; emits `update:modelValue`. It stores nothing itself.
```

`FilterRowView` gains `advanced: { label: FilterText } | null`; while it isn't null, or while the builder is open, `chips`, `more` and `match` are empty. The palette's blocked-tasks command isn't offered while the filter is on.

- [ ] **Step 1: Failing unit tests** for the functions above (`filterOf(draftOf(x))` is `x`; whether to store goes by `parseFilterGroup` of both, so key order and trimming write nothing; when an open draft is replaced by a newly stored filter, as the design says; changing the comparison keeps a value that fits; a level isn't offered past `OFFERED_GROUP_DEPTH`, but a deeper stored filter can still be edited), the labels for every field and comparison, the row's view, and `advancedFilterUpdate` (a no-op when nothing differs; quick filters are written only where they aren't off already).
- [ ] **Step 2: Failing acceptance tests** in the client: "Quick filters become conditions", "Removing the advanced filter", "A new task takes what every match must have".
- [ ] **Step 3: Failing browser tests** in `advanced-filter.test.ts`, desktop and phone: build the design's example and see the page follow at once; opening and closing it on quick filters changes nothing stored; an unfinished condition says so, isn't stored, and is gone on reopening; text is stored on a pause and on closing; two quick changes both count; Review Focus 4 with a second device, with and without unfinished text; the popover stays where it is when the first condition is finished and when the only one is unfinished again; a condition on a deleted list says so; all of it with the keyboard alone, with focus as the design says and Escape returning it to the chip or "+ Filter"; a stored filter three groups deep shows and can be edited; at 320 px with 1.5 times text nothing scrolls sideways and the sheet's last button can be reached.
- [ ] **Step 4: Implement.** Reuse the list and tag rows of `FilterMenu.vue`, `SegmentedChoice`, the date picker and the "45m" parser of Fits in. Resizing between phone and wide closes it and moves focus as the Sort menu does.
- [ ] **Step 5: Run** unit tests, typecheck and lint together, then `advanced-filter`, `quick-filters`, `sorts` and the acceptance file. Expected: pass.
- [ ] **Step 6: Commit** — "Any preset can be narrowed with an advanced filter".

### Task 4: Saved presets in the sidebar

**Files:** Create `forms/saved-presets.ts` and its test, `apps/client/e2e/saved-presets.test.ts`; Modify `forms/setting-changes.ts`, `shell/{navigation,entry-kinds,commands,notices}.ts`, `display/{settings-display,search-display}.ts`, their tests, `NavigationList.vue`, `EntrySection.vue`, `EntryMenu.vue`, `EntryRenameInput.vue`, `NewEntryInput.vue`, `EntryStyleDialog.vue`, `pages/BrowsePage.vue`, `NavigationSettings.vue`, `PresetPage.vue`, `SearchDialog.vue`, `composables/{useApp,useCommands}.ts`, `en-US.json`, `i18n/keys.test.ts`, `e2e/{shell,filtering-and-sorting.acceptance}.test.ts`, `scenario-scope.json`.

**Interfaces — consumes:** Tasks 1 and 2. **Produces:**

```ts
// setting-changes.ts: queueSettings uses it too, so a save never reads a view with a change still waiting
export function inTurn<T>(controller: QueueController, run: () => Promise<T>): Promise<T>;
// saved-presets.ts. Each runs in turn, inside `undo.edit`, reading the settings there, and writes through
// controller.setAccountSetting with the action's options, so one Undo takes back all of it.
/** Base, view, `savedOrder` with the new one last, `resetSource`'s defaults (but for a device's own values), then the title: a half-made one never shows. */
export function createSaved(controller, input: { title: string; base: BasePreset; view: PresetView; resetSource: PresetId | null }, options: EditOptions): Promise<Validated<Id>>;
export function saveChanges(controller, id: Id, options: EditOptions): Promise<Validated<void>>;
export function renameSaved(controller, id: Id, title: string, options: EditOptions): Promise<Validated<void>>;
export function deleteSaved(controller, id: Id, options: EditOptions): Promise<Validated<void>>;
```

Titles go through `validateListInput` first, for "required" and "too long". `EntryKind` gains `'saved'`, with no colour, icon choice or count: `find` and the writes take the controller, and each kind supplies the writer and `basedOn` key its rename uses, as a saved preset is settings, not a record.

- [ ] **Step 1: Failing unit tests** for the functions above (Undo of each puts back exactly what was there, the source's view included; a change queued just before a save is in it), the section in `savedOrder`, names and icons wherever a preset is named (Settings, tabs, search, palette, header), and "Go to" each.
- [ ] **Step 2: Failing acceptance tests** in the client: "Rename and reorder saved presets", "Delete a saved preset". Until Task 5 a fixture makes the saved preset by calling the server or the app's own settings, not the screen.
- [ ] **Step 3: Failing browser tests** in `saved-presets.test.ts`, desktop and phone: rename in place, Move up and down and dragging, Delete, each with Undo; one made on Upcoming shows days; Review Focus 5 for the page open, a tab and the start; its base list deleted says so, and it can still be deleted; keyboard alone, with focus after deleting as for lists; long names at 320 px with 1.5 times text.
- [ ] **Step 4: Implement.** The + still opens its placeholder until Task 5.
- [ ] **Step 5: Run** unit tests, typecheck and lint together, then `saved-presets`, `shell`, `lists`, `tags`, `presets`, `settings`, `search` and their acceptance files. Expected: pass.
- [ ] **Step 6: Commit** — "Saved presets show in the sidebar, and can be renamed, moved and deleted".

### Task 5: Saving from a preset, and making a new one

**Files:** Create `components/shell/SaveFilterDialog.vue`, `components/shell/NewFilterDialog.vue`; Modify `shell/{placeholders,commands}.ts` and their tests, `composables/{useCommands,useShellRequests}.ts`, `NavigationList.vue`, `QuickFiltersRow.vue`, `AppHeader.vue`, `en-US.json`, `i18n/keys.test.ts`, `e2e/{saved-presets,shell,filtering-and-sorting.acceptance}.test.ts`, `scenario-scope.json`.

**Interfaces — consumes:** Task 3's `FilterBuilder.vue`, Task 4's functions. The `savedFilters` placeholder goes.

- [ ] **Step 1: Failing unit tests** for the commands ("New filter", "Save as new filter…", "Save changes" only on a changed saved preset) and the row's Save.
- [ ] **Step 2: Failing acceptance tests** in the client: "Build a preset with the advanced filter", "Save a preset", "Reset a saved preset to what was saved", "Save changes to a saved preset".
- [ ] **Step 3: Failing browser tests** in `saved-presets.test.ts`, desktop and phone: saving from a changed All tasks resets it and opens the new one, and Undo returns to All tasks with its changes; typing in the builder and pressing Save at once keeps the text; Save as new filter from a changed saved preset puts that one back; Cancel in New filter stores nothing; an empty name says why; a new task on a saved preset goes to its base list; a saved one deleted on another device while open; keyboard alone; 320 px with 1.5 times text.
- [ ] **Step 4: Implement.**
- [ ] **Step 5: Run** unit tests, typecheck and lint together, then `saved-presets`, `advanced-filter`, `quick-filters`, `shell` and the acceptance file. Expected: pass.
- [ ] **Step 6: Commit** — "Filters and sorts can be saved as presets".

### Task 6: Docs, screens and full suites

- [ ] **Step 1: Docs:** Filtering and sorting says only plan 18 is left; saving in Personalization among the changes made outside Settings, and saved presets beside the time zone as always the account's; plan 10 built in the build order, waiting for the author's review before merging; Open items: next steps and "Follow-ups from plan 10", with the design's builder's calls.
- [ ] **Step 2: Screens:** screenshots of the builder (nested, with an unfinished condition), the row, New filter, Save as new filter and the sidebar, desktop and phone, dark and light, compared with the wireframe; fix differences.
- [ ] **Step 3: Full suites:** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm check:audit` and `pnpm check:licences` together; then `pnpm test:e2e`; then `pnpm test:electron`; then `pnpm check:scenarios`. Expected: all pass.
- [ ] **Step 4: Commit** — "Plan 10: docs". Don't merge or push.
