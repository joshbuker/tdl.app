# Plan 6: Task history — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Task detail's Activity shows every change to a task, from what to what, by whom, when and (to its author) on which device, marking overridden and duplicated changes; and the build gets faster test runs, measured.

**Architecture:** Every operation carries its user action's ID, and every edit names the operation it replaced. Pure functions in `packages/sync` work out conflict flags from that. A framework-independent module in the client turns a task's operations into display entries, which one Vue component draws. The server only stores the new fields, and also starts applying task moves newest-wins.

**Tech Stack:** TypeScript, Vue 3 + Quasar 2 (Vite), Fastify + Postgres (Drizzle), SQLite on devices, Vitest, Playwright, pnpm, `Temporal`; new: `diff` 9.0.0.

**Spec:** [Plan 6 design](../specs/2026-12-27-plan-6-task-history-design.md) (approved 2026-12-27); behaviour from [Task history](../../features/tasks/task-history.md) and [Offline use](../../features/app/offline.md); decisions [Custom sync](../../design-decisions/custom-sync.md), [Comparing notes with jsdiff](../../design-decisions/notes-diff.md); [wireframe](../specs/wireframes/2026-12-27-activity.html).

## Global Constraints

- **Commands:** when `IN_NIX_SHELL` is set (it is in this session), run `pnpm …` directly, never through `nix-shell --run`, which costs about 6 s each time. Otherwise use `nix-shell --run '<command>'`. Install nothing globally.
- **Tests per task:** run the test files for what the task touched, plus `pnpm typecheck` and `pnpm lint` once before committing. Tasks 2 and 3 also run `pnpm test apps/server`, which includes the conformance tests. Full suites run in Task 9.
- **Run independent checks at the same time** in one call (typecheck, lint, unit tests). Run browser tests on their own: they are sensitive to load.
- The protocol changes freely until v1: no `PROTOCOL_VERSION` bump. Development databases and devices are reset, so new columns are `NOT NULL` without a backfill, and stored operations without the new fields needn't load.
- The server never uses `action` or `replaces` to accept, refuse or merge.
- When the app can't tell whether a change lost, it shows no flag.
- Nothing reveals that a task or list exists to someone who can't see it: no title, no "hidden" placeholder for a task. A device is named only on the user's own entries.
- Domain and sync code return codes, IDs and structured values, never English. Every user-visible string is a key in `apps/client/src/i18n/en-US.json`, and `keys.test.ts` keeps passing.
- Business logic goes in `packages/*` or `apps/client/src/{display,forms,shell}/*.ts` with unit tests, never in `.vue` files. Client code never touches `Temporal` at module load.
- WCAG 2.2 AA: targets at least 24 px, 4.5:1 text contrast, nothing told by colour alone. Quasar components, styled as [Visual style](../../design-decisions/visual-style.md) allows.
- Acceptance tests: `describe` title is the spec's title, test name is the scenario's title, only scenarios go in `*.acceptance.test.ts`. Add each scenario to `scenario-scope.json` in the task whose test covers it.
- `diff` is imported only in `apps/client/src/display/notes-diff.ts`.
- Electron tests run only through `pnpm test:electron`. Commits name their files (`git add <paths>`), never `git add -A`.

## Review Focus

1. **Overlapping saves of the same typing:** a second notes save made before the first finished storing must replace the first, not the version both started from, or the user's own text is flagged Overridden. Test in Task 2.
2. **A refused edit in the middle of a chain** (offline edits, access lost, some refused): nothing before it is flagged. Test in Task 4.
3. **A long history:** 2,000 operations on one task become entries in under 100 ms. Test in Task 6.
4. **A change made just before midnight, or in another time zone,** sits under the right day in the account's zone. Test in Task 6.
5. **Notes with whitespace-only changes, no old text, or 100,000 characters:** opening shows something true and never freezes. Test in Task 8.

---

## File structure

| File | Responsibility |
| --- | --- |
| `apps/client/tools/build-if-changed.ts` (new) | Builds the web app for browser tests only when its inputs changed |
| `apps/server/test/conformance/` | Seeds and Catch-up split into files that run in parallel |
| `packages/sync/src/operations.ts`, `hlc.ts`, `replica.ts`, `state.ts`, `index.ts` | `action`, `replaces`, `basedOn`, `writer`, the device in a clock value, richer `HistoryEntry` |
| `packages/sync/src/conflicts.ts` (new) | `flagsOf`: overridden and duplicated changes |
| `apps/server/src/db/schema.ts`, `drizzle/`, `sync/apply.ts`, `routes/sync-pull.ts` | The `action` column, moves newest-wins |
| `apps/client/src/forms/edit-base.ts` (new), `forms/title-edit.ts`, `forms/date-edit.ts` and the editors using them | What an editor started from |
| `packages/domain/src/settings.ts`, `packages/app-core/src/platform.ts`, `app-controller.ts` | Device names, the Show changes setting |
| `apps/client/src/display/activity/` (new): `entries.ts`, `lines.ts`, `days.ts` | Operations to entries; their words; grouping by day |
| `apps/client/src/display/notes-diff.ts` (new) | The only user of `diff` |
| `apps/client/src/components/TaskActivity.vue`, `ActivityEntry.vue`, `NotesChange.vue` (new; `TaskHistory.vue` goes) | The section |
| `apps/client/e2e/task-history.acceptance.test.ts` (new) | Acceptance tests |

---

### Task 1: Faster test runs

**Files:**
- Create: `apps/client/tools/build-if-changed.ts`, its test beside it, `apps/server/test/conformance/seeds.ts` and `seeds-{1,2,3,4}.test.ts`, `catch-up.test.ts`
- Modify: `package.json` (`test:e2e`), `apps/client/vitest.config.ts` and both lint scripts in `apps/client/package.json` (neither covers `tools/` yet), `.github/workflows/ci.yml` only if needed, `apps/server/test/conformance/conformance.test.ts`, `docs/design-decisions/test-driven-development.md`, `docs/design-decisions/nix-dev-shell.md`

**Interfaces:**
- Produces: `inputsHash(root: string, env: Record<string, string | undefined>): string` and a CLI that builds when the hash differs from the one stored beside `dist/spa`. `conformanceSeeds(seeds: number[]): void` registers the three seeded tests.

- [ ] **Step 1: Record the times now:** `pnpm test apps/server/test/conformance`, `pnpm test`, and `pnpm test:e2e e2e/shell.test.ts` twice in a row. Write them in the task report.
- [ ] **Step 2: Failing tests** for `inputsHash`: the same tree gives the same hash; changing a file's content under `apps/client/src`, `apps/client/public` or a `packages/*/src` the client uses changes it, as do `pnpm-lock.yaml`, `quasar.config.ts`, `index.html` and any `TDL_*` variable; changing `e2e/`, `dist/`, a test file or a doc doesn't. An added, untracked source file counts.
- [ ] **Step 3: Implement** it. Hash file contents, not times. A failed build leaves no stored hash; a missing `dist/spa/index.html` always builds. CI has no stored hash, so it always builds. Point `test:e2e` at it, keeping the extra arguments going to Playwright.
- [ ] **Step 4: Split the conformance file:** the 20 seeds in four files of five, each with its own server, still 200 steps, 2 users, 2 devices each; Catch-up in its own file; the rest stays. No seed, step or assertion is dropped: the same 60 seeded test names appear.
- [ ] **Step 5: Find where Catch-up's 30 s goes** (`node --cpu-prof`, or timers). Expected suspect: `Replica` rebuilds its whole state on each edit. Fix it here only if the fix is local and under about 50 lines with its own test; otherwise write the finding and options into `docs/open-items.md`. Don't shrink the test.
- [ ] **Step 6: Repeat Step 1's timings**, and note them beside the first. Update the two records: `nix-shell` only when not already inside, and what `test:e2e` now does.
- [ ] **Step 7: Commit** — "Faster test runs: build for browser tests only when needed, conformance in parallel".

### Task 2: Actions and what each edit replaced

**Files:**
- Modify: `packages/sync/src/{operations,hlc,replica,state,index}.ts`, `apps/server/src/db/schema.ts` and a new `drizzle/` migration, `apps/server/src/sync/apply.ts`, `apps/server/src/routes/sync-pull.ts`, `apps/server/src/{auth,routes/grants,routes/invitations}.ts`, `docs/superpowers/specs/2026-11-11-sync-protocol-design.md`
- Test: `packages/sync/test/{operations,replica,state,hlc}.test.ts`, `packages/sync/test/ops.ts`, `apps/server/test/{push,pull}.test.ts`, every helper that builds operations by hand (`grep -rln "content: {" packages apps --include=*.ts`)

**Interfaces:**
- Produces, from `@tdl/sync`:

```ts
// Operation and feed operations gain `action: Id` (required).
// ContentChange: { field: string; value: JsonValue; replaces: Id | null }
// moveTask, trash and restore metadata gain `replaces: Id | null`.
export function deviceOf(hlc: string): string; // the node ID after the second colon
export interface EditOptions {
  action?: ActionId;
  /** Per field, the operation whose value the editor started from (null: nothing had set it). Fields left out use the current one. */
  basedOn?: Readonly<Record<string, Id | null>>;
}
/** What a chain of edits is about: a content field, a task's list, or the Trash. */
export type ChainKey = string; // `${type}:${id}:${field}`, with '@list' and '@trash' for metadata
export function chainOf(op: Operation): ChainKey | null;
// Replica
writer(record: RecordRef, field: string): Id | null; // the operation that gave the field its current value
// HistoryEntry gains `action: Id` and `replaces: Id | null | undefined` (undefined: not part of a chain)
```

- The server's `operations` table gains `action uuid not null`. `writeServerOps` takes `Omit<Operation, 'hlc' | 'action'>[]` and gives one call's operations one action.

- [ ] **Step 1: Failing tests** in `packages/sync`:
  - The schema refuses an operation without `action`, content without `replaces`, and a `moveTask`, `trash` or `restore` without it; it accepts null.
  - A first `setTaskField('title')` after `createTask` replaces the creation's title operation; notes never set gives null; each following edit replaces the one before, whether that one is confirmed, pending, held or still being stored (two calls without awaiting the first).
  - `writer` picks the highest clock, not the latest arrival.
  - A first move has `replaces: null`, the next names the first; `trash` then `restore` name each other in turn; a list's and a task's chains are separate.
  - `basedOn: { notes: A }` with someone else's B arrived since: the edit replaces A. **Review Focus 1:** a second edit with the same `basedOn`, made before the first is stored, replaces the first.
  - One action's edits share its ID after they're pushed; edits without an action each get their own; `completeOccurrence`, `restoreList` and other calls writing several operations use one.
  - Folding a duplicate link: re-issued `kind` and `reason` keep their action; the first of each field has `replaces: null`; a later edit of the same field, already pending or held during the fold, names the re-issued ID.
  - Undo: an edit made right after `undoHeld`, before it finishes, doesn't name an operation being undone.
- [ ] **Step 2: Implement.** Keep the fold's old-to-new ID map on the replica, like `folded`: held link edits are folded by a later `foldLink` call. `basedOn` rule: start from the given operation and follow edits made by this device (`deviceOf`) that replaced it, one after another, to the last; that one is replaced. Resolve it synchronously, before anything is awaited. A folded operation whose `replaces` isn't in the fold's map and isn't null keeps it (it then counts as unknown). `emit` stamps `action`.
- [ ] **Step 3: Server:** column, `pnpm --filter @tdl/server drizzle-kit generate` for the migration, store on push, return on pull. Tests: a pushed operation comes back from another device's pull with the same `action` and `replaces`; a push without them is refused `invalid` in place, without failing the others; sign-up's Inbox operations share an action.
- [ ] **Step 4: Update the helpers.** `ops.ts` builders default to a fresh action and `replaces: null`, with an optional last argument to set them. The browser fixtures' raw pushes do the same. Two that typecheck won't catch: `insertSettingOp` in `apps/server/test/e2e-server.ts` writes untyped JSON, and without `replaces` that user's pulls fail; `e2e/delete-task.test.ts` expects exactly `{ field, value }`.
- [ ] **Step 5: Run** `pnpm test packages apps/server apps/client`, typecheck and lint, then `pnpm test:e2e e2e/time-zone.acceptance.test.ts e2e/delete-task.test.ts e2e/search.test.ts`, then update the sync protocol design's operation format. **Commit** — "Operations carry their action and what each edit replaced".

### Task 3: The newest move wins on the server

**Files:**
- Modify: `apps/server/src/db/schema.ts`, a new migration, `apps/server/src/sync/apply.ts`, `docs/features/app/offline.md`, `scenario-scope.json`
- Test: `apps/server/test/push.test.ts`, `apps/server/test/acceptance/offline.acceptance.test.ts`, `apps/server/test/purge.test.ts` (it inserts tasks)

**Interfaces:**
- `tasks` gains `list_hlc text not null`: the clock of the operation that last set the task's list. `updateCurrentState` returns whether a move took effect, and `afterState` uses it.

- [ ] **Step 1: Add the scenario** "Two offline moves keep the newest" to Offline use: given "Paint fence" is in alice's "Home", and one offline device moves it to "Garden" and later another moves it to "Work"; when both sync, in either order; then it is in "Work" on every device, and only people who can see "Work" can see it. Add it to `scenario-scope.json`.
- [ ] **Step 2: Failing tests:**
  - The acceptance test, for both sync orders, with "Garden" shared with bob and "Work" not: bob ends without the task. With "Work" shared and "Garden" not: bob ends with it.
  - Push: a move with an older clock than the current list's is `accepted`, leaves `tasks.list_id`, makes no `forget` rows, and reaches the feeds of those who see the task now, not those who see only the losing list. A move older than another but newer than the creation behaves the same. A newer one works as today.
- [ ] **Step 3: Conformance.** In `test/conformance/script.ts`, add actions that move a task to another list, trash it and restore it. Assert that a user's devices have equal `history()` for every task, `action` and `replaces` included; that these equal what was pushed; and that the server's `tasks.list_id` equals the devices' `listId`. Seeds that now behave differently are expected; a failing one is a finding to fix, not a seed to change.
- [ ] **Step 4: Implement,** comparing with `compareHlc` as `markTrash` does. Authorization doesn't change.
- [ ] **Step 5: Run** `pnpm test apps/server`, typecheck, lint. **Commit** — "The newest task move wins on the server, as on devices".

### Task 4: Flags

**Files:**
- Create: `packages/sync/src/conflicts.ts`, `packages/sync/test/conflicts.test.ts`
- Modify: `packages/sync/src/index.ts`

**Interfaces:**
- Consumes: `chainOf`, `AuthoredOperation`, `replaces` (Task 2).
- Produces:

```ts
export type ConflictFlag =
  | { kind: 'overridden'; kept: Id }  // the operation whose change was kept over this one
  | { kind: 'twice'; with: Id };      // another operation that made the same change
/** What `flagsOf` reads, so that both operations and history entries can be passed. */
export type FlaggableOp = Pick<AuthoredOperation, 'id' | 'hlc' | 'record' | 'authorId' | 'meta' | 'content'>;
/** The flags of `ops` (all operations of the records concerned, in any order), by operation ID. */
export function flagsOf(ops: readonly FlaggableOp[]): Map<Id, ConflictFlag>;
```

- [ ] **Step 1: Failing tests,** one per row of the design's table, plus:
  - Same value: two people set the same deadline → both `twice`. Two different completion times → both `twice`. Two clears → `twice`.
  - alice completes Monday then Tuesday offline, bob completes Monday: with bob's clock last, and with it between alice's two, both Monday outcomes are `twice`; in the first case alice's Tuesday is `overridden` by bob's, in the second bob's isn't also `overridden`.
  - A completion made knowing of an earlier one of the same occurrence isn't `twice`.
  - **Review Focus 2:** a later operation of the chain replacing one that isn't in `ops` → no flag on any earlier operation of that chain; the other chains keep theirs. Two outcomes with such a gap between them aren't paired as `twice` either.
  - Moves to different lists, and trash against restore, are flagged like fields. Chains of different records with the same field name don't mix.
  - Any arrival order gives the same result (fast-check over shuffles).
- [ ] **Step 2: Implement** as the design's "Working out flags" says: `kept` is the earliest operation on the winning line with a later clock than the loser. Same value means: both completed or both not for `completedAt`; equal `result` and `occurrence` for `outcome`; equal JSON otherwise, leaving `replaces` out. Linear per chain, except the outcome pairing.
- [ ] **Step 3: Run** `pnpm test packages/sync`, typecheck, lint. **Commit** — "Work out overridden and duplicated changes".

### Task 5: Editors remember what they started from

**Files:**
- Create: `apps/client/src/forms/edit-base.ts`, `edit-base.test.ts`
- Modify: `apps/client/src/forms/{title-edit,date-edit}.ts` and tests, `components/{TitleField,TaskDetailDialog,SubtaskRow,TaskSubtasks,TaskDates,EditReasonDialog}.vue`, `components/shell/ListRenameInput.vue`, `composables/{useDateEditing,useLinkEditing}.ts`

**Interfaces:**
- Consumes: `Replica.writer`, `EditOptions.basedOn` (Task 2).
- Produces:

```ts
/** What a text editor's typing started from. */
export class EditBase {
  /** Call before each change: `shown` is the text before it, `stored` the record's current value. */
  typing(shown: string, stored: string, writer: () => Id | null): void;
  /** The operation to pass as `basedOn`; null if nothing had set the field. */
  readonly current: Id | null;
}
```

- `TitleEdit`'s constructor also takes `writer: () => Id | null`, and `commit(save)` calls `save(title, basedOn)`. `ListRenameInput` takes the writer when it opens, since it never follows later changes. `setDateFields` and `setRecurrenceHeld` take `basedOn` in their last argument.

- [ ] **Step 1: Failing tests:** `EditBase` takes the writer when `shown === stored`, and keeps what it had otherwise (unsaved typing, or an incoming edit the box doesn't show). `TitleEdit`: typing, then `follow` with another value, then commit passes the operation from before the incoming value; Escape and typing again passes the new one. `date-edit`: each field is saved with its own base.
- [ ] **Step 2: Implement.** Notes: `v-model` has already replaced the text by the time `scheduleNotes` runs, so use `:model-value` and one handler that calls `typing` with the old text, then sets `notes`, then schedules. Keep the base with the pending save, so a save that lands after switching tasks uses the task's own. The link reason dialog takes its field's writer when it opens. A date picker takes them when it opens and again whenever it shows a new stored value (`settleHeld` drops what was held once no edit is in flight), so picking a date after seeing someone's change replaces that change. One-tap changes pass nothing.
- [ ] **Step 3: Two-replica unit test** with real `Replica`s: alice types notes from A, bob's B arrives, alice's two saves land; `flagsOf` marks B `overridden` and neither of alice's.
- [ ] **Step 4: Browser test through the real editors** (`e2e/edit-base.test.ts`), reading the pushed operations with `contentChanges`: bob edits the notes, alice sees it and types; her edit's `replaces` is bob's operation. The same with her date picker open while bob's date arrives. Task 8 adds that neither shows a flag.
- [ ] **Step 5: Run** the client's unit tests and `pnpm test:e2e e2e/edit-base.test.ts e2e/edit-task.acceptance.test.ts e2e/task-pages.test.ts e2e/date-picker.test.ts`, typecheck, lint. **Commit** — "Edits name the version the user was looking at".

### Task 6: Entries

**Files:**
- Create: `apps/client/src/display/activity/{entries,lines,days}.ts` and tests
- Modify: `packages/sync/src/state.ts` (`historyOf`), `packages/domain/src/fields.ts` and its test (`convertedTo` on subtasks), `packages/sync/src/replica.ts` (`convertSubtask`), `apps/client/src/forms/create-task.ts` and test, `apps/client/src/i18n/{en-US.json,keys.test.ts}`; `apps/client/eslint.config.js` (keys named only in `.ts` files). Only add: the old list, its functions, keys and tests stay working until Task 8 removes them

**Interfaces:**
- Consumes: `flagsOf`, `HistoryEntry`, `deviceOf`, `Text`. `historyOf` attaches `flag: ConflictFlag | null` to each `HistoryEntry`, from `flagsOf` over all the operations it gathers.
- Produces:

```ts
// Replica: writes `convertedTo` on the subtask, then removes it, as one emit.
convertSubtask(subtaskId: Id, taskId: Id, options?: EditOptions): Promise<Validated<void>>;

export interface ActivityContext extends DateTextOptions {
  userId: Id;
  listTitle(id: Id): string | null;   // null: the viewer can't see it
  taskTitle(id: Id): string | null;   // null: permanently deleted
}
export interface ActivityEntry {
  id: Id;                             // its main operation
  at: Date;
  authorId: Id;
  mine: boolean;
  deviceId: string | null;            // only on the user's own, and not for server-made changes
  line: { label: Text; from?: Text; to?: Text };
  flag: 'overridden' | 'completedTwice' | 'madeTwice' | null;
  kept: { authorId: Id; mine: boolean; what: Text } | null;
  notes: { before: string | null; after: string; lost: boolean } | null;
}
export function activityEntries(history: readonly HistoryEntry[], ctx: ActivityContext): ActivityEntry[]; // newest first
export function byDay(entries: readonly ActivityEntry[], o: DateTextOptions): { day: Text; entries: ActivityEntry[] }[];
```

- **Main operation of an action, and what it absorbs:**

| Main | Absorbs |
| --- | --- |
| `createTask` | the task's content fields in the action |
| `convertedTo` | `removeSubtask`, and the link to that new task |
| `outcome` | `completedAt`, `schedule`, `occurrence`, unchecked subtasks |
| `recurrence` set to a rule | `schedule`, `occurrence` |
| `createSubtask` | its `title` and `position` |
| `createLink` | its `kind` and `reason` |
| the last `position` in the action | the other `position`s |

  Every other operation is its own entry, except `occurrence`, which never shows.

- **Words** (en-US, label then `from → to`): "Created the task"; "Renamed it"; "Changed / Set / Cleared the deadline", and the same for schedule, duration and prioritize date ("Set" when there was no old value); "Edited the notes"; "Completed it", "Marked it incomplete", and the recurring lines as they are; "Moved it" with list titles, a hidden one being "another list"; "Added the prerequisite “{title}”", "Removed the prerequisite …", and "postrequisite"; "Changed the reason for the prerequisite …", "Made the prerequisite … optional / required" only if `kind` can be changed in the app today, else the existing generic line; subtask lines as they are; "Converted the subtask “{title}” to a task"; "Moved it to the Trash", "Restored it". A purged task is "a deleted task", without quotes. Old and new dates are absolute (`shortDay`), as in the wireframe. Kept: "{who}’s {what} was kept", "your {what} was kept", with `what` as the quoted title, the date, "version" for notes, or a noun for the rest ("change").

- [ ] **Step 1: Failing tests** for `activityEntries`: each absorbing row of the table; two quick subtask moves stay two entries; creating a linked task with dates gives "Created the task" and the link line; both tasks' views of one link say prerequisite and postrequisite; a removed link to a purged task; a move from a hidden list; old values come from `replaces`, not the previous clock (alice's overridden rename reads "Paint fence → Paint the fence"); a replaced operation that's missing gives no `from`. A move with `replaces: null` comes from the creation's list.
  - Flags: an absorbed `overridden` shows only when the edit kept over it was made on its own, not as part of a completion or a repeat, so completing while bob sets a new repeat isn't flagged by bob's `schedule`; the outcome's flag wins; completing while bob reschedules is `overridden` with bob's schedule kept; two completions with different next dates are only `completedTwice`; absorbed `twice`, unchecked subtasks and positions add none.
  - Notes sessions: saves under 10 minutes apart with a deadline change between them are one entry at the last save's time; exactly 10 minutes, another device, another author, or a save not replacing the previous one starts a new one; `before` is the text before the first save; a losing session has `lost: true`, and the winner's is separate.
  - `deviceId` is null on others' entries and on `server` operations.
  - **Review Focus 3:** 2,000 operations, half of them date changes, in under 100 ms, after a warm-up run. `toLocaleString` takes about 0.1 ms a call, so use `Intl.DateTimeFormat` instances made on first use and kept.
- [ ] **Step 2: Failing tests** for `byDay`: Today, Yesterday, then the date, with the year when it isn't this year's. **Review Focus 4:** 23:30 UTC sits under the next day for `Europe/Paris`.
- [ ] **Step 3: Implement,** and make converting a subtask use `convertSubtask`, still one Undo. Its test: undoing leaves the subtask and no task.
- [ ] **Step 4: Run** the client, domain and sync unit tests, typecheck, lint. **Commit** — "Turn a task's operations into activity entries".

### Task 7: Device names and Show changes

**Files:**
- Modify: `packages/domain/src/settings.ts`, `index.ts`, `packages/app-core/src/{platform,app-controller,settings-store}.ts`, the client's three platforms and `platform/deferred-platform.ts` (the one the controller gets), `apps/client/src/display/settings-display.ts`, `docs/design-decisions/synced-settings.md`, `docs/features/app/personalization.md`
- Test: `packages/domain/test/settings.test.ts`, `packages/app-core/test/app-controller.test.ts`, `apps/client/src/display/settings-display.test.ts`, `apps/server/test/push.test.ts`

**Interfaces:**
- Produces:

```ts
export type DeviceInfo = { kind: 'android' } | { kind: 'desktop'; os: string } | { kind: 'browser'; browser: string; os: string };
export const deviceField: (deviceId: Id) => string;             // `device.<deviceId>`
export function deviceInfos(account: ReadonlyMap<string, unknown>): Map<Id, DeviceInfo>; // malformed ones left out
export function isAccountOnly(field: string): boolean;          // ACCOUNT_ONLY_SETTINGS, and every device field; replaces the .includes checks
// Settings gains showChanges: boolean, default false
// Platform gains readonly device: DeviceInfo | null (null: unknown, nothing is written)
```

- [ ] **Step 1: Failing tests:** `validateSetting` accepts each `DeviceInfo` under a `device.<uuid>` field, and refuses other shapes, strings over 60 characters and non-UUID names; `resolveSettings` ignores the fields, and a device can't override them. The controller writes the field once after the first sync that worked, not again when unchanged, again when the browser or system changed, not while offline or logged out, and not while an action is held (it would apply it early): it waits until nothing is.
- [ ] **Step 2: Privacy test** on the server: alice and bob share a list; no page of bob's feed holds a `settings` record of alice's.
- [ ] **Step 3: Implement.** Split `deviceDescription` so the existing "This device" text and history both come from a `DeviceInfo`. Update the two docs: the new kind of settings field, and Show changes (off by default, synced, changed in Activity's heading).
- [ ] **Step 4: Run** the touched packages' tests, typecheck, lint. **Commit** — "Devices record what they are in their user's settings".

### Task 8: The Activity section

**Files:**
- Create: `apps/client/src/display/notes-diff.ts` and test, `components/{TaskActivity,ActivityEntry,NotesChange}.vue`, `e2e/task-history.acceptance.test.ts`, `e2e/task-history.test.ts`
- Modify: `components/TaskDetailDialog.vue`, `apps/client/package.json`, `pnpm-lock.yaml`, `PINS.md`, `i18n/en-US.json`, `scenario-scope.json`, `e2e/{sharing-pages,delete-task}.test.ts` (they read today's list)
- Delete: `components/TaskHistory.vue` and what only it used: `historyRows` and its helpers, `subtaskHistoryLabels`, `historyLine`, their tests, `history.*` keys and lint exceptions

**Interfaces:**
- Consumes: Tasks 6 and 7.
- Produces:

```ts
export type NotesDiff =
  | { kind: 'words'; parts: { kind: 'same' | 'added' | 'removed'; text: string }[] }
  | { kind: 'whole' }; // took too long: show the two texts whole
export function notesDiff(before: string, after: string, timeoutMs?: number): NotesDiff; // default 200
```

- [ ] **Step 1: Add `diff`** at exactly 9.0.0 with `pnpm --filter @tdl/client add -E diff@9.0.0`, a PINS.md row, and run `pnpm check:licences`.
- [ ] **Step 2: Failing tests** for `notesDiff`: the wireframe's example; joining `same` and `removed` parts gives exactly the old text, and `same` and `added` the new (fast-check, including line breaks). **Review Focus 5:** a whitespace-only change is shown; an empty old text is all added; two unrelated 100,000-character texts return within 1 s.
- [ ] **Step 3: Failing acceptance tests,** with two browser contexts for alice and bob, or two for one user, offline through `context.setOffline`, with an explicit user agent where a device's name is checked (Firefox on Linux, as in the scenario): "See who changed a task", "Double completion", "Overridden edit is kept", "Notes edits are grouped", "Overridden notes can be recovered", "Devices are shown only to their owner".
- [ ] **Step 4: Build the section** to the wireframe: day headings (`h3`), the time on the left, label with the old value dimmed, the flag as a badge, the kept line, then who and device. Show changes is a checkbox in the heading, saved with `changeSettings`; while it's off, entries aren't computed. 30 entries, then "Show older" adds 30. A notes entry is a button with `aria-expanded`; `ins` and `del` carry visually hidden "added" and "removed"; Copy the old text, or Copy this version when `lost`, confirms with the notice Copy link uses. With no old text there is no copy button. The arrow has a text alternative ("to").
- [ ] **Step 5: Other browser tests** (`task-history.test.ts`): Show changes is remembered after a reload; Show older; keyboard opening and focus; a viewer sees the same entries; neither of Task 5's two sequences (notes, and an open date picker) shows a flag; a trashed task shows its Activity.
- [ ] **Step 6: Screenshots** at 1280 px and 390 px, dark theme, of the wireframe's story, beside the wireframe's own. Fix differences in layout, and save the pictures in the plan's ledger folder for the author.
- [ ] **Step 7: Run** the client's unit tests, then `pnpm test:e2e e2e/task-history e2e/sharing-pages e2e/delete-task e2e/edit-task`, typecheck, lint. **Commit** — "Activity: a task's history by day, with its conflicts".

### Task 9: Finish

**Files:**
- Modify: `docs/features/tasks/task-history.md`, `docs/open-items.md`, `docs/superpowers/specs/2026-12-15-v1-build-order-design.md`, `docs/features/README.md` if it lists status

- [ ] **Step 1: Docs.** Task history gains rules for the flags' wording, link names and who sees "a deleted task", and conversions, then becomes `Implemented` (its rule about comments points to plan 18). The build order marks plan 6 done. Open items: next is plan 7; remove plan 4's Task history follow-up and "a move is grouped in history by author and millisecond"; add the parked findings.
- [ ] **Step 2: Full checks:** typecheck, lint, `pnpm test`, `pnpm check:licences` together; then `pnpm test:e2e`; then `pnpm test:electron`; then `pnpm check:scenarios`.
- [ ] **Step 3: Time report:** plan 6's agent time by kind, sleep left out, beside plans 4 and 5, with what to keep, change or try next. The findings worth keeping go in [Test-driven development](../../design-decisions/test-driven-development.md).
- [ ] **Step 4: Commit** — "Plan 6 finished: Task history". The whole-branch review follows.
