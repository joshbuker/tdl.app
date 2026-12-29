# Plan 8: Quick filters — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Any preset can be narrowed by list, deadline, next up, tags and time available, remembered and synced, and put back with one Reset.

**Architecture:** Each filter is a setting of its preset (`preset.<PresetId>.<property>`), beside the show/hide toggles, so the server and sync need no change beyond the shared validation. One domain function decides what passes; `presetTasks` and `upcomingTasks` both use it. The client shows a row of chips worked out by a display module, and menus that write one setting per tap.

**Tech Stack:** TypeScript, Vue 3 + Quasar 2, Temporal, Vitest, Playwright, pnpm. No new dependencies.

**Spec:** [Plan 8 design](../specs/2026-12-29-plan-8-quick-filters-design.md); behaviour from [Filtering and sorting](../../features/views/filtering-and-sorting.md) and [Tags](../../features/organization/tags.md); [wireframe](../specs/wireframes/2026-12-29-quick-filters.html). Where the wireframe and the design differ, the design wins.

## Global Constraints

- **Branch:** `plan-8-quick-filters`. Never push, never merge into `main`: the author decided both.
- **Commands:** when `IN_NIX_SHELL` is set, run `pnpm …` directly, otherwise `nix-shell --run '<command>'`. Install nothing.
- **Tests per task:** the test files for what the task touched, plus `pnpm typecheck` and `pnpm lint`, all at the same time. Browser tests run on their own, after `node apps/client/tools/build-if-changed.ts`. Each test signs up its own username, so `--repeat-each` fails by design. Full suites run in Task 6.
- No `PROTOCOL_VERSION` bump and no migration. No new dependencies.
- Domain code returns codes, IDs and values, never English. Every visible string is a key in `apps/client/src/i18n/en-US.json`, and `keys.test.ts` keeps passing.
- Logic goes in `packages/*` or `apps/client/src/{display,forms,shell}/*.ts` with unit tests, never in `.vue` files.
- WCAG 2.2 AA: targets at least 24 px, 4.5:1 text contrast in both themes, nothing told by colour alone, everything reachable by keyboard.
- Acceptance tests: `describe` is the spec's title, the test name is the scenario's title, only scenarios go in `*.acceptance.test.ts`. A task adds its scenarios to `scenario-scope.json`.
- Commits name their files, never `git add -A`, and end with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`, then `Claude-Session: https://claude.ai/code/session_01B9qnzeNyYyhtXiFdusKozJ`.

## Review Focus

1. **Tapping two filters quickly, or ticking three lists in a row:** every tap counts, none overwrites another from a stale value. Test in Task 4.
2. **A filtered list is deleted, unshared or trashed while its filter is on:** the page shows the preset as if that list weren't chosen, never an empty page with no visible reason. Tests in Tasks 2 and 4.
3. **Completing the last task that matches:** the "N hidden" state appears and focus isn't lost. Test in Task 5.
4. **A long list or tag title in a chip** at 320 px and with 1.5 times text: cut short, its ✕ still reachable. Test in Task 4.
5. **Midnight passes with "Today" or "Next 7 days" on:** the page moves on with the clock, as Today does. Test in Task 2.

---

## File structure

| File | Responsibility |
| --- | --- |
| `packages/domain/src/settings.ts` | The five properties, their validation and defaults |
| `packages/domain/src/filters.ts` (new) | Which filters are on, what passes them, what is changed, what a new task takes |
| `packages/domain/src/presets.ts` | Uses `filters.ts`; tells whether one task is hidden |
| `packages/domain/src/typed-dates.ts` | `parseLength` |
| `apps/client/src/display/filter-display.ts` (new) | The chips of the row and the rows of each menu |
| `apps/client/src/forms/setting-changes.ts` | Reset, "Show them", and one change per tap |
| `apps/client/src/components/shell/QuickFiltersRow.vue`, `FilterMenu.vue` (new) | The row, and one menu or sheet for all filters |
| `apps/client/src/{display/create-display,forms/create-task,shell/commands,shell/notices}.ts`, `packages/app-core/src/undo.ts` | New tasks under filters |
| `apps/client/src/components/shell/{AppHeader,NavigationEntry,AppTabBar}.vue`, `EmptyState.vue`, `pages/PresetPage.vue` | Changed, Reset, the dots, "Show them" |

---

### Task 1: The filters as settings

**Files:** Modify `packages/domain/src/settings.ts`, `index.ts`; Test `packages/domain/test/settings.test.ts`.

**Interfaces — produces:**

```ts
export type TagFilter = { mode: 'any' | 'all' | 'none'; tagIds: Id[] } | { mode: 'untagged' };
export const DEADLINE_FILTERS = ['overdue', 'today', 'week', 'any', 'none'] as const;
export type DeadlineFilter = (typeof DEADLINE_FILTERS)[number];
export interface PresetFilters {
  filterLists: Id[]; filterTags: TagFilter | null; filterDeadline: DeadlineFilter | null;
  filterFits: string | null; filterMatch: 'all' | 'any';
}
export interface PresetView extends PresetFilters { /* the four properties it has now */ }
export const MAX_FILTER_IDS = 100;
```

- [ ] **Step 1: Failing tests:** each property round-trips through `validateSetting(presetField('all', …))` and `resolveSettings`; defaults are `[]`, `null`, `null`, `null`, `'all'`. Refused as `invalid`: a repeated or malformed ID, 101 IDs, a tag filter with no IDs, an unknown mode, `untagged` with `tagIds`, deadline `'soon'`, fits `'45m'` and `'PT0M'`. A device value for `filterLists` and an account value for `filterDeadline` are both used. The defaults can't be changed by a caller (they are frozen).
- [ ] **Step 2: Run** `pnpm test packages/domain/test/settings.test.ts`. Expected: the new ones fail.
- [ ] **Step 3: Implement.** Fits is valid when `parseDuration` accepts it. Fix whatever builds a `PresetView` by hand by spreading `defaultPresetView(preset)`.
- [ ] **Step 4: Run** it again with typecheck and lint. Expected: pass.
- [ ] **Step 5: Commit** — "Quick filters are settings of their preset".

### Task 2: What passes the filters

**Files:** Create `packages/domain/src/filters.ts`, `packages/domain/test/filters.test.ts`; Modify `presets.ts`, `typed-dates.ts`, `index.ts` and their tests; `apps/client/src/display/preset-display.ts` (passes `lists: state.lists`); `apps/server/test/acceptance/{harness.ts,filtering-and-sorting.acceptance.test.ts,tags.acceptance.test.ts,lists.acceptance.test.ts}` (`presetShown` and `upcomingShown` pass lists, tags and taggings); `scenario-scope.json`. Create `apps/server/test/preset-filters.test.ts`.

**Interfaces — produces:**

```ts
/** What a preset can filter by: no `list` on Inbox, a list's preset or Shared with me. */
export type FilterKind = 'list' | 'tags' | 'deadline' | 'fits';
export function offeredFilters(preset: PresetId): FilterKind[];
/** The records filters name: only those the user has now, trashed ones left out. */
export interface FilterRecords { lists: ReadonlyMap<Id, unknown>; tags: ReadonlyMap<Id, Pick<Tag, 'title'>> }
/** The filters that count: offered, and without lists and tags that are gone. */
export function activeFilters(preset: PresetId, view: PresetView, records: FilterRecords): PresetFilters;
export function activeKinds(filters: PresetFilters): FilterKind[];
/** Whether the page, a toggle, an active filter or All or Any differs from the preset's default. */
export function isChanged(preset: PresetId, view: PresetView, records: FilterRecords): boolean;
/** What new tasks start with: one list or null, and tags. Nothing under Any with two or more kinds on. */
export function filterDefaults(filters: PresetFilters, tagOrder: readonly Id[], records: FilterRecords): { listId: Id | null; tagIds: Id[] };
// presets.ts: PresetInput gains a required `lists: ReadonlyMap<Id, unknown>`. Required, so typecheck
// finds every caller: without it, every list would count as gone and the filter would do nothing.
/** Whether the preset has the task, but its filters or toggles hide it. */
export function isHiddenHere(input: PresetInput, preset: PresetId, view: PresetView, taskId: Id): boolean;
// typed-dates.ts: "45m", "45 min", "2h", "1 day", "an hour" to `PT45M`…; null when not understood
export function parseLength(text: string): string | null;
```

- [ ] **Step 1: Failing unit tests:**
  - Each filter alone, on `presetTasks` and `upcomingTasks`, for the rules in the design's "What matches". Deadlines: today, 7 days from today (in), 8 days (out), yesterday (only `overdue` and `any`), a timed deadline read in the account's zone, an implied one, a completed task never overdue.
  - All and Any with two kinds; Any with one kind equals All; Any never adds a task outside the preset, nor one hidden by Next up, completed or later toggles.
  - Tags: two tags with one title in different case count as one; None; untagged.
  - Gone lists and tags (Review Focus 2): one of two gone, all gone (the filter is off, and `isChanged` false).
  - A stored `filterLists` on Inbox is ignored.
  - `now` past midnight moves `today` and `week` (Review Focus 5).
  - `hiddenCount` counts tasks hidden by filters. `isHiddenHere` is false for a task outside the preset.
  - `isChanged`: false for Today's defaults; true for each property, including only `filterMatch: 'any'`.
  - `filterDefaults`: one list; two lists; tags All, Any with one, Any with two, None; the first in `tagOrder` of same-titled tags; nothing under Any with two kinds; the list still given under Any when it's the only kind.
  - `parseLength`: the examples above, and null for "", "soon", "0m", "1.5h", "400 days".
- [ ] **Step 2: Failing acceptance tests** in the server's files, with the harness: "Combine a list and a tag", "Match any of the filters", "Any never brings back blocked tasks", "Filter by several lists", "Fits in the time available", "Filter by deadline counts implied deadlines", "Show only next-up tasks" (replacing "Hide blocked tasks"); in Tags, "Filter by any of several tags", "Filter by all tags", "Filter by no tags". Also `filters changed offline on two devices are both kept`, in `preset-filters.test.ts`, as it's no scenario.
- [ ] **Step 3: Run them.** Expected: fail.
- [ ] **Step 4: Implement,** sharing the toggles and filters between `presetTasks` and `upcomingTasks` in one function. `FOR` in `typed-dates.ts` and `parseLength` share the unit pattern. Counts beside presets don't change.
- [ ] **Step 5: Run** the domain tests, both acceptance files, typecheck and lint together. Expected: pass.
- [ ] **Step 6: Commit** — "Presets can be filtered by list, tags, deadline and time available".

### Task 3: New tasks take the filters

**Files:** Modify `apps/client/src/display/{create-display,preset-display}.ts`, `composables/{useCreateDialog,useCommands}.ts`, `shell/{commands,notices}.ts`, `forms/create-task.ts`, `components/{SearchDialog,CreateTaskDialog,NoticeHost}.vue`, `packages/app-core/src/undo.ts`, `en-US.json`, and their tests.

**Interfaces:**
- Consumes: `activeFilters`, `filterDefaults`, `isHiddenHere`.
- Produces: the plain `CreateContext` becomes `{ kind: 'plain'; presetId: PresetId | null; title?: string }`, replacing `presetListId` and `presetTagId` there and in the `addTask` command. `createDefaults(context, state, me, settings)` keeps its result and works out the list and tags: the preset's own first, then the filters'. `UndoController.amend(action: Id, notice: NoticeText): void` replaces the held edit's notice without restarting its timer, and does nothing when that action is no longer held. It puts a new `Held` object in place and notifies, since `useHeld` is a `shallowRef` and wouldn't see a change inside the old one. The timer compares `held` by identity today, so it must check something `amend` keeps, such as a token per hold. `NoticeText` gains `more?: string`, an i18n key shown after the text.

- [ ] **Step 1: Failing unit tests:** `createDefaults` for a tag's page filtered to one list (both), All tasks with tags on All, a list the user can only view (falls back to the default list), a tag's page whose filter names the same title (one tag), and Any with two kinds (nothing). `amend`: listeners get a different object with the new notice; the notice still goes, and the edit is applied, at the original time; another action is ignored. `createTask` given `hiddenHere: (id: Id) => boolean` amends the notice with `undo.hiddenByFilter` when it says true, after the dates, tags and link are set, and not otherwise.
- [ ] **Step 2: Run them.** Expected: fail.
- [ ] **Step 3: Implement.** The dialog passes `hiddenHere` only when it's open over a preset's page. The text is "A filter hides it here." and is part of the alert, so it is read out.
- [ ] **Step 4: Run** the client's unit tests, `packages/app-core`, typecheck and lint. Expected: pass.
- [ ] **Step 5: Commit** — "New tasks start with the list and tags filtered for, and say when a filter hides them".

### Task 4: The row and its menus

**Files:** Create `apps/client/src/display/filter-display.ts` and its test, `components/shell/FilterMenu.vue`, `apps/client/e2e/quick-filters.test.ts`; Modify `QuickFiltersRow.vue`, `AppHeader.vue`, `shell/placeholders.ts`, `forms/setting-changes.ts`, `en-US.json`, `e2e/shell.test.ts`, `keys.test.ts`, `placeholders.test.ts`, `apps/client/eslint.config.js` (its exception for the placeholder's key goes).

**Interfaces — produces:**

```ts
export type FilterText = { key: string; params?: Record<string, string>; count?: number };
export interface FilterChip { kind: FilterKind | 'nextUp'; on: boolean; label: FilterText; removeLabel: FilterText | null }
export interface FilterRowView { chips: FilterChip[]; more: FilterKind[]; match: 'all' | 'any' | null; changed: boolean }
export function filterRowView(state: DeviceState, settings: Settings, preset: PresetId): FilterRowView;
export function listFilterRows(state: DeviceState, settings: Settings, me: Me, preset: PresetId): { id: Id; title: string; icon: string; color: string; ticked: boolean }[];
export function tagFilterRows(state: DeviceState, settings: Settings, preset: PresetId): { ids: Id[]; title: string; icon: string; color: string; ticked: boolean }[];
// setting-changes.ts: the stored value after a tap, from the stored value now (gone IDs kept)
export function toggleListFilter(stored: readonly Id[], id: Id): Id[];
export function toggleTagFilter(stored: TagFilter | null, ids: readonly Id[]): TagFilter | null;
```

- [ ] **Step 1: Failing unit tests:** the chips' order and labels from the design ("List: Home +1", "Any of: Errands, Phone", "Due: Next 7 days", "Fits in 15 min"); Tags and Fits in are in `more` until on; no List chip on Inbox; `match` is null with fewer than two kinds on unless it's Any; tag rows are one per title; the toggles keep gone IDs, unticking the last tag gives null, and ticking a tag replaces `untagged` with mode `any`.
- [ ] **Step 2: Failing browser tests** in `quick-filters.test.ts`, on desktop and phone: each menu sets and clears its filter; ticking three lists in quick succession keeps all three (Review Focus 1); a filtered list deleted elsewhere takes its chip away and shows the other tasks (2); keyboard alone opens, ticks, closes, and returns focus to the chip, or to the next in the row after ✕; a wrong length shows its error; at 320 px with 1.5 times text and a 60-letter list title the page doesn't scroll sideways and ✕ can be reached (4).
- [ ] **Step 3: Implement.** One `FilterMenu` for all four, a `QMenu` on wide screens and a bottom `QDialog` on phones, as `TagPicker.vue` does. A tap's read, toggle and write all run in one queue, after the write before it has settled: the settings show a change only once it's stored, so reading at the tap would lose ticks. Reset uses the same queue. All new keys go under `quickFilters.*`, the row's own name included, which the unused-key rule already exempts. The page switcher is a button named "List" on narrow screens, so chips have names of their own that contain what they show ("List filter"); `shell.test.ts` selects the switcher exactly, and its placeholder test is replaced. A chip is a button, its ✕ another beside it, not inside it. Next up is a button with `aria-pressed`; All and Any are a radio group named "Match". Remove the `quickFilters` placeholder.
- [ ] **Step 4: Run** unit tests, typecheck and lint together, then `quick-filters.test.ts` and `shell.test.ts`. Expected: pass.
- [ ] **Step 5: Commit** — "Quick filters under every preset's header".

### Task 5: Changed, Reset and "Show them"

**Files:** Modify `setting-changes.ts`, `QuickFiltersRow.vue`, `AppHeader.vue`, `NavigationEntry.vue`, `AppTabBar.vue`, `EmptyState.vue`, `PresetPage.vue`, `AppSidebar.vue`, `BrowsePage.vue`, `composables/useCommands.ts`, `shell/{commands,navigation}.ts`, `en-US.json`, their tests; `e2e/{filtering-and-sorting.acceptance,quick-filters,presets,complete-task}.test.ts` (the last expects the empty page's button to be "Reset"); `scenario-scope.json`.

**Interfaces — produces:** `resetPresetChanges(settings: Settings, preset: PresetId): SettingChange[]`, every property whose resolved value differs from `defaultPresetView(preset)`, gone lists and tags included. `showHiddenChanges(settings: Settings, preset: PresetId): SettingChange[]` replaces `resetToggleChanges`: the three toggles on, filters off, `filterMatch` `'all'`, only those not already so. `resetPreset(controller, preset): Promise<{ error, path }>` stores a Reset, working out the changes and the page to go to in the queue. The command `page:reset`, run as a new kind of `CommandRun`, `{ kind: 'reset'; preset: PresetId }`, handled in `useCommands.ts`. `CommandContext`, `sidebarSections`, `browseSections` and `browseEntries` gain `records: FilterRecords`, from the whole device state: their own lists leave out the default list and lists being left, which would then count as gone.

- [ ] **Step 1: Failing unit tests** for both functions (nothing for an unchanged preset; Today's Next up goes back on), and for the commands: `page:reset` only while changed, and the blocked commands' new names. With All tasks filtered by the default list, the sidebar and Browse entries are marked changed and the command is offered.
- [ ] **Step 2: Failing acceptance tests** in the client: "Reset a changed preset", "A new task takes the list and tags filtered for", "A new task hidden by a filter says so". Browser tests: Reset goes back to the default page; a filter changed on this device only resets there and leaves the account's; the dot shows in the sidebar, Browse and a phone tab, whose names say "changed"; completing the last matching task shows the hidden count with focus on "Show them" (Review Focus 3).
- [ ] **Step 3: Implement.** Reset ends the row, or starts it on phones. Take "Show blocked tasks" out of ⋯. Focus goes to the row's first chip after Reset.
- [ ] **Step 4: Run** unit tests, typecheck and lint, then the touched browser tests. Expected: pass.
- [ ] **Step 5: Commit** — "A changed preset says so, and one tap resets it".

### Task 6: Docs, screens and full suites

- [ ] **Step 1: Docs:** what plans 9, 10 and 18 still add to Filtering and sorting (it stays Specified), and plan 17 to Tags; the toggles named in Personalization; plan 8 done in the build order, waiting for the author's review before merging; Open items: next steps and "Follow-ups from plan 8".
- [ ] **Step 2: Screens:** screenshots of the row and every menu, desktop and phone, dark and light, compared with the wireframe; fix differences.
- [ ] **Step 3: Full suites:** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm check:audit` and `pnpm check:licences` together; then `pnpm test:e2e`; then `pnpm test:electron`; then `pnpm check:scenarios`. Expected: all pass.
- [ ] **Step 4: Commit** — "Plan 8: docs". Don't merge or push.
