# Plan 4: Subtasks and the Trash — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give tasks a shared checklist of subtasks, send deleted tasks and lists to a shared 30-day Trash with Restore and permanent deletion, and build the three Dates answers of 2026-12-24.

**Architecture:** Subtasks are a new synced record type whose order is a fractional-index key per subtask. Trash, Restore and Delete permanently are new metadata changes on tasks and lists, checked and recorded by the server; permanent deletion is a new `purge` feed entry that drops a record and its subtasks everywhere but keeps its links' operations for the surviving task's history. On the device, `materialize` partitions current state: `tasks`, `lists` and `links` hold only live records, and a new `trash` part holds the trashed ones, so every existing view, count, search and graph rule hides trashed items without change; only the cycle check and permissions look at both.

**Tech Stack:** TypeScript, Vue 3 + Quasar 2 (Vite), Fastify + Drizzle + Postgres, SQLite on devices, Vitest, Playwright, pnpm, `fractional-indexing` 4.0.0, inside `nix-shell`.

**Spec:** [Plan 4 design](../specs/2026-12-24-plan-4-subtasks-and-trash-design.md) (approved 2026-12-24); behaviour from [Subtasks](../../features/tasks/subtasks.md), [Delete a task](../../features/tasks/delete-task.md), [Lists](../../features/organization/lists.md), [Undo](../../features/tasks/undo.md), [Time zone](../../features/account/time-zone.md), [Filtering and sorting](../../features/views/filtering-and-sorting.md), [Sharing](../../features/app/sharing.md), [Edit a task](../../features/tasks/edit-task.md); screens from the task detail wireframes ([desktop](../specs/wireframes/2026-12-14-task-detail-b1-v4.html), [phone](../specs/wireframes/2026-12-14-task-detail-phone.html)) and the [Trash wireframe](../specs/wireframes/2026-12-15-trash.html). Decisions: [Fractional indexing](../../design-decisions/fractional-indexing.md), [Current state and history](../../design-decisions/current-state-and-history.md), [Visibility-scoped graph](../../design-decisions/visibility-scoped-graph.md), [Undo over confirmation](../../design-decisions/undo-over-confirmation.md). Read the design before Task 1.

## Global Constraints

- Develop and run everything inside `nix-shell`; install nothing globally. Commands are run as `nix-shell --run '<command>'` from the repository root.
- The protocol changes freely until v1: no `PROTOCOL_VERSION` bump, no migration of queued changes; development databases are reset. Server schema changes still get a generated Drizzle migration in `apps/server/drizzle/`.
- Business logic in `packages/*` or `apps/client/src/display|shell|forms/*.ts` with unit tests, never in `.vue` files.
- `fractional-indexing` pinned at exactly `4.0.0` in `packages/domain` (released 2026-06-25, clears the 7-day release-age gate; CC0-1.0 is in `licence-policy.json`). It is used only through `packages/domain/src/subtasks.ts`.
- Subtask titles: trimmed, not empty, at most the task title's length limit (the same constant `validateField('task','title', …)` uses). Fields: `title` (string), `position` (string, a fractional key), `checked` (boolean).
- Every user change is held with an Undo notice through `UndoController.edit`, one `edit` per user action: each subtask change, Delete task, Delete list, Convert to task. Restore, Delete permanently and Empty Trash are not held (sent straight to the outbox, without `options`).
- Trash timing: an item's `trashedAt` is the wall-clock time of the HLC of the `trash` operation that trashed it (the latest `trash` or `restore` by HLC decides), on the device and on the server alike, so "days left" and the purge agree. Purge at `trashedAt + 30 days` (30 × 24 h). "Who trashed it" is that operation's `authorId`.
- Permissions (server `authorize` and `Replica` alike, from `@tdl/domain`): `trash`, `restore`, `deletePermanently` on a task need `deleteTask` (owner, or editor via the list); on a list, owner. Restoring a task in a trashed list restores the list instead (client sends `restore` on the list). `deletePermanently` is refused (`invalid`) on an item that isn't trashed, and on a task whose list is trashed. The current default list can't be trashed (`invalid`; the app says why first).
- Every user-visible string is an i18n key in `apps/client/src/i18n/en-US.json` (`keys.test.ts` keeps passing); notice factories go in `shell/notices.ts` and `NOTICE_KEYS`.
- WCAG 2.2 AA: targets at least 24 px; Move up and Move down are the non-drag alternative; checked subtasks are crossed out and announced as checked, not shown by colour alone; dimmed Trash rows say why in text for screen readers ("Only the owner can restore this").
- Phone layout below Quasar's `sm` breakpoint (`$q.screen.lt.sm`), as the wireframes show.
- Acceptance tests: `describe` title = the spec's title, test name = the scenario's title. Add each scenario to `scenario-scope.json` in the task whose test covers it; a spec marked Implemented drops out of the scope file.
- The look is Quasar's, lightly tuned toward the wireframe ([Visual style](../../design-decisions/visual-style.md)). Each screen task ends with screenshots, desktop and phone, compared with the wireframe.
- Electron tests never open windows on the user's screen: only through `pnpm test:electron`.
- **Only scenario tests go in `*.acceptance.test.ts` files:** `check:scenarios` reports any other test there as an orphan. Other tests go in plain files: `apps/server/test/subtasks.test.ts`, `apps/server/test/trash.test.ts`, `apps/client/e2e/delete-task.test.ts`, and so on.
- Tests run from the root: `pnpm test <paths>` (Vitest projects; no package has its own `test` script); types with `pnpm typecheck`; e2e with `pnpm test:e2e <files>` (it builds the client first).
- Changing operation or feed schemas changes the OpenAPI snapshot (`apps/server/test/__snapshots__/openapi.test.ts.snap`): update it in the same task (`pnpm test apps/server/test/openapi.test.ts -u`, then read the diff).
- The harness's `settle` fingerprint (`apps/server/test/acceptance/harness.ts`) must include subtasks and the trash once they exist (Task 3, Task 5), or it settles early.
- Subagent commits name their files (`git add <paths>`), never `git add -A`.

## Review Focus

1. **Two devices add a subtask at the same place at the same moment** (equal `position` keys), then a third subtask is moved between them: the order is the same on both devices (ties by ID), and the move succeeds because `positionBetween` re-keys one neighbour first. Test in Task 2.
2. **A task is permanently deleted while a collaborator who saw both ends of one of its links is offline:** on reconnect the link and the deleted task are gone from their current state, the link's operations are still in the surviving task's history, and nothing else about the deleted task (title, subtasks, its own operations) remains on their device, except their own rejected edits to it, kept on purpose for the "couldn't sync" view. Test in Task 7. (Someone who gains access to the surviving task only after the purge doesn't receive that link's history: deferred to plan 6, Task history, and recorded in open-items by Task 11.)
3. **Restoring a task after a link was added elsewhere that would close a cycle through it:** the link was refused when it was made, because the trashed task's links count in the cycle check, so restoring never produces a loop. Test in Task 5.
4. **A trashed task open in task detail on another device when it's trashed, or a subtask being edited when its task is trashed:** detail switches to read-only with the Trash notice; the edit in progress isn't lost silently (an applied edit to a trashed task is kept, per the design). Test in Task 10.
5. **The account's time zone is unknown to this device and the device is in another zone:** no switch offer appears (it would overwrite the account's newer zone), only the out-of-date notice. Test in Task 1.

---

## File structure

| File | Responsibility |
| --- | --- |
| `packages/domain/src/subtasks.ts` (new) | Subtask model, ordering, position keys (wrapping `fractional-indexing`), title validation, progress |
| `packages/domain/src/trash.ts` (new) | Trash state of tasks and lists, days left, who can restore or delete, Trash groups |
| `packages/domain/src/presets.ts`, `settings.ts`, `dates.ts` | Today's completed-today rule and toggles; time zone fallback |
| `packages/domain/src/fields.ts`, `model.ts` | `subtask` fields; `Subtask` type |
| `packages/sync/src/operations.ts`, `state.ts`, `store.ts`, `replica.ts` | New record type, meta kinds, `purge` feed entry; partitioned state; replica methods |
| `apps/server/src/db/schema.ts`, `drizzle/*` | `subtasks` table; trash columns on `tasks` and `lists`; feed kind `purge` |
| `apps/server/src/sync/authorize.ts`, `access-loader.ts`, `apply.ts`, `visibility.ts` | Checks, current state, visibility of subtasks, purge |
| `apps/server/src/sync/purge.ts` (new) | Permanent deletion and the 30-day job |
| `packages/app-core/src/app-controller.ts`, `time-zone-offer.ts` | Search over live tasks; no offer for an unknown zone |
| `apps/client/src/display/subtasks-display.ts`, `trash-display.ts` (new) | View models for the checklist and the Trash page |
| `apps/client/src/components/TaskSubtasks.vue`, `pages/TrashPage.vue`, `components/TrashNotice.vue` (new) | The checklist, the Trash page, the read-only notice |
| `apps/client/src/components/TaskDetailDialog.vue`, `TaskListView.vue`, `ListMenu.vue`, `TimeZoneBar.vue`, `shell/AppHeader.vue` | Wiring, row progress, delete actions, notices, toggles |
| `apps/server/test/acceptance/*.acceptance.test.ts`, `apps/client/e2e/*.acceptance.test.ts` | Acceptance tests |

---

### Task 1: The three Dates answers

**Files:**
- Modify: `apps/server/test/e2e-server.ts`, `apps/client/e2e/fixtures.ts`, `packages/domain/src/settings.ts`, `packages/domain/src/presets.ts`, `packages/app-core/src/settings-store.ts`, `packages/app-core/src/time-zone-offer.ts`, `packages/app-core/src/app-controller.ts`, `apps/client/src/components/TimeZoneBar.vue`, `apps/client/src/display/time-zone-bar.ts`, `apps/client/src/components/shell/AppHeader.vue`, `apps/client/src/shell/commands.ts`, `apps/client/src/i18n/en-US.json`, `scenario-scope.json`
- Test: `packages/domain/test/settings.test.ts`, `packages/domain/test/presets.test.ts`, `packages/app-core/test/time-zone-offer.test.ts`, `apps/client/e2e/time-zone.acceptance.test.ts`, `apps/client/e2e/filtering-and-sorting.acceptance.test.ts` (create either file if it doesn't exist)

**Interfaces:**
- Produces (from `@tdl/domain`): `resolveTimeZone(raw: unknown, deviceZone: string): { zone: string; unknown: boolean }` — given the **raw** account value (`account.get('timeZone')`, before `firstValid` discards it), `unknown` is true when it is a well-formed zone name this device doesn't know, and `zone` is then `deviceZone`; no value at all gives `{ zone: 'UTC', unknown: false }`, as today. The flag stays **out of** `Settings` (`SIMPLE_FIELDS` and the `DEFAULT_SETTINGS` tests depend on its keys).
- Produces (app-core): `SettingsStore` takes an optional `deviceTimeZone?: () => string` (app-controller passes its injected one: `settingsStore` is a field initializer at `app-controller.ts:73`, which runs before the constructor assigns `this.deviceTimeZone` at :87, so make it `private readonly settingsStore: SettingsStore;` and assign `new SettingsStore(this.deviceTimeZone)` after :87; `resolveSettings` callers in tests keep working through the optional argument); its resolved `timeZone` is `resolveTimeZone(...).zone`, and it exposes `timeZoneUnknown(): boolean`. `AppController.timeZoneUnknown()` forwards it, and `AppController.timeZoneOffer()` returns `null` when it is true.

- [ ] **Step 1: Write the failing domain tests**: `resolveTimeZone('Mars/Olympus_Mons', 'Europe/Paris')` → `{ zone: 'Europe/Paris', unknown: true }` (use a well-formed but unknown name); `resolveTimeZone('Asia/Tokyo', 'Europe/Paris')` → `{ zone: 'Asia/Tokyo', unknown: false }`; `resolveTimeZone(undefined, 'Europe/Paris')` → `{ zone: 'UTC', unknown: false }` (no account value keeps today's default). In `presets.test.ts`: with Today and `showCompleted: true`, a task completed at 09:00 today (account zone `Asia/Tokyo`) is listed after the open tasks; one completed yesterday at 23:30 Tokyo time isn't; with `showCompleted: false` neither is.
- [ ] **Step 2: Run** `nix-shell --run 'pnpm test packages/domain'` — the new tests fail.
- [ ] **Step 3: Implement** `resolveTimeZone` in `settings.ts`; use it in `settings-store.ts` (`resolveSettings` is called at :47). In `presetTasks`, for Today with `showCompleted`, add tasks whose `completedAt` falls on `today` in `input.timeZone`, after the open ones in their completion order.
- [ ] **Step 4: Run** the domain tests — pass.
- [ ] **Step 5: Write the failing app-core test**: an account zone this device doesn't know and a device in `Europe/Paris` gives `timeZoneOffer() === null`. Run `nix-shell --run 'pnpm test packages/app-core'`, see it fail, implement, see it pass.
- [ ] **Step 6: The notice and the toggle.** `TimeZoneBar.vue` shows, when `timeZoneUnknown`, the text from `timeZoneBarText` key `timeZone.outOfDate` ("This device's time zone data is out of date, so dates here follow this device's time zone ({zone})."), with a dismiss ✕ that hides it until the app is next opened (kept in memory, not in settings). `AppHeader.vue` and `commands.ts` hide the "tasks scheduled later" toggle on Today as they already do on Upcoming.
- [ ] **Step 7: Write the acceptance tests** — `describe('Time zone')`, `test("A time zone this device doesn't know")`: the server refuses an unknown zone on push (`validateSetting`), so insert the settings operation and its feed row directly: add `insertSettingOp(db, userId, field, value)` to `apps/server/test/e2e-server.ts` (exported as `@tdl/server/testing`; it writes `operations` (`id`, `hlc`, `recordType: 'settings'`, `recordId` as settings ops use today, `meta: null`, `content`, `authorId`) and the matching `feed` row inside the feed-write lock) and an e2e fixture wrapping it in `apps/client/e2e/fixtures.ts`, then reload, with a well-formed zone Chromium doesn't know, with the browser's `timezoneId` `Europe/Paris`; assert the notice text, a task scheduled for today in Paris is in Today, no switch offer, and the stored account zone unchanged. `describe('Filtering and sorting')`: `test('Today shows tasks completed today')` and `test("Today doesn't offer hiding tasks scheduled later")`, as the scenarios say. Add the three scenarios to `scenario-scope.json` (the whole of `account/time-zone.md`'s scenarios go in, since the spec is Specified again; the earlier ones already have tests and keep passing).
- [ ] **Step 8: Run** `nix-shell --run 'pnpm test:e2e e2e/time-zone.acceptance.test.ts e2e/filtering-and-sorting.acceptance.test.ts'` — pass. Mark `account/time-zone.md` Implemented (remove it from the scope file again); Filtering and sorting stays Proposed.
- [ ] **Step 9: Commit** — `git add` the files above; message "Dates answers: unknown zone uses the device's with a notice, Today shows tasks completed today, no scheduled-later toggle on Today".

### Task 2: Subtasks in the domain

**Files:**
- Create: `packages/domain/src/subtasks.ts`, `packages/domain/test/subtasks.test.ts`
- Modify: `packages/domain/package.json` (`"fractional-indexing": "4.0.0"`), `packages/domain/src/model.ts`, `packages/domain/src/fields.ts`, `packages/domain/src/index.ts`, `PINS.md` (one line: exact pin, why: a single dependency-free module, caret once 4.x proves stable on 2027-01-24), `pnpm-lock.yaml`

**Interfaces:**
- Produces (from `@tdl/domain`):

```ts
export interface Subtask { id: Id; taskId: Id; title: string; position: string; checked: boolean }
export function orderSubtasks<T extends Pick<Subtask, 'id' | 'position'>>(subtasks: readonly T[]): T[]; // by position, then id
export function positionAtEnd(ordered: readonly Pick<Subtask, 'position'>[]): string;
/** Keys to write to move `id` to `toIndex` in `ordered`: always the moved subtask's new key; plus a neighbour's fresh key first when the two neighbours have equal keys. */
export function positionsForMove(ordered: readonly Pick<Subtask, 'id' | 'position'>[], id: Id, toIndex: number): { id: Id; position: string }[];
export function subtaskProgress(subtasks: readonly Pick<Subtask, 'checked'>[]): { done: number; total: number } | null; // null when none
```

and `validateField('subtask', 'title' | 'position' | 'checked', value)` (title as the task title; position a non-empty string matching the library's key alphabet; checked boolean).

- [ ] **Step 1: Add the dependency** — `nix-shell --run 'pnpm --filter @tdl/domain add fractional-indexing@4.0.0 --save-exact'`, then `nix-shell --run 'pnpm check:licences'` passes.
- [ ] **Step 2: Write the failing tests**: `orderSubtasks` puts `{id:'b',position:'a0'}` before `{id:'a',position:'a1'}` and breaks an equal-key tie by id; `positionAtEnd([])` returns a key and `positionAtEnd` of two keys sorts after both; `positionsForMove` moving the last of three to index 0 returns one entry whose key sorts before the first; with two subtasks sharing `'a1'`, moving a third between them returns two entries, a fresh key for one neighbour then a key between (Review Focus 1); Move up from index 0 is a no-op (empty array); `subtaskProgress([])` is `null`, three with one checked is `{ done: 1, total: 3 }`; `validateField('subtask','title','  ')` is `required`, a title one character over the task limit is `too-long`, `'  Charger '` validates (the title rule trims, `fields.ts:30`); a `position` is validated by trying `generateKeyBetween(value, null)` (the library exports no validator; it throws on a malformed key), and equal neighbours make it throw `"<k> >= <k>"`, which `positionsForMove` avoids by re-keying first.
- [ ] **Step 3: Run** `nix-shell --run 'pnpm test packages/domain'` — fail.
- [ ] **Step 4: Implement** with `generateKeyBetween` from `fractional-indexing`.
- [ ] **Step 5: Run** — pass. Also `nix-shell --run 'pnpm typecheck'`.
- [ ] **Step 6: Commit** — "Subtasks in the domain: order, fractional positions, validation, progress".

### Task 3: Subtasks in sync and on the server

**Files:**
- Modify: `packages/sync/src/operations.ts` (record type `subtask`; meta `createSubtask { taskId }`, `removeSubtask`), `packages/sync/src/state.ts` (`DeviceState.subtasks: Map<Id, Subtask & { createdAt }>`; apply; `historyOf` includes ops of subtasks whose `createSubtask` names the task; `HistoryEntry.recordType` adds `'subtask'`), `packages/sync/src/store.ts` (`forgetOps` of a task also drops its subtasks' ops), `packages/sync/src/replica.ts`, `apps/server/src/db/schema.ts` (table `subtasks`: `id` uuid pk, `taskId` uuid references `tasks.id` on delete cascade, index on `taskId`), a generated migration, `apps/server/src/sync/authorize.ts`, `access-loader.ts`, `apply.ts`, `visibility.ts`, `packages/domain/src/access/resolver.ts` (`AccessData.subtasks?: Map<Id, { taskId: Id }>`), `packages/domain/src/access/visibility.ts` (`RecordKey` type `'subtask'`: audience of its task; `VisibleRecords.subtasks`; `FORGET_ORDER` puts `subtask` before `task`), `packages/device-store/test/store-contract.ts` (subtask forget cases), `packages/sync/test/replica.test.ts`'s hand-written store wrapper, the OpenAPI snapshot
- Test: `packages/sync/test/state.test.ts`, `packages/sync/test/replica.test.ts`, `apps/server/test/acceptance/subtasks.acceptance.test.ts` (scenarios only), `apps/server/test/subtasks.test.ts` (the rest)

**Interfaces:**
- Produces (`Replica`, each returning `Validated` like the others and taking `options?: EditOptions`):

```ts
addSubtask(taskId: Id, title: string, options?: EditOptions): Promise<{ ok: true; id: Id } | { ok: false; errors: FieldError[] }>; // position = positionAtEnd
setSubtaskField(subtaskId: Id, field: 'title' | 'checked', value: string | boolean, options?: EditOptions): Promise<Validated>;
moveSubtask(subtaskId: Id, toIndex: number, options?: EditOptions): Promise<Validated>; // writes positionsForMove's entries
removeSubtask(subtaskId: Id, options?: EditOptions): Promise<Validated>;
```

- Permission for all four: `can(access, userId, 'edit', taskId)` of the parent, on the device and in `authorize` (record `subtask`: `createSubtask` checks `meta.taskId`; content and `removeSubtask` load the subtask's `taskId` in `loadAccess`). A subtask is in the visibility scope of its task: `collect` adds the subtasks of the collected tasks, so `grant`, `revokeGrant` and `moveTask` send or forget them with their task. `collect`, `visibleRecords`, `audienceOf`, `visibilityChange` and the audience in `applyOperation` (apply.ts:73) all read `AccessData.subtasks`.

- [ ] **Step 1: Write the failing sync unit tests**: materializing `createSubtask` + content gives a `Subtask` in `state.subtasks`; `historyOf(ops, taskId)` includes the subtask's ops; `forgetOps` of the task drops them; a `Replica` whose user can only view the task gets `forbidden` from `addSubtask`.
- [ ] **Step 2: Run** `nix-shell --run 'pnpm test packages/sync packages/device-store'` — fail. **Step 3: Implement** the sync side. **Step 4: Run** — pass.
- [ ] **Step 5: Write the failing server acceptance tests** — `describe('Subtasks')`: `test("Viewers can't change subtasks")` (alice shares "Pack for trip" with bob as viewer; bob's pushed `setSubtaskField` is rejected `forbidden`, and bob sees "Toothbrush"); `test('Subtasks have no links, dates or subtasks')` (pushes of `deadline` content or a `createLink` naming a subtask id are rejected `invalid`/`not-found`; a `createSubtask` whose `taskId` is a subtask is `not-found`). Plus, in `apps/server/test/subtasks.test.ts`, a concurrency test for Review Focus 1: two devices offline each `addSubtask` at the end, sync, then one moves a third between them; both devices show the same order. And: sharing the task with bob later sends him its subtasks; revoking forgets them.
- [ ] **Step 6: Run** `nix-shell --run 'pnpm test apps/server/test/acceptance/subtasks.acceptance.test.ts apps/server/test/subtasks.test.ts'` — fail. **Step 7: Implement** the server side and generate the migration with `nix-shell --run 'pnpm --filter @tdl/server exec drizzle-kit generate'`. **Step 8: Run** — pass; then the whole server suite.
- [ ] **Step 9: Commit** — "Subtasks sync: record type, permissions, visibility with their task".

### Task 4: The checklist in task detail, and progress on rows

**Files:**
- Create: `apps/client/src/display/subtasks-display.ts`, `apps/client/src/display/subtasks-display.test.ts`, `apps/client/src/components/TaskSubtasks.vue`, `apps/client/e2e/subtasks.acceptance.test.ts`
- Modify: `apps/client/src/components/TaskDetailDialog.vue` (the Subtasks placeholder section becomes `<TaskSubtasks :task-id :editable>`), `apps/client/src/display/task-display.ts` (`TaskRow.subtasks: { done: number; total: number } | null`), `apps/client/src/display/preset-display.ts`, `apps/client/src/components/TaskListView.vue` (the progress chip), `apps/client/src/shell/notices.ts`, `apps/client/src/shell/placeholders.ts` (remove `subtasks`), `apps/client/src/i18n/en-US.json`, `scenario-scope.json`

**Interfaces:**
- Consumes: Task 3's replica methods; Task 2's `orderSubtasks`, `subtaskProgress`.
- Produces: `subtasksView(device: DeviceState, taskId: Id, editable: boolean): { heading: { done: number; total: number } | null; rows: { id: Id; title: string; checked: boolean; canMoveUp: boolean; canMoveDown: boolean }[]; editable: boolean }`.

Behaviour, as the design and wireframes: heading "Subtasks · 1 of 3 done" (just "Subtasks" when there are none) with "+ Add subtask" ("+ Add" on phones); each row a drag handle (desktop; HTML5 drag as `components/shell/NavigationList.vue` does, which on Android starts on a long press), a checkbox, the title edited in place (Enter or blur saves; Escape cancels; an empty title is refused with the field error and the old title kept), and a ⋮ menu: Convert to task (wired in Task 6; until then hidden), Move up, Move down, Delete. "+ Add subtask" opens an empty line at the end that keeps focus: Enter saves and opens the next; Escape or leaving an empty line closes it. Checked rows stay in place, crossed out. Not editable: no handles, add button or menus, and checkboxes disabled. Notices: `subtaskAdded`, `subtaskChecked`/`subtaskUnchecked`, `subtaskRenamed`, `subtaskMoved`, `subtaskDeleted`, each naming the subtask. Task history (`components/TaskHistory.vue`'s `describe`, which today checks only `recordType === 'link'`) labels subtask changes as such ("Added subtask {title}", "Checked subtask…", "Renamed subtask…", "Moved subtask…", "Removed subtask…"), so they aren't shown as task renames. Rows show a chip with the `checklist` icon and "1/3", `aria-label` "1 of 3 subtasks done", when the task has subtasks.

- [ ] **Step 1: Write the failing unit tests** for `subtasksView` (ordering, heading, `canMoveUp` false on the first row, not editable) and for the `TaskRow.subtasks` count. Run `nix-shell --run 'pnpm test apps/client/src/display'` — fail; implement; pass.
- [ ] **Step 2: Write the failing acceptance tests** — `describe('Subtasks')`, one test per scenario: "Check off a subtask", "Add subtasks in a row", "Completing a task leaves its subtasks alone", "Rows show subtask progress", "Reorder subtasks" (mouse drag of the handle), "Rename a subtask", "Delete a subtask" (asserts the Undo notice, and Undo brings it back), "Reorder without dragging". Run `nix-shell --run 'pnpm test:e2e e2e/subtasks.acceptance.test.ts'` — fail.
- [ ] **Step 3: Implement** `TaskSubtasks.vue` and the wiring.
- [ ] **Step 4: Run** — pass. Add the scenarios (and Task 3's two) to `scenario-scope.json`.
- [ ] **Step 5: Screenshots** of task detail with three subtasks, one checked, desktop 1280 px and phone 390 px, compared with the wireframes; fix differences that aren't Quasar defaults.
- [ ] **Step 6: Commit** — "Subtasks in task detail: checklist, inline add, rename, move, delete; progress on rows".

### Task 5: Trash in sync, the domain and on the server

**Files:**
- Create: `packages/domain/src/trash.ts`, `packages/domain/test/trash.test.ts`, `apps/server/test/acceptance/delete-task.acceptance.test.ts`
- Modify: `packages/sync/src/operations.ts` (meta `trash`, `restore`, `deletePermanently` on `task` and `list`), `packages/sync/src/state.ts`, `packages/sync/src/replica.ts`, `packages/domain/src/access/roles.ts` (actions `trashList` owner-only; reuse `deleteTask` for tasks), `packages/domain/src/graph/link-rules.ts` call sites (cycle check over live and trashed links), `packages/domain/src/view.ts` (`checkNewLinkFor`, `linkCheckerFor`), `packages/domain/src/access/resolver.ts` (`canMoveTask` refuses a trashed target list), `packages/sync/src/replica.ts` `titleOf` and `apps/client/src/display/sync-display.ts` (read trashed titles too, for the "couldn't sync" list), `apps/server/src/db/schema.ts` (`tasks.trashedAt`, `tasks.trashedBy`, `tasks.trashHlc`, `lists.trashedAt`, `lists.trashedBy`, `lists.trashHlc`, nullable; `trashHlc` is the HLC of the latest `trash` or `restore` applied, so an older one arriving late is ignored), a migration, `apps/server/src/sync/authorize.ts` (`Decision` widens to `'ok' | 'not-found' | 'forbidden' | 'invalid'`; `sync-push.ts:66-67` already passes the decision to `rejected(op, decision)`, whose `code` accepts `'invalid'`, so no errors list is needed; `recordTypeOf` becomes a set of record types per kind, since `trash`, `restore` and `deletePermanently` target tasks and lists), `apps/server/src/sync/access-loader.ts` (`authorize` is synchronous, so `LoadedAccess` gains `isDefaultList: boolean` — the list is its owner's `user.defaultListId`, `schema.ts:32` — and `trash: { task: TrashColumns | null; list: TrashColumns | null }` for the target and its list, set in the `task` and `list` branches), the harness `settle` fingerprint (adds `trash`, since a trash-only change no longer shows in `tasks`), `apply.ts`, the OpenAPI snapshot, `packages/app-core/src/app-controller.ts` (search indexes `state().tasks`, which is now live-only: check it stays so)
- Test: `packages/sync/test/state.test.ts`, `packages/sync/test/replica.test.ts`, `apps/server/test/trash.test.ts`

**Interfaces:**
- Produces (`@tdl/sync`): `DeviceState` keeps `tasks`, `lists`, `links`, `subtasks` as **live records only**, and gains

```ts
trash: {
  tasks: Map<Id, Task & { createdAt: string; trashed: TrashMark | null }>; // trashed null = only its list is trashed
  lists: Map<Id, List & { createdAt: string; trashed: TrashMark }>;
  links: Map<Id, Link & { createdAt: string }>;    // links with a trashed end
  subtasks: Map<Id, Subtask & { createdAt: string }>;
};
export interface TrashMark { at: string; by: Id } // at: ISO instant from the HLC wall clock; by: authorId
```

  `accessData(state)` includes trashed tasks and lists. Content edits to a trashed task or its subtasks apply to the trashed copy.
- Produces (`Replica`): `trashTask(taskId, options?)`, `trashList(listId, options?)`, `restoreTask(taskId)`, `restoreList(listId)`, `deletePermanently(record: { type: 'task' | 'list'; id: Id })`, all `Promise<Validated>`. `restoreTask` of a task whose list is trashed sends `restore` on the list.
- Produces (`@tdl/domain`): `daysLeft(at: string, now: Temporal.Instant): number` (whole days, rounded up, minimum 0); `TRASH_DAYS = 30`; `canRestore(access, userId, item)`; `trashGroups(items, now, timeZone): { today; thisWeek; earlier }` (by the account's zone, weeks starting per the `weekStart` setting, newest first).

- [ ] **Step 1: Write the failing domain tests** for `daysLeft` (trashed 29 days 1 hour ago → 1; 30 days ago → 0), `trashGroups` and `canRestore` (an editor via the list can restore a task; a single-task editor can't; only the owner can restore a list or a task in a trashed list).
- [ ] **Step 2: Write the failing sync tests**: after `trash`, the task is in `state.trash.tasks` and not in `state.tasks`; its prerequisite link is in `state.trash.links`, so the postrequisite is next up; a later `restore` (by HLC) puts both back; trashing a list moves the list, its tasks (`trashed: null`) and their links and subtasks into `trash`; a content edit to a trashed task applies to the trashed copy; `addLink` closing a cycle through a trashed task is refused (Review Focus 3), both in `Replica.addLink` (replica.ts:278) and through `linkCheckerFor` (the link dialog's check); in that combined graph trashed tasks count as **completed**, so a path through one never makes a new link "redundant"; a list editor's `trashTask` on a single-task grant is `forbidden`.
- [ ] **Step 3: Run** the domain and sync tests — fail. **Step 4: Implement**: `materialize` builds the full maps, then partitions (a task is trashed when its latest trash/restore op is `trash` or its list is trashed). **Step 5: Run** — pass, plus the existing sync, domain and app-core suites unchanged.
- [ ] **Step 6: Write the failing server acceptance tests** — `describe('Delete a task')`: `test("Trashed task doesn't block")`, `test('Trash is shared')` (bob, a list editor, trashes "Buy milk"; alice sees it in her trash state, `by` = bob, and can restore it), And `describe('Lists')`: `test('Delete a list with tasks')`, `test('Cannot delete the default list')` (`trash` on the default list is rejected `invalid`), `test('Restoring a task restores its list')` (lists.md). In `apps/server/test/trash.test.ts`: after restore a task is back with its links; a viewer's `trash` is `forbidden`; `deletePermanently` on a live task is `invalid`; an older `trash` arriving after a newer `restore` leaves the task restored; moving a task into a trashed list is refused.
- [ ] **Step 7: Run** `nix-shell --run 'pnpm test apps/server/test/acceptance/delete-task.acceptance.test.ts apps/server/test/trash.test.ts'` — fail. **Step 8: Implement** server checks and the trash columns (set from the op's HLC wall clock and author). **Step 9: Run** — pass, then the whole server suite.
- [ ] **Step 10: Commit** — "Trash in sync: trash and restore on tasks and lists, partitioned device state, server checks".

### Task 6: Convert a subtask to a task

**Files:**
- Modify: `apps/client/src/display/create-display.ts` (`CreateContext` adds `{ kind: 'fromSubtask'; taskId: Id; subtaskId: Id }`), `apps/client/src/forms/create-task.ts` (`CreateTarget.fromSubtask?: Id`), `apps/client/src/composables/useCreateDialog.ts`, the create dialog component it opens, `apps/client/src/components/TaskSubtasks.vue` (show Convert to task), `apps/client/src/shell/notices.ts`, `en-US.json`, `scenario-scope.json`
- Test: `apps/client/src/forms/create-task.test.ts` (or the existing test beside it), `apps/client/e2e/subtasks.acceptance.test.ts`

**Interfaces:**
- Consumes: `CreateTarget` as today (`listId`, `link: { taskId, side }`, `dates`), Task 3's `removeSubtask`.
- Behaviour: the dialog opens with the subtask's title, the original task's list (or the default list if the user can't add to it, as linked creation does) and its four date fields set (`schedule`, `duration`, `deadline`, `prioritizeDate`, where set), all editable. Saving runs, in one `UndoController.edit`: create, set dates, `addLink(new, original)` (the new task as prerequisite), `removeSubtask`. Any refusal rolls back all of it, as `createTask` already does. The notice is `subtaskConverted` naming the new task.

- [ ] **Step 1: Write the failing unit test**: `createTask` with `fromSubtask` set produces, in one held action, a task, a link with it as prerequisite of the original, and the subtask removed; `undo()` leaves the original with its subtask. Run, fail, implement, pass.
- [ ] **Step 2: Write the failing acceptance tests** — `test('Convert a subtask to a task')`, `test('Converted subtask is prefilled')` (the list "Travel" is shown, and the deadline instead of the tag, which arrives in plan 7: note it in the test's comment). Run, fail, implement, pass. Add both to the scope file.
- [ ] **Step 3: Commit** — "Convert a subtask into a prerequisite task, prefilled, as one Undo".

### Task 7: Permanent deletion and the 30-day purge

**Files:**
- Create: `apps/server/src/sync/purge.ts`, `apps/server/test/purge.test.ts`
- Modify: `packages/sync/src/operations.ts` (`feedEntrySchema` adds `{ id, kind: 'purge', record: RecordRef }`), `packages/sync/src/store.ts` (`purgeOps(ops, record)`: drops the record's own ops and its subtasks' ops, and **keeps** link ops; the server sends one `purge` entry per purged task, so a list's purge needs nothing more on the device), `packages/sync/src/replica.ts` (`applyEntries` handles `purge`), `ReplicaStore` (`purge(record, cursor)` in `MemoryStore` and `packages/device-store/src/sqlite-store.ts`), `packages/sync/src/state.ts` (`materialize` drops a link from current state when either end is unknown), `apps/server/src/sync/apply.ts`, `apps/server/src/routes/sync-pull.ts` (map `purge` rows like `forget` ones), `apps/server/src/app.ts` (start the job; `app.addHook('onClose', …)` clears its timer), `AppDeps` (`purgeIntervalMs?: number | null`, default 3,600,000; `null` disables the job, including its run at start, and the harness and e2e server pass `null`; the `onClose` hook clears the timer and awaits a run in flight; `notifier?` is already injectable), `apps/server/test/acceptance/harness.ts` (`startServer` creates a `notifier`, passes it to `buildApp` through `AppDeps.notifier`, builds `createFeedTransaction(database.db, notifier)` and hands it to `TestServer`'s constructor, which exposes `purgeExpired(now)`), `apps/server/test/e2e-server.ts` (passes `purgeIntervalMs: null`), `packages/device-store/test/store-contract.ts` (the `purge` contract, run for every store), the OpenAPI snapshot. `feed.kind` is `text`, so `'purge'` needs no migration.
- Test: `packages/device-store/test/store-contract.ts`, `packages/sync/test/replica.test.ts`, `apps/server/test/purge.test.ts`, `apps/server/test/acceptance/delete-task.acceptance.test.ts` (scenarios only)

**Interfaces:**
- Produces (server): `purgeRecord(tx: Tx, record: { type: 'task' | 'list'; id: Id }, now: Date): Promise<void>` — deletes current-state rows (the record; for a list, its tasks; their subtasks; links touching the purged tasks; grants and invitations on any of them, with a `forget` row for each grant to the users who held it), the purged records' and subtasks' rows in `operations`, and every `feed` row whose `op_seq` it deleted (`sync-pull.ts:59` throws on a feed row without its operation); keeps link `operations`; writes one `purge` feed row per purged list and task for every user in its audience before the purge. `purgeExpired(feedTransaction: FeedTransaction, now: Date): Promise<number>` purges everything trashed before `now − 30 days` through `purgeRecord` inside the feed transaction, so devices are notified after commit, and returns how many items. For an accepted `deletePermanently`, `applyOperation` inserts the operation row as usual, then calls `purgeRecord`, which deletes that row too, and skips the op fan-out (the `purge` rows cover it). `buildApp` runs `purgeExpired` once at start and every `purgeIntervalMs` (`setInterval(...).unref()`, cleared on close). The test harness exposes `server.purgeExpired(now)`.

- [ ] **Step 1: Write the failing sync tests**: `purgeOps` of a task keeps its link's ops and drops its subtasks'; after a `purge` entry the replica's `history(otherEnd)` still shows the link added, `state().links` doesn't have it, and no confirmed op of the purged task or its subtasks remains in the store (Review Focus 2, device half; rejected ops are kept). Run, fail, implement, pass.
- [ ] **Step 2: Write the failing server tests**: `purge.test.ts` — `purgeRecord` leaves no `operations` row for the task or its subtasks, keeps the link's, and writes `purge` rows to alice and bob; `purgeExpired` at `trashedAt + 30 days − 1 minute` purges nothing and at `+ 30 days` purges it. Acceptance — `describe('Delete a task')`: `test('Trash empties after 30 days')`, `test('Offline edits to a deleted task')` (bob's device offline edits "Buy milk"; alice deletes it permanently; bob reconnects; his edit is rejected `not-found` and listed in `rejected()`), `test('Emptying only removes your own trashed items')` (alice empties: her trashed item is purged, bob's stays), and, in `apps/server/test/purge.test.ts`, Review Focus 2 end to end (carol sees both ends when the link is made, goes offline; alice purges one end; carol reconnects; link gone, history kept), plus: pulling after a purge doesn't throw; a grant on a purged task is gone from the grantee's device.
- [ ] **Step 3: Run** — fail. **Step 4: Implement**, generating the migration. **Step 5: Run** the server and sync suites — pass.
- [ ] **Step 6: Commit** — "Permanent deletion: purge feed entry keeping link history, by hand and after 30 days".

### Task 8: Delete a task and a list from the app

**Files:**
- Modify: `apps/client/src/components/TaskDetailDialog.vue` (⋯ Delete), `apps/client/src/components/ListMenu.vue` (Delete), the parent hosting `ListMenu`'s events, `apps/client/src/shell/notices.ts` (`taskDeleted`, `listDeleted`), `apps/client/src/shell/placeholders.ts` (remove `deleteTask`, `deleteList`), `en-US.json`, `scenario-scope.json`
- Test: `apps/client/e2e/delete-task.acceptance.test.ts`, `apps/client/e2e/lists.acceptance.test.ts` (existing or new)

Behaviour: Delete in task detail's ⋯ (shown when the user may delete the task) holds `trashTask` with the notice "Moved "{title}" to the Trash · Undo" and closes the dialog. Delete in a list's ⋮ (owner only) holds `trashList` with "Moved "{title}" and its {count} tasks to the Trash · Undo", and if the user is on that list's preset, goes to Today. On the default list it does nothing but show the error notice "{title} is your default list, so it can't be deleted." (Rows have no menu yet, so deleting from a row waits for a row menu; the design's "and on task rows" is dropped for now and noted in open-items.)

- [ ] **Step 1: Write the failing acceptance tests** — `describe('Delete a task')`: `test('Delete a task')`, `test('Undo a delete')`, `test("Trashed tasks don't appear in search")`; `describe('Lists')`: the UI halves of "Delete a list with tasks" and "Cannot delete the default list" go in the existing server tests' scope only — in `apps/client/e2e/delete-task.test.ts`, a test that the default list's Delete shows the reason.
- [ ] **Step 2: Run** `nix-shell --run 'pnpm test:e2e e2e/delete-task.acceptance.test.ts'` — fail. **Step 3: Implement.** **Step 4: Run** — pass; add the scenarios to the scope file.
- [ ] **Step 5: Commit** — "Delete a task or a list: to the Trash with Undo".

### Task 9: The Trash page

**Files:**
- Create: `apps/client/src/display/trash-display.ts`, `apps/client/src/display/trash-display.test.ts`, `apps/client/src/pages/TrashPage.vue`
- Modify: `apps/client/src/router/routes.ts` (route `trash`), `apps/client/src/shell/navigation.ts` (Trash entry to the route), `apps/client/src/shell/commands.ts` (point the existing `go:trash`, :112, at the route), `apps/client/src/shell/placeholders.ts` (remove `trash`; the placeholder list loses its last plan 4 entry), `en-US.json`, `scenario-scope.json`
- Test: `apps/client/e2e/delete-task.acceptance.test.ts`, `apps/client/e2e/shell.test.ts` (the Trash entry now opens the page), `apps/client/src/shell/placeholders.test.ts` and `navigation.test.ts` (expectations)

**Interfaces:**
- Consumes: Task 5's `state.trash`, `daysLeft`, `trashGroups`, `canRestore`; Task 7's `deletePermanently`.
- Produces: `trashPageView(device, me, people, { now, timeZone, weekStart }): { groups: { key: 'today' | 'thisWeek' | 'earlier'; rows: TrashRow[] }[]; empty: boolean; ownCount: number }`, `TrashRow = { kind: 'task' | 'list'; id; title; listTitle?; taskCount?; trashedBy: string /* "You" or the person's name */; daysLeft; restorable; selectable; children?: TrashRow[] /* a list's tasks: restorable as the list, never selectable */ }`.

Behaviour, as the wireframe: groups Today, This week, Earlier, newest first; rows show title, list, who, "{n} days left", Restore; a list row is expandable to its tasks; dimmed rows for items the user can't restore, with no checkbox and a visually hidden reason; selecting rows shows a bar with Restore and Delete permanently; Empty Trash in the header. Delete permanently and Empty Trash confirm first ("Permanently delete {n} items? This can't be undone." / "Empty the Trash? This permanently deletes the {n} items you deleted. Items others deleted stay."). The empty state: "Deleted items stay here for 30 days." Restoring shows a plain notice, without Undo.

- [ ] **Step 1: Write the failing unit tests** for `trashPageView` (groups, a list with children, dimmed rows for a single-task editor, `ownCount` counting a list as one).
- [ ] **Step 2: Write the failing acceptance tests** — `test('Restore a task')` (from the page), `test('Empty the Trash')`, `test('Permanently delete one task')` (confirms first). Run, fail, implement, pass; add to the scope file.
- [ ] **Step 3: Screenshots**, desktop and phone, with a few items in each group and a dimmed row, compared with the Trash wireframe.
- [ ] **Step 4: Commit** — "Trash page: groups, restore, select, delete permanently, empty".

### Task 10: A trashed task opens read-only

**Files:**
- Create: `apps/client/src/components/TrashNotice.vue`
- Modify: `apps/client/src/display/task-detail-display.ts` (`taskDetailView` reads from `state.trash.tasks` when the task isn't live: `editable: false`, `trash: { daysLeft, restorable } | null`), `apps/client/src/components/TaskDetailDialog.vue`, `apps/client/src/components/TaskHistory.vue` (history rows label `trash` and `restore`: "Moved to the Trash", "Restored"), `en-US.json`, `scenario-scope.json`
- Test: `apps/client/src/display/task-detail-display.test.ts`, `apps/client/e2e/delete-task.acceptance.test.ts`

Behaviour: opening a trashed task (from the Trash page or its address) shows task detail with every control read-only and, at the top, "This task is in the Trash · {n} days left" with Restore when restorable. If the open task is trashed on another device, the dialog switches to this state as the change syncs in (Review Focus 4); a title being edited at that moment keeps its text until the user leaves the field, then saves to the trashed copy.

- [ ] **Step 1: Write the failing tests** — unit: `taskDetailView` for a trashed task. Acceptance: `test('Open a trashed task')`; plus, in `apps/client/e2e/delete-task.test.ts`, a test with two browser contexts for Review Focus 4. Run, fail, implement, pass; add the scenario to the scope file.
- [ ] **Step 2: Commit** — "Trashed tasks open read-only with Restore; history names trash and subtask changes".

### Task 11: Finish

**Files:**
- Modify: `docs/features/tasks/subtasks.md`, `docs/features/tasks/delete-task.md` (Status: Implemented), `docs/features/organization/lists.md` (stays Specified: changing the default list is open), `scenario-scope.json` (drop Implemented specs), `docs/open-items.md` (resume point; "Follow-ups from plan 4"; the dropped "delete from a row" note; the deferred link history for people who gain access to a surviving task after a purge, for plan 6), `docs/superpowers/specs/2026-12-15-v1-build-order-design.md` (nothing to change unless a piece moved)

- [ ] **Step 1: Run everything** — `nix-shell --run 'pnpm lint && pnpm typecheck && pnpm test && pnpm test:e2e && pnpm check:scenarios && pnpm check:licences'` and `nix-shell --run 'pnpm test:electron'`. All pass.
- [ ] **Step 2: Update the docs** as listed, then commit — "Plan 4 done: subtasks and the Trash implemented".
