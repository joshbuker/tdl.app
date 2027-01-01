# Plan 12: List and Tree — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** List rows show notes, how many tasks they block and a menu, and the Tree page shows what each task unlocks, or reversed, what each goal still needs.

**Architecture:** `packages/domain/src/tree.ts` works out which tasks a preset's tree holds, how they nest, and the rows of its open branches, all from the tasks and a list of open places, on every change. `packages/app-core` keeps the open places, the direction and dismissed hints on the device. The client turns rows into nodes for Quasar's tree, which only draws them. The row menu and its actions are shared by List, Tree and task detail.

**Tech Stack:** TypeScript, Vue 3 + Quasar 2.37 (`QTree`), Temporal, Vitest, Playwright, pnpm. No new dependencies.

**Spec:** [Plan 12 design](../specs/2026-12-31-plan-12-list-and-tree-design.md); behaviour from [List view](../../features/views/list-view.md) and [Tree view](../../features/views/tree-view.md); layout from the [wireframe](../specs/wireframes/2026-12-31-tree-and-list-rows.html), binding. Where they differ, the feature spec wins, then the design.

## Global Constraints

- **Branch:** `plan-12-list-and-tree`. Never push. Merging follows `CLAUDE.md`, "Merging a finished plan".
- **Commands:** when `IN_NIX_SHELL` is set, run `pnpm …` directly, otherwise `nix-shell --run '<command>'`. Install nothing.
- **Tests per task:** the test files for what the task touched, plus `pnpm typecheck` and `pnpm lint`, all at the same time. Browser tests run on their own, after `node apps/client/tools/build-if-changed.ts`. Each test signs up its own username, so `--repeat-each` fails by design. Full suites run in Task 8.
- No `PROTOCOL_VERSION` bump, no migration, no new dependencies.
- Domain code returns codes, IDs and values, never English. Every visible string is a key in `apps/client/src/i18n/en-US.json`, and `keys.test.ts` keeps passing.
- Logic goes in `packages/*` or `apps/client/src/{display,forms,shell}/*.ts` with unit tests, never in `.vue` files.
- WCAG 2.2 AA: targets at least 24 px, 44 px on phones; 4.5:1 text contrast in both themes; nothing told by colour alone; everything reachable by keyboard. "Phones" are Quasar's `lt.sm`, as elsewhere.
- Acceptance tests: `describe` is the spec's title, the test name is the scenario's title, only scenarios go in `*.acceptance.test.ts`. A task adds its scenarios to `scenario-scope.json`.
- Commits name their files, never `git add -A`, and end with the attribution lines the session gives.
- Agents run on a named model, never Fable; the final review on Opus.

## Review Focus

1. **Ticking a root that has an open branch:** the branch moves to the top level still open, focus lands on a row that is there, and Undo puts all of it back. Tests in Tasks 4 and 6.
2. **A change from another device while the tree is open** (a link added above an open root, a task trashed, a list unshared): the open branches, the scroll position and focus stay, and nothing throws. Tests in Tasks 4 and 6.
3. **Tasks that split and rejoin many times, with "everywhere" on:** the page stays usable and says it stopped, rather than freezing. Test in Task 4.
4. **A long press on a phone** opens the menu once: it doesn't also open the task, select text, bring up the browser's link menu, or fire while scrolling. Tests in Task 2, and the emulator in Task 8.
5. **A preset whose tasks are all blocked from outside, with Next up on:** the page says a filter hides them, with Show them, never a blank tree. Tests in Tasks 3 and 6.

## Files

| File | Holds |
| --- | --- |
| `packages/domain/src/tree.ts` | which tasks are held, nesting, rows, open places |
| `packages/domain/src/presets.ts` | exports (not from `index.ts`) the preset matching that `tree.ts` shares |
| `packages/app-core/src/page-memory.ts` | open places, direction, dismissed hints, per device |
| `apps/client/src/display/tree-display.ts` | rows and nodes for the page |
| `apps/client/src/display/row-actions.ts` | which menu items a task's row has |
| `apps/client/src/composables/useTaskActions.ts` | what the menu items do, shared with task detail |
| `apps/client/src/components/TaskRowMenu.vue` | the menu, or its sheet on phones |
| `apps/client/src/components/TaskTreeView.vue`, `TreeRow.vue` | the tree, and one row's content |
| `apps/client/src/components/PageHint.vue` | the dismissible hint |

---

### Task 1: Try Quasar's tree with only the rows on screen

A throwaway trial whose result decides one thing in Task 6. Nothing from it is kept but the findings.

**Files:** a temporary page and route in `apps/client/src`, removed before the commit; Modify the design ("The Tree page") and this plan's Task 6 with the result.

- [ ] **Step 1: Build the page:** a `QTree` with `virtual-scroll`, `no-connectors` off, 3,000 rows in open branches up to 12 deep, controlled `expanded`, a `default-header` slot with a checkbox, a link and a button; two-line rows on phones; the tree inside an element with `overflow-x: auto`, and the page itself as `virtual-scroll-target`.
- [ ] **Step 2: Check with a Playwright script,** at 1280×720 and 390×844, and note each result with its numbers:
  - scrolling to the end and back by wheel and by `End`/`Home` reaches the first and last row, with no jump of more than a row's height;
  - scrolled sideways, the position holds while rows come and go, and the page itself never scrolls sideways;
  - elbow lines meet between one-line and two-line rows;
  - the row with focus, scrolled off the screen: where focus goes, and whether keeping it needs more than focusing the tree's first drawn row or the tree itself;
  - with the page scrolled halfway, three rows of mixed heights added above the screen, then removed: whether the rows on screen stay where they were, on their own or after `scrollTo` and a correction of ours. Try it with `virtual-scroll` on and off, and once with the keys of every row on screen changing too, as when their root goes under another task;
  - whether titles keep their full width (Quasar's row-by-row headers set `min-width: 0`), and what CSS that takes;
  - folding a branch of 1,000 rows, and the time until the next frame; the same with `virtual-scroll` off.
- [ ] **Step 3: Decide by this rule:** use `virtual-scroll` if the first three hold, titles can keep their width, the rows on screen stay put within a row's height, and focus can be kept with code of ours that doesn't reach into Quasar's internals. Otherwise leave it off, and set `MAX_TREE_ROWS` to the largest number of rows, in steps of 500, that folds and unfolds within 200 ms on this machine.
- [ ] **Step 4: Remove the page and route,** write the findings and the decision into the design and Task 6 (and, if the limit changes, Task 4 and the rule in `docs/features/views/tree-view.md`), and commit those documents: "Plan 12: what Quasar's tree does with only the rows on screen".

### Task 2: List rows, and the menu on them

**Files:** Create `display/row-actions.ts` and its test, `composables/useTaskActions.ts`, `forms/delete-task.ts` and its test, `components/TaskRowMenu.vue`, `e2e/list-view.acceptance.test.ts`, `e2e/row-menu.test.ts`; Modify `packages/domain/src/{sorting,index}.ts` and `sorting.test.ts`, `display/{task-display,preset-display}.ts` and their tests, `components/{TaskListView,TaskDetailDialog}.vue`, `components/EmptyState.vue`, `pages/PresetPage.vue`, `display/row-dates.test.ts` (its whole `TaskRow`), `docs/features/scheduling/recurring-tasks.md`, `e2e/recurring-tasks.acceptance.test.ts`, `en-US.json`, `scenario-scope.json`; and the tests that look for a button by the name "More" without `exact: true`, which "More for …" now matches too: `e2e/{task-pages,login.acceptance,login-pages,presets}.test.ts`. Client paths are under `apps/client`.

**Interfaces — produces:**

```ts
// sorting.ts: what the "Blocks in total" sort counts, for one task; the sort uses it too
export function blockedInTotal(g: Graph): (id: Id) => number;
// task-display.ts
export interface TaskRow { /* as now */ hasNotes: boolean; /** 0 when completed. */ blocks: number }
// row-actions.ts
export type RowAction = 'open' | 'skip' | 'completeForever' | 'delete';
/** In the menu's order, by task detail's rules on who may do what. */
export function rowActions(state: DeviceState, userId: Id, taskId: Id): RowAction[];
// forms/delete-task.ts: to the Trash, held with Undo; what task detail's Delete does now
export function deleteTask(undo: Undo, replica: Replica, taskId: Id): Promise<ReplicaResult>;
// useTaskActions.ts
export function useTaskActions(complete: Pick<ReturnType<typeof useCompleteTask>, 'skip' | 'completeForever'>):
  { run(action: Exclude<RowAction, 'open'>, taskId: Id): Promise<void> };
// TaskRowMenu.vue: props { taskId: Id; title: string; to: RouteLocationRaw }; exposes open(); emits 'leaving' before an
// action that can take the row away. One instance per row draws the ⋮; on phones it draws nothing until open().
```

Use the types `Undo`, `Replica` and the result type by the names `forms/complete-task.ts` imports.

- [ ] **Step 1: Failing unit tests.** `blockedInTotal`: the cases `sorting.test.ts` has for the sort, read directly. Rows: `hasNotes` is false for `''` and `'  \n'`; `blocks` is 2 for "A" before "B" before "C", 0 for a completed "A", and doesn't count a preferred link. `rowActions`: owner of an ordinary task `['open', 'delete']`; of a recurring one `['open', 'skip', 'completeForever', 'delete']`; a completed recurring one has no skip or complete forever; a viewer `['open']`; an editor the same as task detail gives them. `deleteTask`: holds one change with the `taskDeleted` notice, and gives back a refusal.
- [ ] **Step 2: Failing acceptance tests:** all of List view: "Complete from the list", "Delete from a row's menu", "Skip from a row's menu", "A long press opens the menu on phones", "Empty state", "Row details". In Recurring tasks, add the scenario "Complete forever from a row's menu" to the spec and test it.
- [ ] **Step 3: Failing browser tests** in `row-menu.test.ts`:
  - desktop: the ⋮ is named "More for Buy milk"; by keyboard, Enter opens the menu, arrows move, Escape returns focus to the ⋮;
  - after Delete and after Complete forever, focus is on the next row's checkbox, or the one before for the last row. When none is left it is on the empty page's button, or where that has none (deleting the last task of All tasks), on its message;
  - on Upcoming, after the only task of a day goes (completed, deleted or skipped), focus is on the next day's first row, or the last row of the day before;
  - phone (touch): holding a row for 800 ms (in a context with `hasTouch`; the directive fires at 600) opens a sheet named after the task, the address doesn't change, nothing is selected, and a `contextmenu` event on the row is prevented; moving 30 px within the hold opens nothing; a tap on the title still opens the task;
  - in a desktop window too narrow for the ⋮, a right click on the row opens the menu;
  - at 320 px with 1.5 times text, the row's icons and list chip don't overlap the title.
- [ ] **Step 4: Run them.** Expected: fail.
- [ ] **Step 5: Implement.** After the title: a notes icon (`role="img"`, "Has notes") and an arrow icon with the number ("Blocks 4 tasks", plural forms). Labels in the menu are task detail's keys (`task.skipOccurrence`, `task.completeForever`, `task.delete`), and "Open". Long press is `v-touch-hold`, as on the Trash page, and only on phones. The click that ends a hold is swallowed. On phones and narrow windows a `contextmenu` event on the row is prevented and opens the menu, unless the hold already has; rows there have `-webkit-touch-callout: none` and `user-select: none`, as iPhones send no such event. `EmptyState.focus()` falls back to its message, which gets `tabindex="-1"`, and `PresetPage` calls it whenever the last row goes and takes focus with it. On Upcoming each day is a list of its own, which goes with its last task before its focus code runs, so `PresetPage` moves focus then, by `focusAfterRemoval` over the rows of all days. Before building the right click, add it to the menu's rule in `docs/features/views/list-view.md`: "in a desktop window as narrow as a phone, a right click does too". Task detail's menu items call `deleteTask` and keep their own closing and title-saving around it. `TaskListView`'s focus code treats the menu's actions as it does its checkbox (`leaving`).
- [ ] **Step 6: Run** the unit tests, typecheck and lint together, then the new browser files, `complete-task`, `delete-task`, `recurring-tasks`, `task-pages`, `login`, `login-pages` and `presets`. Expected: pass.
- [ ] **Step 7: Commit** — "List rows show notes and what they block, and have a menu".

### Task 3: Which tasks a tree holds, and how they nest

**Files:** Create `packages/domain/src/tree.ts`, `packages/domain/test/tree.test.ts`; Modify `packages/domain/src/{presets,index}.ts`, `packages/domain/test/{filters,advanced-filter}.test.ts` (their calls of `isHiddenHere`), `apps/client/src/display/preset-display.ts` and its test, `apps/client/src/components/CreateTaskDialog.vue`. `index.ts` exports `presets.ts` by name from now on, as it does `filter-group.ts`, so what `tree.ts` shares stays inside the package.

**Interfaces — produces:**

```ts
/** `after`: under each task, what waits on it. `before`: the tree reversed, with what each task waits on. */
export type TreeDirection = 'after' | 'before';
export interface TreeTasks extends Omit<PresetResult, 'tasks'> {
  /** Every task held, in the order each level lists them. `dates` covers them all. */
  tasks: CreatedTask[];
  /** Those outside the filter, held because they connect two that match. */
  connecting: ReadonlySet<Id>;
  /** Upcoming's tasks that are listed by their own deadline. */
  asDeadline: ReadonlySet<Id>;
  /** Tasks in a flagged loop, among those held. */
  inLoop: ReadonlySet<Id>;
  /** Those of `inLoop` that are roots wherever else they are: matching ones, unless Next up applies (rule 2's condition). */
  alwaysRoots: ReadonlySet<Id>;
}
export function treeTasks(input: PresetInput, preset: BasePreset, view: PresetView): TreeTasks;
export interface TreeShape {
  roots: readonly Id[];
  children: ReadonlyMap<Id, readonly Id[]>;
  parents: ReadonlyMap<Id, readonly Id[]>;
}
export function treeShape(held: TreeTasks, direction: TreeDirection): TreeShape;
// Moved here from presets.ts, so the two files don't import each other. `page` decides what counts as hidden; every page but 'tree' is as now
export function isHiddenHere(input: PresetInput, preset: BasePreset, view: PresetView, taskId: Id, page: Page): boolean;
// apps/client preset-display.ts; CreateTaskDialog passes the page of the route
export function hiddenOnPreset(/* as now */, taskId: Id, page: Page): boolean;
```

The rules, from the design:

1. A link counts if it is `hard` and not among a loop's links. `matching` is the preset's tasks that pass its toggles and filters, with `showBlocked` read as true.
2. Next up applies if `view.showBlocked` is false and `view.filterAdvanced` is null (Today stores the first even while the second is on). Then keep of the incomplete `matching` those in `nextUp`, and those reachable from one of them that is itself in `matching`, along counting links between incomplete tasks the user can see. Completed ones stay.
3. `connecting`: incomplete tasks not kept that are both reachable from an incomplete kept task and lead to one, along the same links. Two walks over the graph, not one for each pair.
4. A child goes under a parent when a counting link joins them, both are held, and not (the parent is completed and the child isn't). Each pair once, however many links it has.
5. Roots: tasks with no parent, and `alwaysRoots`.
6. Order: the preset's own order, then `taskSorter(view.sorts)` over all tasks held at once. Upcoming: by day, then as `upcomingTasks` orders within a day, so completed tasks come last in their day, not in the whole tree; connecting tasks last. `roots`, `children` and `parents` all follow it.
7. `hiddenCount`: the preset's tasks that aren't held.

- [ ] **Step 1: Failing unit tests:**
  - held: Today with "Buy paint" before "Paint fence", both due today, holds both; with only "Paint fence" scheduled today it holds neither, and `hiddenCount` is 1 (Review Focus 5); A (matches) before X (doesn't) before B (matches) holds X as connecting, with Next up on and off; X completed isn't held; A completed and shown doesn't pull X in; X in a list the user can't see isn't held; a preferred link connects nothing; a condition for next up in the advanced filter leaves blocked tasks out; Any and All; `showLater` off can leave a later task as connecting;
  - nesting, both directions: "Several prerequisites"; a completed parent with an open child gives two roots after, and the child over the parent before; a completed task under an open one after, and two roots before; two links between one pair nest once;
  - loops: "A" and "B" in a loop are both roots; "P" before "A" too gives "A" under "P" and as a root; with Next up on, "A" only under "P" and "B" isn't held; on Today with an advanced filter that matches all three, "A" is a root again;
  - order: "Sorts order each level"; dependency order; completed last at each level; Upcoming by day, a completed task on an earlier day before an open one on a later day, connecting last;
  - `isHiddenHere`: "Paint fence" under "Buy paint" on Today is hidden on `list` and not on `tree`.
- [ ] **Step 2: Failing property test:** 200 seeded random graphs (loops, both link kinds, completed tasks, half of them matching, Next up on in half): the tasks reachable from the roots are exactly those held, in each direction; no incomplete task has a completed parent; the incomplete tasks held, and their parents, are the same with `showCompleted` on and off.
- [ ] **Step 3: Run them.** Expected: fail.
- [ ] **Step 4: Implement.**
- [ ] **Step 5: Run** the domain tests, `preset-display.test.ts`, typecheck and lint together. Expected: pass.
- [ ] **Step 6: Commit** — "Which tasks a preset's tree holds, and how they nest".

### Task 4: Rows from open places

**Files:** Modify `packages/domain/src/tree.ts`, `packages/domain/test/tree.test.ts`, `packages/domain/src/index.ts`.

**Interfaces — consumes:** `TreeTasks`, `TreeShape`, `openHardPrerequisites`. **Produces:**

```ts
/** The way down to a task: its root first, the task itself last. */
export type TreePlace = readonly Id[];
export interface OpenBranches { places: readonly TreePlace[]; /** The setting: open anywhere is open everywhere. */ everywhere: boolean }
export interface TreeRow {
  taskId: Id;
  place: TreePlace;
  state: 'leaf' | 'folded' | 'open';
  /** While folded: how many different tasks are anywhere inside. Otherwise 0. */
  inside: number;
  /** For the badge: its open required prerequisites, if the tree shows none of them; otherwise 0. */
  openPrerequisites: number;
  /** The other tasks it is directly under, in the tree's order. */
  elsewhere: readonly Id[];
  /** It is here under a task, and is also a root. */
  alsoRoot: boolean;
}
export const MAX_TREE_ROWS = 5000;
export const MAX_OPEN_PLACES = 500;
/** `limited`: branches that should be open are folded, as the rows from open branches reached `maxRows`. Roots don't count. */
export function treeRows(held: TreeTasks, shape: TreeShape, open: OpenBranches, maxRows?: number): { rows: TreeRow[]; limited: boolean };
export function openPlace(places: readonly TreePlace[], place: TreePlace): TreePlace[];
export function foldPlace(shape: TreeShape, open: OpenBranches, place: TreePlace): TreePlace[];
/** Each place cut to what follows its last task not in `known`; those with nothing left go, and so do repeats. At most MAX_OPEN_PLACES, newest first. */
export function trimPlaces(places: readonly TreePlace[], known: ReadonlySet<Id>): TreePlace[];
```

How a stored place is read (one function, which rows and `foldPlace` both use):

```ts
// The longest end of the place in which each task is still directly above the next.
let start = place.length - 1;
while (start > 0 && shape.children.get(place[start - 1])?.includes(place[start])) start--;
const rest = place.slice(start);
```

- `everywhere`: a row is open if some stored place ends in its task.
- Otherwise, if `rest[0]` is a root, it opens the row whose place is exactly `rest`.
- Otherwise it opens every row whose place ends with `rest`.

`foldPlace` removes every stored place that opens that row. `openPlace` puts the place first, once. Rows are built depth first; a branch that would pass `maxRows` stays folded whole. Work each task's `inside` out once per call.

- [ ] **Step 1: Failing unit tests:** "Expand a task", "Reverse the tree", "Expanding a repeated task expands only that place by default" and "Expanding a repeated task everywhere" as unit cases; and
  - `inside`: "A" before "B" and "C", both before "D", is 3 folded; connecting tasks count;
  - the badge: "B" alone in the preset, after "A", has 1; under a shown "A" it has 0; with "A" shown and "X" not, 0; a leaf when reversed that waits on a task outside has 1; a loop's tasks have 0, as they have their own badge;
  - `elsewhere` for "C" under "A" and "B"; "D", only under "C", has none though it has two places;
  - reading places: `[A, B]` with "A" completed opens root "B", with completed tasks hidden and shown, and `[A, B]` again once "A" is incomplete (Review Focus 1); `[B]` once "P" before "B" is added: "B" is open under "P" if "P" is open, and as soon as it is opened if not (Review Focus 2); `[P, A]` opens root "A" in a preset without "P"; `[A, C]` doesn't open "C" under "B" while "A" is above "C";
  - folding: what was open inside is still open when unfolded; with `everywhere`, folding one closes all; folding a row opened through an outdated place closes it;
  - `trimPlaces`: `[A, B]` with "A" unknown becomes `[B]`; `[A, B]` with "B" unknown goes; the limit.
- [ ] **Step 2: Failing tests of the limits:** 20 diamonds in a row, all open everywhere, gives at most `MAX_TREE_ROWS` rows plus roots, `limited` true, in under 500 ms (Review Focus 3); 6,000 unlinked tasks give 6,000 rows, not limited. 2,000 tasks and 3,000 links with 500 rows open: `treeTasks`, `treeShape` and `treeRows` together in under 500 ms (report the real time, meant to be well under 100 ms).
- [ ] **Step 3: Run them.** Expected: fail.
- [ ] **Step 4: Implement.**
- [ ] **Step 5: Run** the domain tests, typecheck and lint together. Expected: pass.
- [ ] **Step 6: Commit** — "The rows of a tree's open branches".

### Task 5: What the device remembers, and the setting

**Files:** Create `packages/app-core/src/page-memory.ts`, `packages/app-core/test/page-memory.test.ts`; Modify `packages/app-core/src/{app-controller,index}.ts`, `packages/app-core/test/app-controller.test.ts`, `packages/domain/src/settings.ts` and `settings.test.ts`, `apps/client/src/components/settings/TasksSettings.vue`, `en-US.json`, `apps/client/e2e/settings.test.ts`, `docs/features/app/personalization.md`.

**Interfaces — produces:**

```ts
// settings.ts: default false; a device can override it
export interface Settings { /* as now */ expandEverywhere: boolean }
// page-memory.ts; KeyValue keys 'tree.open.after', 'tree.open.before', 'tree.reversed', 'hints.dismissed'
export interface PageMemoryView {
  open: Readonly<Record<TreeDirection, readonly TreePlace[]>>;
  reversed: boolean;
  dismissedHints: readonly Page[];
}
// AppController
pageMemory(): PageMemoryView;
/** `change` gets the places as they are by then. Shown at once, then stored, trimmed to the tasks on the device, those in the Trash included, as a task can come back. */
changeOpenPlaces(direction: TreeDirection, change: (places: readonly TreePlace[]) => TreePlace[]): Promise<void>;
setTreeReversed(reversed: boolean): Promise<void>;
dismissHint(page: Page): Promise<void>;
```

Follow `RecentItems` for loading, resetting, generations and ordered writes, with one difference: a change shows before it is stored, so folding never waits for storage. A failed write is logged and what is shown stays.

- [ ] **Step 1: Failing unit tests:** what is stored comes back after a restart, each direction on its own; anything malformed in storage reads as nothing remembered (a string, a list of numbers, 600 places read as 500); two changes in one turn both count; logging out clears all four, and a write from the earlier session doesn't land in the next; each change notifies once; a branch under a trashed task is still open after another branch is folded and the task restored, and one under a task whose list was unshared stays open as a root. `expandEverywhere`: default false, a boolean only, overridable on a device.
- [ ] **Step 2: Failing browser test** in `settings.test.ts`: the setting "Expand repeated tasks everywhere" under Tasks, on the account and on this device.
- [ ] **Step 3: Run them.** Expected: fail.
- [ ] **Step 4: Implement.** Note under the setting: "In Tree, a task that comes after several others is listed under each. Expanding or folding it in one place does it in all of them."
- [ ] **Step 5: Run** both packages' tests, typecheck and lint together, then `settings.test.ts`. Expected: pass.
- [ ] **Step 6: Commit** — "The device remembers a tree's open branches and direction".

### Task 6: The Tree page

**Files:** Create `display/tree-display.ts` and its test, `composables/useDrawnRows.ts`, `components/{TaskTreeView,TreeRow,PageHint}.vue`, `e2e/tree-view.acceptance.test.ts`, `e2e/tree.test.ts`; Modify `pages/PresetPage.vue`, `shell/{navigation,placeholders,commands}.ts` and their tests, `display/preset-display.ts` and its test, `e2e/{fixtures,filtering-and-sorting.acceptance.test}.ts`, `en-US.json`, `scenario-scope.json`.

**Interfaces — consumes:** Tasks 2 to 5. **Produces:**

```ts
// navigation.ts
export type PresetContent = { kind: 'preset'; preset: PresetId; page: 'list' | 'tree' } | /* the rest as now */;
// tree-display.ts
export interface TreeRowView {
  /** Its place, joined with '/'. */
  key: string;
  task: TaskRow;
  row: TreeRow;
  dimmed: boolean;
  inLoop: boolean;
  /** The tasks of `row.elsewhere`, for "also under Fix gate latch +1". */
  elsewhere: { id: Id; title: string }[];
  /** The task directly above it here; null for a root. */
  under: { id: Id; title: string } | null;
}
/** What Quasar's tree is given. A folded row with something inside has one stand-in child, so it gets an arrow. */
export interface TreeNode { key: string; children?: TreeNode[] }
export interface TreePageView extends Omit<PresetPageView, 'rows' | 'days'> {
  rows: ReadonlyMap<string, TreeRowView>;
  nodes: TreeNode[];
  expanded: string[];
  limited: boolean;
  /** There are tasks, and none is under another. */
  nothingNested: boolean;
  /** What `focusAfterChange` reads: the rows in order, and what is directly above each task held. */
  order: readonly RowPosition[];
  parents: TreeShape['parents'];
}
export function treePageView(state: DeviceState, me: Me, settings: Settings, preset: PresetId, ctx: ViewContext,
  tree: { direction: TreeDirection; places: readonly TreePlace[] }): TreePageView;
export interface RowPosition { key: string; taskId: Id }
/**
 * The row that is the same place after a change: the same key, or else the same task's row whose place ends most like it
 * did ("P/A/B" for "A/B"), the first of equals. Null if the task has no row.
 */
export function samePlace(after: readonly RowPosition[], key: string): string | null;
/**
 * Where focus goes when the rows change under it, the first of these that has a row: the same key; `samePlace` among
 * the rows that are new, as in `rowToHold`, so that focus and the page follow the same row; `samePlace` among all; if
 * the task is held but folded away, the nearest task above it; then each row that came after it, by key or its task's
 * first row; then each before it, nearest first. Null when no row is left.
 */
export function focusAfterChange(before: readonly RowPosition[], after: Pick<TreePageView, 'order' | 'parents'>, focused: string): string | null;
/** A row on screen, and how far its top is from the window's. */
export interface PlacedRow { key: string; top: number }
/**
 * The row the page holds on to when rows change: its key after the change, with the top it had. Two runs are compared,
 * each the longest still in the same order, side by side or not: of the rows on screen whose key is still there, and of
 * those whose key is gone but which have a `samePlace` among the rows that are new. Only the new ones are searched: a
 * row that was there before is a copy elsewhere, even if its place ends more alike. It is the first row of the longer
 * run, the kept keys' if equal; of equal runs of one kind, the one that starts highest on screen. If both are empty, the same with `samePlace` among all rows. Null when none is left.
 */
export function rowToHold(before: readonly RowPosition[], onScreen: readonly PlacedRow[], after: readonly RowPosition[]): PlacedRow | null;
```

- [ ] **Step 1: Failing unit tests:** nodes, stand-ins and `expanded` for the wireframe's example; keys are unique for a repeated task; the list chip shows when the tasks held span lists, connecting ones included; `nothingNested`; the empty view for Review Focus 5 is `filtered` with its count; loading and not found as on List; `focusAfterChange`, before → after with the focused key first (`A/B` is "B" under "A"):
  - `A`: `A, A/B` → `B` gives `B`; `A, A/B, Z` → `B, Z` gives `B`; `Y, A, A/B` → `Y, B` gives `B`;
  - `A/B`: `A, A/B` → `B` gives `B`; with "P" now above "A" and folded, `A, A/B, Z` → `P, Z` gives `P`;
  - the last row gone gives the one before; no rows give null; a repeated task with one parent completed gives its other place;
  - `X/P`: `Y, Y/P, X, X/P` → `Y, Y/P, Z, Z/P` gives `Z/P`.

  `samePlace`: `A/C, B, B/C` → `A, A/C, P, P/B, P/B/C` gives `P/B/C` for `B/C`, and null for a task with no row.

  `rowToHold`, on screen → after:
  - the top row moved to the end: `X, Y, Z` → `Y, Z, X` gives `Y`, with the top `Y` had;
  - the top row's place gone, with a copy far above: `A/C, Y, Z` → `B, B/C, …, Y, Z` gives `Y`; the same with the copy far below;
  - every key changed: `A, A/B` → `P, P/A, P/A/B` gives `P/A`;
  - most keys changed, and a branch added after them: `A, A/B, A/C, Z` → `P, P/A, P/A/B, P/A/C, P/Q, …, Z` gives `P/A`, not `Z`;
  - a repeated branch longer than the rows kept: `Q/A`, its 8 children, `R, S, T`, with `P/A` and its children far above → the same without `Q/A` and its children gives `R`;
  - a branch moved to another task in one change: `P/A`, its 8 children, `R, S, T` → `Q`, `Q/A` and its children, 60 rows more under `Q`, `R, S, T` gives `Q/A`;
  - the same when a copy stays far above: `X/P` and its children become `Z/P` and its children, 60 rows more under `Z`, while `Y/P` and its children stay, gives `Z/P`;
  - a loop's task that is both a root and under another: `L/A`, its 8 children, `R, S, T`, with `A` and its children far above → the same without `L/A` and its children gives `R`;
  - equal runs give the kept key; only a copy left gives the copy; nothing left gives null.

  And the row's name with every part in it, "Repeats" and "Ideally after …" included (`aria-label` replaces what is in the row).
- [ ] **Step 2: Failing routing tests:** `presetContent('today', 'tree')` is a preset; no placeholder and no `PLACEHOLDER_PAGES` entry for `tree`.
- [ ] **Step 3: Failing acceptance tests:** every scenario of Tree view, except "Reverse the tree" and "Reversing is remembered" (Task 7); and "Presets work on every page" in Filtering and sorting. The loop's second link goes straight to the server with a new fixture, `linkOnServer(page, prerequisiteId, postrequisiteId)`, made as `trashOnServer` is: the server takes what a second device would have sent, loops included. Both tasks must be there first (`untilOnServer`), as new ones are held for Undo.
- [ ] **Step 4: Failing browser tests** in `tree.test.ts`, on desktop and phone unless said:
  - keyboard (desktop): Tab reaches one row; Down, Up, Home, End, Right, Left; Space folds and unfolds; Enter opens the task, and closing it returns focus to the row; Tab from a row goes to its checkbox, title, "also under" and ⋮, then out of the tree;
  - ticking a root with an open branch: the branch is at the top level, open, focus is on a row, and Undo restores it (Review Focus 1);
  - while a row deep in a scrolled tree has focus, `linkOnServer` puts its root under "P", an open root with another child, directly before it so the branch hardly moves, and `trashOnServer` trashes another task above the screen: focus, the rows on screen (within a row's height) and open branches stay (Review Focus 2). The same with "P" folded: focus goes to "P", and unfolding it shows the branch still open;
  - pressing a title, "also under" or ⋮, and a long press, leave the branch as it was, and Ctrl+click on a title opens a new tab; pressing the rest of the row folds it;
  - a root ticked while completed tasks show, and a title renamed elsewhere on a tree sorted by title: the row moves, and the control in it that had focus still has it, without the other rows on screen moving by more than a row's height. With 200 tasks on the page and the row, with no open branch, going to the far end, it is no longer drawn: the other rows stay as before, focus is on the `[role="tree"]` element, and Up goes to the row before it in its new place;
  - a row's name, exactly: "Paint fence, waiting, 4 after, Deadline Fri, Jan 9, 2099, House, also under Fix gate latch";
  - Show them puts focus on the first row, and Dismiss on the tree's current row;
  - a blocked task's checkbox opens the warning, as on List;
  - "also under" opens the list of places, with "(here)" on this one, and Escape returns focus;
  - a tree wider than the screen scrolls sideways inside itself, and the page doesn't; no title is cut off;
  - the menu from Task 2, by ⋮ and by long press;
  - `End`, and Down held for 100 rows, leave focus on a row that is on screen; focus on a row's checkbox, the page scrolled away and back, is on that checkbox again; from far away, Down goes to the row after it;
  - scrolled 3,000 px without a pause, some row is on screen in every frame;
  - rows are at least 24 px tall, 44 px on phones; the tree's roles and expanded states are right in an accessibility snapshot, and so is a row's level (from `aria-level`) and the tree's own name; in both themes `lowestContrast` of a dimmed title is at least 4.5; a viewer's row has the circle and no checkbox.
- [ ] **Step 5: Run them.** Expected: fail.
- [ ] **Step 6: Implement.**
  - `PresetPage` shows `TaskTreeView` for `tree`, with its own empty states, headings and errors as now.
  - `QTree`: `node-key="key"`, controlled `expanded`, `dense`, `no-transition`, and `virtual-scroll` as under "Only the rows on screen" below. `update:expanded` only tells which key was pressed; the change goes through `changeOpenPlaces` with `openPlace` or `foldPlace`.
  - Enter is caught in the capture phase on the tree's element, before Quasar folds the row, when the row itself has focus.
  - Every control in a row stops its click (`@click.stop`), as Quasar folds the row on any click that reaches it.
  - Quasar draws the `treeitem` and gives no way to name it, so `TreeRow` sets `aria-label` on its closest `[role="treeitem"]` when mounted and when the name changes. The name is worked out in `tree-display.ts`. `TaskTreeView` names the `[role="tree"]` element the same way, with the page's title, as it can hold focus itself.
  - Focus: after each change of rows, a focused row that is still there but was moved gets focus back on the same element, checkbox and all, as `keepFocus` does in `TaskListView`. If it has gone, `focusAfterChange` says which row gets it. Both with `preventScroll`, and if that row isn't drawn, the page doesn't scroll to it: the `[role="tree"]` element gets focus, with the row remembered, as below.
  - The rows on screen stay put when rows above change, as below.
  - Controls in a row have `tabindex="-1"` unless the row holds the tree's Tab stop, which `focusin` tells.
  - The circle: `radio_button_unchecked` in green for next up, a dashed circle in grey otherwise (an icon already in the app's icon set, or a small SVG in the repository), `check_circle` when done. The row's name, comma-separated: title, "next up", "waiting" or "completed", the count, the badges, the dates, "Repeats", "Ideally after …", the list, "outside the filter", where else it is.
  - The dates reuse `rowDateLines`; "ideally after" reuses `IdealAfterHint`; the badges reuse `TaskBadges`.
  - The limit's line above the tree has `role="status"`: "Too many branches are open to show them all. Fold some to see the rest."
  - `PageHint`: "None of these tasks wait on each other. Link tasks in a task's detail, and they branch here.", with Dismiss.

  **Only the rows on screen** (Task 1's trial: 3,000 rows, 1280×720 and 390×844 with a tab bar, Chromium). `virtual-scroll` is on, with the code below in `useDrawnRows.ts`. Besides Quasar's documented props and `scrollTo`, it depends on three things in its page: the `[role="tree"]` and `[role="treeitem"]` elements, and the class `q-tree__node-header`. The trial's page, `TrialTreePage.vue`, with its scripts and logs, is in `.superpowers/sdd/2026-12-31-plan-12-list-and-tree/trial/` on the machine it ran on.

  - **Props:** `virtual-scroll-target="body"`, `virtual-scroll-item-size` the height of a one-line row (30, 44 on phones), `virtual-scroll-sticky-size-start` the header's height and `-end` the tab bar's. Leave the slice ratios at 1, which draws the fewest rows at a time: more only made the longest frames longer.
  - **CSS:** without it, titles are cut off. The elbows need none: they met at every join, between rows of different heights too.

    ```css
    .wrap { overflow-x: auto; overflow-anchor: none; } /* around the tree; the last so that only our code moves the page */
    .tree { width: max-content; min-width: 100%; }
    .tree :deep(.q-tree__node-header) { flex: 1 0 auto; min-width: max-content; scroll-margin: /* header */ 51px 0 8px /* plus the tab bar */; }
    ```
  - **Sideways:** the tree is as wide as its widest drawn row, so the position slipped as wide rows went. A `ResizeObserver` on the tree keeps the widest width seen, N, and sets `min-width: max(100%, Npx)`. Start again from nothing when the preset or direction changes.
  - **`TreeRow`** puts its key in `data-key`, a name in `data-control` on each control (to give focus back to the same one), and emits `drawn` with its key when it mounts.
  - **"On screen"** below is between the header and the tab bar.
  - **`keepInPlace(key, top)`** is what holds rows still. It notes `{ key, top }` as `placing`, calls the tree's `scrollTo(key, 'start-force')`, then in a `requestAnimationFrame` asked for after that call scrolls the window by how far the row is from `top`, and clears `placing`. All of it is done before the next frame shows. A later call replaces an earlier one.
  - **When rows change:** a `flush: 'pre'` watcher notes the key and top of each row on screen, with `placing` first if it is set. After `nextTick`, focus is given back first (Quasar hands it to its `[role="tree"]` element only if it is in a row by then), and then `keepInPlace` gets what `rowToHold` says. Not at the very top of the page, so that new first rows show. Rows then moved 0 px when rows were added, removed or folded above, or every key changed. When one of them with nothing open under it went to the end of its branch or of the tree, the others moved by at most its height. One whose open branch fills most of the screen takes the page with it, which is right: most of what was on screen stays put. On Quasar's own, new keys moved the rows by 103 px (143 on phones), and 60 rows added above took them off the screen.
  - **While scrolling:** Quasar draws rows only once scrolling pauses for 35 ms, so a quick fling on a phone showed an empty screen for over a second. On each `scroll` of the window, unless `placing` is set, if the drawn rows end less than ¾ of a screen past the edge being scrolled to, and more exist, call `keepInPlace` with the last row wholly on screen (the first, when going up) and the top it has. Skip one `scroll` whenever the first and last drawn rows aren't those of the last time (`keepInPlace` updates them when it ends): Quasar has just drawn others, and the page may be out of place until the next frame. Then no frame was empty, nothing jumped, and flings went as far as without it (within 3%), one at a time or three in a row, and single ones with the processor slowed to a quarter too. Dragging the scrollbar far still shows nothing until the drag pauses.
  - **Focus that scrolls away:** Quasar moves it to its `[role="tree"]` element. `focusin` remembers the row's key and control. When that row is drawn again and the `[role="tree"]` element has focus, the control gets it back, with `preventScroll`. After a change of rows that leaves focus on `body` and the row not drawn, focus the `[role="tree"]` element, and the same follows.
  - **Focus can be taken straight back,** as Quasar's own listener is still there just after rows change. If `focus()` didn't hold, try again in a `setTimeout`, up to 5 times, while it's still the row wanted.
  - **Moving by keyboard** is ours, in the capture phase, from the remembered row: Down, Up, Home, End, Left on a folded row or a leaf to the task above, and Right on an open row to the first one inside. Left on an open row and Right on a folded one only fold and unfold, and stay Quasar's. `focusRow(key)` focuses the row, here without `preventScroll`, so that it comes on screen. If it isn't drawn, it focuses the `[role="tree"]` element and calls `scrollTo(key)`, and the row takes focus the same way when it is drawn. 120 ms after the last key, if focus isn't on a row, it does so again. Left to Quasar, `End` and a held Down ended with no row focused. With this, 200 presses moved 200 rows. While the `[role="tree"]` element has focus, Tab, Enter and Space, and a Left or Right that moves nowhere, first bring the remembered row back; Shift+Tab leaves the tree.
  - **Speed,** press to next frame, folding or unfolding 1,000 of 5,000 rows: under 110 ms. Rows here will hold more than the trial's, so measure it again.

- [ ] **Step 7: Run** the unit tests, typecheck and lint together, then the new browser files, `presets`, `quick-filters`, `search` and `shell`. Expected: pass.
- [ ] **Step 8: Commit** — "The Tree page".

### Task 7: Reverse

**Files:** Modify `components/shell/AppHeader.vue`, `pages/PresetPage.vue`, `en-US.json`, `e2e/{tree-view.acceptance,tree,shell}.test.ts`, `scenario-scope.json`.

**Interfaces — consumes:** `pageMemory().reversed`, `setTreeReversed`.

- [ ] **Step 1: Failing acceptance tests:** "Reverse the tree" and "Reversing is remembered".
- [ ] **Step 2: Failing browser tests:** the button is only on Tree; it has `aria-pressed`; on phones and at 700 px wide it is a `menuitemcheckbox` "Reverse tree" in ⋯; folded counts read "4 before"; each direction keeps its own open branches; a reload keeps the direction; focus stays on the button. In `shell.test.ts`, the header keeps to one line at each width it checks, on Tree too, with its longest text.
- [ ] **Step 3: Run them.** Expected: fail.
- [ ] **Step 4: Implement.** The label shows where Sort's does (`compact`), otherwise an icon with a tooltip.
- [ ] **Step 5: Run** typecheck and lint together, then the three files. Expected: pass.
- [ ] **Step 6: Commit** — "The tree can be reversed".

### Task 8: Docs, screens, Android and full suites

- [ ] **Step 1: Docs:** List view and Tree view are Implemented; Recurring tasks says rows have the menu; the "still to come" notes that name plan 12 in Filtering and sorting and Delete a task; plan 12 done in the build order; Open items: the Now line, "Notes for plan 12" removed, the follow-ups this settles (Delete from a row; "A filter hides it here." on Tree), and "Follow-ups from plan 12" with what reviews deferred. README: the Tree page is there, and a picture of it, desktop, from `readme-screenshots.ts` (`pnpm screenshots`).
- [ ] **Step 2: Screens:** List and Tree, both directions, folded and open, with a dimmed task, a repeated task, the limit's line and the hint, on desktop and phone, dark and light, against the wireframe; fix differences. Show the user the pictures.
- [ ] **Step 3: Android emulator** (see [Building the apps](../../building-the-apps.md)): the long press on List and Tree opens only the menu (Review Focus 4); a tree of 500 open rows scrolls both ways without sticking, and quick flings neither show an empty screen nor are cut short; Back closes the sheet.
- [ ] **Step 4: Full suites:** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm check:audit` and `pnpm check:licences` together; then `pnpm test:e2e`; then `pnpm test:electron`; then `pnpm check:scenarios`. Expected: all pass.
- [ ] **Step 5: Commit** — "Plan 12: docs".
