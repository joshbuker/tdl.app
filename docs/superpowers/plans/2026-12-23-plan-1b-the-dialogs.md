# Plan 1b: the dialogs — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fill the frame with task detail as a dialog, the new create dialog, search and the command palette in one box, and Undo that holds each change until its notice is gone; finish the slice's lists, link reasons and completing with prerequisites.

**Architecture:** The replica gains a third group of operations, **held**, beside confirmed and outbox: part of the device's state, stored before shown, never pushed. An `UndoController` in `@tdl/app-core` owns the one held action (a replica group or a sharing request), its timer and its notice; screens only call it. Dialog state lives in the address (`?task=` and `?search=`) over whatever page is open. Search, duplicates and command matching share one module over MiniSearch.

**Tech Stack:** TypeScript, Vue 3 + Quasar 2 (Vite), Fastify + Drizzle + Postgres, SQLite on devices, MiniSearch, Vitest, Playwright (web and Electron), pnpm, inside `nix-shell`.

**Spec:** [Plan 1b design](../specs/2026-12-23-plan-1b-dialogs-design.md) (approved 2026-12-23); behaviour from [Edit a task](../../features/tasks/edit-task.md), [Create a task](../../features/tasks/create-task.md), [Search tasks](../../features/tasks/search-tasks.md), [Undo](../../features/tasks/undo.md), [Keyboard shortcuts](../../features/app/keyboard-shortcuts.md), [Lists](../../features/organization/lists.md), [Link tasks](../../features/dependencies/link-tasks.md), [Complete a task](../../features/tasks/complete-task.md), [Personalization](../../features/app/personalization.md); layout from the [screen map](../specs/2026-12-15-screen-map-design.md) and the wireframes it links. Decisions: [Client search](../../design-decisions/client-search.md), [List icons](../../design-decisions/list-icons.md). Read the design before Task 1.

## Global Constraints

- Develop and run everything inside `nix-shell`; install nothing globally. Commands are run as `nix-shell --run '<command>'` from the repository root.
- The protocol changes freely until v1: no `PROTOCOL_VERSION` bump, no migration of queued operations. Device-store schema changes get a generated Drizzle migration (`pnpm --filter @tdl/device-store drizzle-kit generate`, then `pnpm --filter @tdl/device-store bundle-migrations`).
- Business logic in `packages/*` or `apps/client/src/display|shell|forms/*.ts` with unit tests, never in `.vue` files.
- Every user-visible string is an i18n key in `apps/client/src/i18n/en-US.json` (`keys.test.ts` keeps passing).
- WCAG 2.2 AA: targets at least 24 px, a non-dragging alternative for every drag, focus moves into a dialog when it opens and back when it closes, the phone tab bar never hides a focused control or a notice.
- Phone layout below Quasar's `sm` breakpoint (600 px, `$q.screen.lt.sm`), as in 1a.
- Acceptance tests: `describe` title = the spec's title, test name = the scenario's title. Add each scenario to `scenario-scope.json` in the task whose test covers it.
- The look is Quasar's, lightly tuned toward the wireframes, only through brand colours, Sass variables and props ([Visual style](../../design-decisions/visual-style.md)). Each screen task ends with screenshots, desktop and phone, compared with its wireframe.
- An edit is stored before it's shown; held groups and held requests follow the same rule.
- Push stays before pull in `Replica.syncOnce`.
- Notice durations: slow 4500 ms, medium 3000 ms, fast 1500 ms. Error notices stay until dismissed.
- MiniSearch 7.3.0 or later. It clears the 7-day release-age gate on 2026-12-29; if Task 9 starts before then, build the module against its interface with the dependency added that day, without a release-age exception.
- Electron tests never open windows on the user's screen: only through `pnpm test:electron`.
- **Deviation from the design, recorded in Task 1:** a held group stored when the app closed is applied on the next start whatever its due time, so the stored group carries no due time. The Undo spec says "applied the next time the app opens"; a due time would only matter for resuming a notice after a quick reload, which the spec doesn't ask for.

## Review Focus

1. **Two quick actions in a row** (complete a task, then complete another before the first notice goes): the first is applied and synced, the second is held with its own notice, and Undo reverts only the second. Test in Task 2.
2. **A held change and a sync arriving together** (bob's edit to the same task comes in while alice's completion is held): alice's screen shows her held change on top of bob's, and after Undo shows bob's edit, not the old value. Test in Task 1.
3. **The session ends while a change is held** (revoked, or expired with the notice showing): a revoked device drops it with its data; an expired one keeps it, and applies it after logging in again. Test in Task 2.
4. **Reloading with a dialog open** (task detail two links deep, or search with text typed): the same task, or the same search, opens over the same page, and Back still works. Test in Task 6.
5. **Search while the index is still being built** (the palette opened right after starting on a phone): it answers from a plain title scan until the index is ready, without blocking typing. Test in Task 9.

---

## File structure

| File | Responsibility |
| --- | --- |
| `packages/sync/src/replica.ts`, `store.ts` | The held group, actions, applying and undoing |
| `packages/device-store/src/schema.ts`, `sqlite-store.ts`, `migrations.generated.ts` | Storing held operations |
| `packages/domain/src/settings.ts` | List order, default list, keep create dialog open, notice durations |
| `packages/domain/src/lists.ts` (new) | List colours, icons, contrast, ordering |
| `packages/domain/src/fields.ts`, `model.ts` | `list.color`, `list.icon` |
| `packages/domain/src/graph/progress.ts` (new) | Prerequisite progress, direct open prerequisites |
| `packages/app-core/src/undo.ts` (new), `app-controller.ts` | The Undo controller and its place in the app |
| `packages/app-core/src/search.ts` (new) | Search, duplicates and command matching over MiniSearch |
| `apps/client/src/shell/notices.ts`, `shortcuts.ts`, `commands.ts`, `dialogs.ts` (new) | Notice text, shortcut keys, the command list, dialog addresses |
| `apps/client/src/display/task-detail-display.ts`, `search-display.ts`, `create-display.ts` (new) | View models for the dialogs |
| `apps/client/src/components/NoticeHost.vue`, `TaskDetailDialog.vue`, `CreateTaskDialog.vue`, `SearchDialog.vue`, `CompleteBlockedDialog.vue`, `ListMenu.vue`, `ListStyleDialog.vue` (new) | The dialogs |
| `apps/server/test/acceptance/undo.acceptance.test.ts` (new), `apps/client/e2e/*.acceptance.test.ts` | Acceptance tests |

---

### Task 1: The held group in the replica

**Files:**
- Modify: `packages/sync/src/replica.ts`, `packages/sync/src/store.ts` (memory store too), `packages/device-store/src/schema.ts`, `packages/device-store/src/sqlite-store.ts`, `packages/device-store/src/migrations.generated.ts` (generated), `packages/app-core/src/app-controller.ts` (`setAccountSetting` passes `options` on), `docs/superpowers/specs/2026-12-23-plan-1b-dialogs-design.md` (add "Approved by the user on 2026-12-23." under its date, and the due-time deviation under "Undo and held changes")
- Test: `packages/sync/test/replica.test.ts` (also add the three new methods to `crashingStore` and its `Mutation` type), `packages/device-store/test/store-contract.ts` (`describeReplicaStore`, which runs against the Node driver, the web driver and Electron's SQL guard)

**Interfaces:**
- Produces (from `@tdl/sync`):

```ts
export type ActionId = Id;
export interface EditOptions { action?: ActionId }
export interface HeldGroup { action: ActionId; ops: Operation[] }
// StoredReplica gains: held: HeldGroup | null
// ReplicaStore gains:
putHeld(action: ActionId, ops: Operation[]): Promise<void>;   // appends, all or none
releaseHeld(): Promise<void>;                                   // held rows become pending, in order
dropHeld(): Promise<void>;
// Replica gains:
newAction(): ActionId;
heldAction(): ActionId | null;
applyHeld(): Promise<void>;
undoHeld(): Promise<void>;
// Every edit method takes `options?: EditOptions` last:
createList(title, options?), createTask(listId, title, notes = '', options?), setTaskField(..., options?),
moveTask(..., options?), addLink(pre, post, kind = 'hard', reason = '', options?), removeLink(id, options?),
setLinkField(..., options?), setListField(listId: Id, field: 'title' | 'color' | 'icon', value: unknown, options?),
setSetting(field, value, options?)   // and AppController.setAccountSetting(field, value, options?)
```

Only the `listOrder` and `defaultListId` settings are ever held (they're list changes the Undo spec covers); every other setting is written with no action, as "No Undo for settings" says. `createTask` gains `notes = ''` before `options`: check its callers (`PresetPage.vue`, `CouldntSyncPage.vue` through `copyRejected`, tests).

- [ ] **Step 1: Write the failing replica tests** in `replica.test.ts`, `describe('held changes')`:
  - `an edit with an action shows at once but isn't pushed`: `setTaskField(id, 'title', 'Stain fence', { action })` → `state().tasks.get(id).title === 'Stain fence'`, `heldAction() === action`, and after `sync()` the fake transport received no operation for it.
  - `applyHeld moves the group to the outbox and it syncs`.
  - `undoHeld drops the group: state, store and outbox are as before`.
  - `edits with the same action join one group` (complete B, then complete A, same action → one `undoHeld` reverts both).
  - `an edit with another action, or none, applies the held group first` (typing included).
  - `checks see held operations` (held link A→B, then `addLink(B, A)` is rejected as a cycle).
  - `a held group in storage is applied on open, before sync` (open a replica over a store whose `load()` returns `held` → `pending()` contains its ops, `heldAction() === null`).
  - Use `title` for `setListField` here; `color` and `icon` validate only from Task 4.
  - `a remote change under a held one`: bob's title change arrives through the feed while alice's held title is shown → alice sees hers; after `undoHeld`, bob's.
  - `wipe drops the held group`.
- [ ] **Step 2: Write the failing store tests** in `store-contract.ts`: `putHeld` then `load()` returns them under `held` and not `pending`; `releaseHeld` makes them pending after existing pending ops; `dropHeld` removes them; a failed `putHeld` stores none.
- [ ] **Step 3: Run them** — `nix-shell --run 'pnpm test packages/sync packages/device-store'`. Expected: FAIL (`newAction is not a function`, `putHeld is not a function`).
- [ ] **Step 4: Implement.** Device store: a nullable `held_action` text column on `pending_ops`; `load()` splits rows on it; `releaseHeld` sets it to null; `dropHeld` deletes rows where it's set; generate and bundle the migration; it must be a plain `ALTER TABLE … ADD COLUMN` (Electron's SQL guard rejects the `PRAGMA` statements a table rebuild emits). Memory store in `store.ts`: the same over its arrays. Replica: `emit(ops, options)` routes to `putHeld` when `options.action` is set, after `applyHeld()` if a group with another action is held; with no action it calls `applyHeld()` first, then `putPending` as today. `merged()` yields held operations after the outbox. `open()` calls `releaseHeld()` for a stored group and puts its ops in the outbox. `setListField` checks `can(access, userId, 'edit', listId)`-style list access as `createTask` does (`roleAllows(role, 'edit', 'list', list)`), and validates with `validateField('list', …)`.
- [ ] **Step 5: Run the tests** — same command. Expected: PASS. Then `nix-shell --run 'pnpm typecheck && pnpm lint'`.
- [ ] **Step 6: Commit** — `git commit -m "Sync: hold an action's operations until applied or undone"`.

### Task 2: The Undo controller

**Files:**
- Create: `packages/app-core/src/undo.ts`, `packages/app-core/test/undo.test.ts`, `apps/server/test/acceptance/undo.acceptance.test.ts`
- Modify: `packages/app-core/src/app-controller.ts`, `packages/app-core/src/index.ts`, `packages/domain/src/settings.ts` (`noticeDurationMs`), `scenario-scope.json`

**Interfaces:**
- Consumes: Task 1's `Replica` actions; `ServerApi.invite`, `removeGrant`; `KeyValue.get/set`.
- Produces:

```ts
// @tdl/domain
export function noticeDurationMs(d: Settings['noticeDuration']): 4500 | 3000 | 1500;
// @tdl/app-core
export interface NoticeText { key: string; params?: Record<string, string> }
export type HeldRequest =
  | { kind: 'invite'; target: ShareTarget; username: string; role: ShareRole }
  | { kind: 'removeGrants'; grantIds: Id[] };   // removing a collaborator, and leaving (the slice leaves by removing the user's own grants)
export type Held =
  | { kind: 'edit'; action: ActionId; notice: NoticeText }
  | { kind: 'request'; request: HeldRequest; notice: NoticeText };
export class UndoController {
  constructor(options: {
    replica: Replica; server: () => ServerApi; keyValue: KeyValue;
    durationMs: () => number; onError: (error: unknown) => void;
    timers?: { set(fn: () => void, ms: number): unknown; clear(handle: unknown): void };
  });
  held(): Held | null;
  onChange(listener: () => void): () => void;
  /** Runs one action's edits; holds them with `notice` if they produced any. */
  edit<T>(notice: NoticeText, run: (options: EditOptions) => Promise<T>): Promise<T>;
  /** Holds a sharing request, stored before it's shown. */
  request(request: HeldRequest, notice: NoticeText): Promise<void>;
  undo(): Promise<void>;
  apply(): Promise<void>;
  /** On start: makes a stored request left from the last run. */
  resume(): Promise<void>;
}
// AppState 'ready' gains: undo: UndoController
```

- [ ] **Step 1: Write the failing unit tests** in `undo.test.ts`, with fake timers:
  - `an edit is held for the notice duration, then applied` (`durationMs` 1500 → after 1499 ms `held()` is set; at 1500 ms it's null and the replica's outbox has the ops).
  - `an edit that fails validation holds nothing and shows no notice`.
  - `a new edit applies the held one, and only the new one can be undone` (Review Focus 1).
  - `undo cancels the edit and clears the timer`.
  - `a request is stored, shown as held, and made when applied`; `undo of a request never calls the server`.
  - `a request that fails when made reports the error` (`onError` called; `held()` null).
  - `resume makes a stored request`, `resume after an expired session waits until logged in again, then makes it`, and `a revoked session drops a stored request with the device's data`.
  - `a new edit applies a held request first, and a request applies a held edit first`.
- [ ] **Step 2: Write the failing acceptance tests** in `undo.acceptance.test.ts` (`describe('Undo')`), with two users' replicas and controllers against the test server, as the other files in `apps/server/test/acceptance/` do: "Undo an edit", "Undo a link", "Change applied once the notice is gone", "Undone change never syncs" (moving the task to another list; history has no entry), "Undo a list rename", "Undo removing a collaborator", "A new action applies the held one", "Held change kept when the app closes" (reopen the replica from the same store → the change is applied and bob sees it), "No Undo for settings", "Undo offline".
- [ ] **Step 3: Run them** — `nix-shell --run 'pnpm test packages/app-core apps/server/test/acceptance/undo'`. Expected: FAIL (`UndoController` not exported).
- [ ] **Step 4: Implement** `UndoController` in `undo.ts`: a stored request lives under the key-value key `undo.request` (`null` when none). `edit` calls `run({ action: replica.newAction() })` and holds only if `replica.heldAction()` is that action afterwards. In `app-controller.ts`: create it when the replica opens, with `durationMs` from the effective `noticeDuration`, call `resume()` after the first sync starts; `logOut` calls `undo.apply()` before counting unsynced changes (Review Focus 3); a revoked session's wipe drops it.
- [ ] **Step 5: Run the tests** — same command. Expected: PASS. Add the ten Undo scenarios to `scenario-scope.json`.
- [ ] **Step 6: Commit** — `git commit -m "App core: Undo controller holding edits and sharing requests"`.

### Task 3: Notices, the Undo shortcut and every write through Undo

**Files:**
- Create: `apps/client/src/shell/notices.ts`, `apps/client/src/shell/shortcuts.ts` (+ tests), `apps/client/src/components/NoticeHost.vue`, `apps/client/src/components/TitleField.vue`, `apps/client/e2e/undo.acceptance.test.ts`
- Modify: `apps/client/src/layouts/MainLayout.vue`, `TaskListView.vue`, `NewListInput.vue`, `PresetPage.vue`, `TaskPage.vue` (title, completion, links; the page itself goes in Task 6), `ShareDialog.vue`, `apps/client/src/display/sharing-display.ts` (held request overlay), `apps/client/src-electron/electron-main.ts` (close warning), `docs/features/tasks/undo.md` and `docs/features/app/personalization.md` (nothing to change unless a scenario's wording no longer fits)
- Test: `apps/client/src/shell/*.test.ts`, `apps/client/src/display/sharing-display.test.ts`

**Interfaces:**
- Consumes: Task 2's `UndoController`, `Held`, `NoticeText`.
- Produces:

```ts
// shell/notices.ts
export function noticeOf(held: Held): NoticeText;   // e.g. { key: 'undo.completed', params: { title } }
// shell/shortcuts.ts
export type ShortcutAction = 'undo' | 'search' | 'palette' | 'addTask';
export interface KeyLike { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }
export function shortcutFor(event: KeyLike, context: { typing: boolean; dialogOpen: boolean; mac: boolean }): ShortcutAction | null;
// display/sharing-display.ts: shareView(..., held: HeldRequest | null) gains invited: { username: string; role: ShareRole }[]
// for a held invite (shown "Invited, waiting to accept"), and leaves out people whose grants a held removeGrants names.
// A held invite to an unknown username fails only when made: the error notice then says "No account with that username".
// composable: useNotices(): { error(text: NoticeText): void }
```

- [ ] **Step 1: Write the failing unit tests**: `shortcutFor` — Ctrl+Z → `undo` only when not typing; Cmd+Z on mac; `/` → `search` when not typing; Ctrl+K → `palette` even while typing; `q` → `addTask` when not typing and no dialog open; nothing while another dialog the shortcut opened is open. `shareView` with a held `removeGrants` hides those people; with a held `invite` lists the username as "Invited, waiting to accept".
- [ ] **Step 2: Write the failing e2e tests** in `apps/client/e2e/undo.acceptance.test.ts`: `describe('Undo')` "No Undo for typing", "Warned when closing with a held change" (`page.on('dialog')` sees a `beforeunload` dialog), "Undo with a shortcut"; `describe('Personalization')` "Notification duration" (Fast: the notice is gone after 1.5 s and the change reaches the server), "Errors stay until dismissed".
- [ ] **Step 3: Run them** — `nix-shell --run 'pnpm test apps/client && pnpm test:e2e -- undo'`. Expected: FAIL.
- [ ] **Step 4: Implement.** `NoticeHost.vue` in `MainLayout`: one Quasar `Notify` with an Undo action while `undo.held()` is set (timeout 0, dismissed on change; the controller owns the timing), error notices with `timeout: 0` and a Dismiss action; positioned above the tab bar and floating +. A `useShortcuts` composable in `MainLayout` maps `shortcutFor` results (only `undo` now; the rest wired in Tasks 10 and 12). `beforeunload` while `undo.held()` is set; in Electron, the main process listens for `will-prevent-unload` and asks with `dialog.showMessageBoxSync` (Leave / Stay). Every write listed under "Files" goes through `undo.edit(notice, (o) => replica.…(…, o))` or `undo.request(…)`. `TitleField.vue` keeps the typed title locally and saves it on Enter or blur as one held edit (renames are one change); notes keep saving as typed, with no action.
- [ ] **Step 5: Run the tests** — same command, plus `pnpm test:e2e` in full (existing tests that checked a change on the server at once now wait for the notice, or use Fast). Expected: PASS. Add the five scenarios to `scenario-scope.json`.
- [ ] **Step 6: Screenshot** the notice, desktop and phone, over the tab bar and +; check it against the [empty states wireframe](../specs/wireframes/2026-12-15-empty-states.html)'s notice position and the screen map.
- [ ] **Step 7: Commit** — `git commit -m "Client: notices, Undo shortcut, and every change held for Undo"`.

### Task 4: List colour, icon, order and default list in the domain

**Files:**
- Create: `packages/domain/src/lists.ts`, `packages/domain/test/lists.test.ts`
- Modify: `packages/domain/src/model.ts`, `fields.ts`, `settings.ts`, `index.ts`, `packages/sync/src/state.ts` (materialize `color`, `icon`), `apps/server/test/acceptance/lists.acceptance.test.ts`, `scenario-scope.json`, `docs/features/organization/lists.md` (nothing to change unless wording no longer fits)

**Interfaces:**
- Produces (from `@tdl/domain`):

```ts
// model.ts: List gains color: string (hex, '' = none chosen) and icon: string ('' = default)
export const LIST_PALETTE: readonly string[];          // 12 hex colours
export const LIST_ICONS: readonly string[];            // about 40 names, e.g. 'inbox', 'home', 'briefcase'
export const DEFAULT_LIST_ICON = 'format-list-bulleted';
export function listColor(list: Pick<List, 'id' | 'color'>): string;   // its colour, or a palette colour chosen by hashing its ID
export function contrastText(hex: string): '#000000' | '#ffffff';     // whichever has the higher WCAG contrast
export function orderLists<T extends { id: Id; title: string }>(lists: T[], order: readonly Id[]): T[];
export function moveInOrder(order: readonly Id[], shown: readonly Id[], id: Id, toIndex: number): Id[];
export function effectiveDefaultListId(settings: Settings, me: { userId: Id; defaultListId: Id }, lists: ReadonlyMap<Id, List>): Id;
// settings.ts: Settings gains listOrder: Id[] (default []), defaultListId: Id | null (default null), keepCreateOpen: boolean (default true)
// fields.ts: 'list.color' (#abc or #aabbcc, stored lowercase), 'list.icon' (one of LIST_ICONS)
```

- [ ] **Step 1: Write the failing unit tests** in `lists.test.ts`: `listColor` stable for one ID and from `LIST_PALETTE`; `contrastText('#ffeb3b') === '#000000'`, `contrastText('#1a237e') === '#ffffff'`; `orderLists` puts ordered IDs first in that order, the rest after by title, ignoring order IDs of lists not passed; `moveInOrder` with lists missing from `order` (new or shared) places them where they're shown; `effectiveDefaultListId` falls back to `me.defaultListId` when the setting is null, names a missing list, or a list the user doesn't own. In `fields.test.ts`: `'#ABC'` → `'#abc'`; `'red'` rejected `invalid`; unknown icon rejected. In `settings.test.ts`: the three new fields' defaults and bad values falling back to defaults.
- [ ] **Step 2: Write the failing acceptance tests** in `lists.acceptance.test.ts` (`describe('Lists')`): "Duplicate list titles are allowed", "Rename a list", "Random color by default", "Color must be a hex code", "Reorder lists", "Choose a different default list" (up to "new tasks with no list go into Work"; "can be deleted" waits for plan 3: assert only that `effectiveDefaultListId` no longer names Inbox), "Shared list with the same title", "Order is per user", "List shows its next-up count", "Filter by list" if not already covered, and Next up's "Counts show next-up tasks" (`describe('Next up')`) if not already covered.
- [ ] **Step 3: Run them** — `nix-shell --run 'pnpm test packages/domain apps/server/test/acceptance/lists'`. Expected: FAIL.
- [ ] **Step 4: Implement** the functions and fields above. Authorization needs no change (list content fields other than `editorsCanShare` already need `edit`), but code that builds `List` objects does: add `color: ''` and `icon: ''` in `apps/server/src/sync/access-loader.ts`, `apps/server/src/sync/apply.ts`, `packages/domain/test/fixtures.ts`, `view.test.ts`, `access/visibility.test.ts`, and the client's `display/task-display.test.ts` and `preset-display.test.ts`.
- [ ] **Step 5: Run the tests** — same command, then `pnpm typecheck`. Expected: PASS. Add the scenarios to `scenario-scope.json`.
- [ ] **Step 6: Commit** — `git commit -m "Domain: list colours, icons, order and default list"`.

### Task 5: Lists in the UI

**Files:**
- Create: `apps/client/src/shell/list-icons.ts` (name → `@quasar/extras/mdi-v7` SVG, test that every `LIST_ICONS` name maps), `apps/client/src/components/ListMenu.vue`, `ListStyleDialog.vue`
- Modify: `apps/client/src/shell/navigation.ts` (order, icons, colours), `components/shell/AppSidebar.vue`, `pages/BrowsePage.vue`, `components/shell/NavigationEntry.vue`, `TaskListView.vue` (list chip), and every `me.defaultListId` reader, which uses `effectiveDefaultListId` instead: `display/preset-display.ts`, `composables/useApp.ts` (`navigationLists`), `display/sync-display.ts`, `pages/CouldntSyncPage.vue` (`copyRejected`), `packages/domain/src/presets.ts` (the Inbox preset's filter); `apps/client/e2e/lists.acceptance.test.ts` (new)

**Interfaces:**
- Consumes: Task 4's functions; Task 2's `undo.edit`; `Replica.setListField`, `setSetting`.
- Produces: `navigationLists(lists, defaultListId, order)` returns entries with `icon: string` (SVG for `q-icon :name`) and `color: string`. As in 1a, the default list is reached as the Inbox preset and isn't repeated under Lists: making Work the default moves Work into the Inbox slot and the old Inbox list joins Lists. *Planner's call; the design's "the sidebar marks which list is the default" is met by the Inbox slot.*

- [ ] **Step 1: Write the failing tests**: `navigation.test.ts` — lists in `listOrder`, the default marked, icon and colour per list. e2e `describe('Lists')` "Reorder lists": one test, through Move up (the non-dragging way); dragging in the sidebar is checked in `apps/client/e2e/lists.test.ts` (not an acceptance file, so its name needn't be a scenario's).
- [ ] **Step 2: Run them** — `nix-shell --run 'pnpm test apps/client && pnpm test:e2e -- lists'`. Expected: FAIL.
- [ ] **Step 3: Implement.** Each list's ⋮ (sidebar, Browse): Rename (inline, Enter saves, held), Colour and icon (`ListStyleDialog`: palette swatches, a hex box validated with `validateField`, icon grid; one held edit for both fields), Make default (only on lists the user owns; held `setSetting('defaultListId', id)`), Move up, Move down, Share (the slice's dialog), and Delete as a plan 3 placeholder in the registry. Drag to reorder with Quasar's touch-pan directive or native drag events, writing `listOrder` through `moveInOrder` as one held edit. Sidebar, Browse and task-row chips show the icon tinted with `listColor`, chip text in `contrastText`.
- [ ] **Step 4: Run the tests** — same command. Expected: PASS.
- [ ] **Step 5: Screenshot** sidebar, Browse, the ⋮ menu and the style dialog, desktop and phone, against the [navigation wireframe](../specs/wireframes/2026-12-14-navigation-v2.html).
- [ ] **Step 6: Commit** — `git commit -m "Client: list colours, icons, order and default list"`.

### Task 6: Task detail as a dialog

**Files:**
- Create: `apps/client/src/shell/dialogs.ts` (+ test), `apps/client/src/display/task-detail-display.ts` (+ test), `apps/client/src/components/TaskDetailDialog.vue`
- Modify: `apps/client/src/router/routes.ts` and `router/guards.ts` (`redirectFor` sends `tasks/:taskId` to `taskLinkPath(id, startPath(…))`, as it does for `home` and `listRedirect`; test in `guards.test.ts`), `components/TaskLinks.vue` and `pages/InvitationsPage.vue` (push `?task=` instead of linking to `/tasks/<id>`), `MainLayout.vue`, `TaskListView.vue` (rows open the dialog), `apps/client/e2e/fixtures.ts` (`openNewTask`), `apps/client/e2e/edit-task.acceptance.test.ts`, `task-pages.test.ts`, `docs/features/tasks/edit-task.md` (Status: Specified)
- Delete: `apps/client/src/pages/TaskPage.vue` (its pieces move into the dialog)

**Interfaces:**
- Produces:

```ts
// shell/dialogs.ts — dialog state in the query, over any route
export type DialogState = { kind: 'none' } | { kind: 'task'; taskId: Id } | { kind: 'search'; text: string };
export function dialogOf(query: Record<string, unknown>): DialogState;   // ?task=<id> or ?search=<text>
export function withDialog(query: Record<string, unknown>, dialog: DialogState): Record<string, string>;
export function taskLinkPath(taskId: Id, startPath: string): string;      // what /tasks/:id redirects to: startPath + ?task=
// The history entry's state carries dialogDepth: number (0 for the first dialog); Back shows when > 0.
// display/task-detail-display.ts
export function taskDetailView(state: DeviceState, me: Me, taskId: Id, people: ReadonlyMap<Id, Person>): TaskDetailView | null;   // people from the app core's names cache
```

- [ ] **Step 1: Write the failing unit tests**: `dialogOf`/`withDialog` round-trip; an invalid task ID gives `none`; `taskLinkPath` keeps the start page. `taskDetailView` gives title, notes, list, prerequisites and postrequisites (done ones flagged `done: true`), and `null` for a task the user can't see.
- [ ] **Step 2: Write the failing e2e tests** in `edit-task.acceptance.test.ts` (`describe('Edit a task')`): update "Rename a task", "Edit notes", "Navigate to a linked task" for the dialog; add "Go back along the chain", "Closing returns to the page" (scroll position of a long list kept), "Done linked tasks stay visible". In `task-pages.test.ts`: reload two links deep reopens the same task over the same page and Back still works (Review Focus 4); `/tasks/<id>` opens over the start preset; the phone layout is full screen and the browser's back closes from the first task.
- [ ] **Step 3: Run them** — `nix-shell --run 'pnpm test apps/client && pnpm test:e2e -- edit-task task-pages'`. Expected: FAIL.
- [ ] **Step 4: Implement** `TaskDetailDialog.vue`, mounted once in `MainLayout`, opened by `dialogOf(route.query)`. Choosing a linked task pushes `?task=<id>` with `dialogDepth + 1`; Back is `router.back()`; Close replaces the query without the dialog, going back `dialogDepth + 1` entries when the dialog's entries are on top. Layout per the B1 wireframes: left column title (`TitleField`), notes (markdown shown formatted, edited as text, as the slice does), Prerequisites, Postrequisites, then headings with "+ Add" placeholders for Subtasks, Comments, Activity (the slice's history list stays under Activity for now); right column the list (a picker; moving is a held edit). Header: Share, Copy link (`taskLinkPath` as an absolute URL), Show in graph and ⋯ › Delete (both placeholders in the registry, plans 5 and 3). Phones: `maximized`, attributes as chips with "+ Add", the list picker in a bottom sheet. Update `openNewTask` to open the row's dialog and return the ID from `?task=`.
- [ ] **Step 5: Run the tests** — same command, then all of `pnpm test:e2e`. Expected: PASS. Add the edit-task scenarios to `scenario-scope.json`.
- [ ] **Step 6: Screenshot** desktop and phone against the [desktop](../specs/wireframes/2026-12-14-task-detail-b1-v4.html) and [phone](../specs/wireframes/2026-12-14-task-detail-phone.html) wireframes.
- [ ] **Step 7: Commit** — `git commit -m "Client: task detail as a dialog over the page"`.

### Task 7: Linked tasks, reasons and progress

**Files:**
- Create: `packages/domain/src/graph/progress.ts`, `packages/domain/test/graph/progress.test.ts`
- Modify: `packages/domain/src/index.ts`, `task-detail-display.ts`, `TaskDetailDialog.vue`, `apps/client/src/components/TaskLinks.vue`, `apps/server/test/acceptance/link-tasks.acceptance.test.ts`, `apps/client/e2e/edit-task.acceptance.test.ts`

**Interfaces:**
- Produces:

```ts
export interface Progress { total: number; done: number; nextUp: number }   // nextUp counts among the open ones
export function prerequisiteProgress(g: Graph, taskId: Id): Progress;           // every prerequisite, directly or through others
export function openHardPrerequisites(g: Graph, taskId: Id): Id[];              // direct ones only, incomplete, kind 'hard'
// TaskDetailView gains progress: Progress | null (null when no prerequisites) and, per linked task, linkId, reason, done
```

`g` is `userGraph(...)`, so only visible tasks count.

- [ ] **Step 1: Write the failing tests**: `prerequisiteProgress` on the spec's example (12 prerequisites through a chain and a fan-in, 7 done → `{ total: 12, done: 7, nextUp: n }` with `n` computed by `nextUpTaskIds`); a task reached by two paths counted once; a loop doesn't hang. `openHardPrerequisites` skips soft, done, and indirect ones. Acceptance: "Progress of a task's prerequisites" (e2e, `describe('Edit a task')`), "Give a link a reason" (server acceptance, `describe('Link tasks')`), "Private prerequisite on a shared task" if `scenario-scope.json` doesn't list it yet.
- [ ] **Step 2: Run them** — `nix-shell --run 'pnpm test packages/domain && pnpm test:e2e -- edit-task'`. Expected: FAIL.
- [ ] **Step 3: Implement**: a walk over `incoming` links with a visited set. In the dialog: progress under the title ("7 of 12 done · 3 next up"), "1 open prerequisite" badge as the spec words it, each linked task with a ⋮ (Open, Edit reason, Unlink) and its reason beneath, formatted as markdown; Edit reason opens a small text dialog saving one held edit; Unlink is held.
- [ ] **Step 4: Run the tests** — same command. Expected: PASS. Add the scenarios to `scenario-scope.json`.
- [ ] **Step 5: Commit** — `git commit -m "Task detail: progress, link reasons and the linked-task menu"`.

### Task 8: Completing a blocked task

**Files:**
- Create: `apps/client/src/components/CompleteBlockedDialog.vue`, `apps/client/src/forms/complete-task.ts` (+ test)
- Modify: `TaskListView.vue`, `TaskDetailDialog.vue`, `apps/server/test/acceptance/complete-task.acceptance.test.ts`, `apps/client/e2e/complete-task.acceptance.test.ts` (new)

**Interfaces:**
- Consumes: `openHardPrerequisites`, `undo.edit`.
- Produces:

```ts
export type CompleteChoice = { kind: 'alone' } | { kind: 'completeToo'; ids: Id[] } | { kind: 'unlink'; ids: Id[] };
/** Completes the task as one held action, with the chosen prerequisites completed or unlinked too. */
export function completeTask(undo: UndoController, replica: Replica, taskId: Id, choice: CompleteChoice, now: () => string): Promise<Validated<void>>;
/** What completing needs first: nothing, or the warning listing these prerequisites. */
export function beforeCompleting(g: Graph, taskId: Id): { kind: 'complete' } | { kind: 'warn'; prerequisiteIds: Id[] };
```

- [ ] **Step 1: Write the failing tests**: `completeTask` with `completeToo` holds one action with both completions; Undo reverts both; `unlink` removes only the ticked links. Server acceptance (`describe('Complete a task')`): "Undo completion", "Complete prerequisites at the same time", "Undo reverts prerequisites completed with it". e2e: "Complete a blocked task" (warning names "A"; "Complete B" completes it alone), "Completed tasks are hidden but kept" if not covered.
- [ ] **Step 2: Run them** — `nix-shell --run 'pnpm test apps/client/src/forms apps/server/test/acceptance/complete-task && pnpm test:e2e -- complete-task'`. Expected: FAIL.
- [ ] **Step 3: Implement** the dialog: title "‹task› has N open prerequisites", a checkbox per prerequisite (all ticked), buttons Cancel, Unlink them, Complete them too, Complete "‹task›". The row checkbox and task detail's checkbox both use `beforeCompleting`. Marking a task incomplete never warns.
- [ ] **Step 4: Run the tests** — same command. Expected: PASS. Add the scenarios to `scenario-scope.json`.
- [ ] **Step 5: Screenshot** the warning, desktop and phone.
- [ ] **Step 6: Commit** — `git commit -m "Complete a blocked task, with its prerequisites as one action"`.

### Task 9: The search module

**Files:**
- Create: `packages/app-core/src/search.ts`, `packages/app-core/test/search.test.ts`, `apps/server/test/acceptance/search-tasks.acceptance.test.ts` (or `packages/app-core/test/search-tasks.acceptance.test.ts` if no server is needed — preferred)
- Modify: `packages/app-core/package.json` (`minisearch`), `packages/app-core/src/index.ts`, `docs/features/tasks/search-tasks.md` (Status: Specified)

**Interfaces:**
- Produces:

```ts
export interface TaskHit { taskId: Id; titleMatch: boolean; excerpt: { text: string; ranges: [number, number][] } | null; done: boolean }
export class TaskSearch {
  constructor(options?: { idle?: (fn: () => void) => void });
  /** Follows the state: adds, replaces and removes tasks that changed since the last call. */
  update(tasks: ReadonlyMap<Id, Task>): void;
  search(text: string, options: { includeDone: boolean; limit: number }): TaskHit[];
  titles(text: string, limit: number): TaskHit[];        // duplicates: titles only, open first, then done
}
export function matchCommands<T extends { id: string; label: string }>(text: string, commands: readonly T[]): T[];
```

- [ ] **Step 1: Run the dependency checks** — `nix-shell --run 'pnpm stats:packages minisearch'`; add `minisearch@^7.3.0` (see Global Constraints on the release-age gate); `pnpm check:licences`.
- [ ] **Step 2: Write the failing tests**: acceptance `describe('Search tasks')` "Find a task", "Tolerate typos", "Title matches rank first", "Create from search" (no hits → the caller offers "Add task ‹text›": test that `search` returns `[]` for it); `describe('Create a task')` "Completed tasks are suggested too" (`titles('gutters')` lists the done task after open ones, `done: true`). Unit: settings from [Client search](../../design-decisions/client-search.md) (edit distance 0/1/2 by word length, prefix, `AND`, title boost 3); excerpts find the matched words in long notes at word starts, case-folded; `update` after a rename finds the new title and not the old; a removed task disappears; before the idle build finishes, `search` answers from a title scan (Review Focus 5); `matchCommands('setings')` finds "Settings".
- [ ] **Step 3: Run them** — `nix-shell --run 'pnpm test packages/app-core'`. Expected: FAIL.
- [ ] **Step 4: Implement** over MiniSearch with fields `title` and `notes`, storing `done` and the record's last-seen object to detect changes; `discard` then `add` on change. Measure the build on the Android emulator with 5,000 tasks; if it blocks the UI for over 100 ms, build in chunks through `idle`, and record the measurement in [Client search](../../design-decisions/client-search.md).
- [ ] **Step 5: Run the tests** — same command. Expected: PASS. Add the scenarios to `scenario-scope.json`.
- [ ] **Step 6: Commit** — `git commit -m "App core: task search over MiniSearch"`.

### Task 10: The create dialog

**Files:**
- Create: `apps/client/src/display/create-display.ts` (+ test), `apps/client/src/components/CreateTaskDialog.vue`, `apps/client/e2e/create-task.acceptance.test.ts`
- Modify: `components/shell/AddTaskButton.vue`, `components/shell/AppSidebar.vue`, `MainLayout.vue` (`q`), `PresetPage.vue` (the slice's "New task" box goes; so update every test that types into it: `e2e/presets.test.ts` focus tests, `e2e/reload.test.ts`, `e2e/sharing.acceptance.test.ts` (a viewer now sees no + Add task on a list they can't add to), and `e2e-electron/desktop.acceptance.test.ts`, run with `pnpm test:electron` in this task), `apps/client/src/shell/placeholders.ts` (`addTask` removed), `apps/client/src/components/settings/*` (Tasks › "Keep the create dialog open", replacing its placeholder row), `apps/client/e2e/fixtures.ts`

**Interfaces:**
- Consumes: `TaskSearch.titles`, `effectiveDefaultListId`, `Settings.keepCreateOpen`, `undo.edit`.
- Produces:

```ts
export type CreateContext =
  | { kind: 'plain'; presetListId: Id | null }
  | { kind: 'linked'; taskId: Id; side: 'prerequisite' | 'postrequisite' };
export function createDefaults(context: CreateContext, state: DeviceState, me: Me, settings: Settings): { listId: Id };
// A route-less dialog opened through useCreateDialog(): { open(context: CreateContext): void }
```

- [ ] **Step 1: Write the failing tests**: `createDefaults` — the preset's list, else the default list; linked: the task's list, or the default list when the user can't add to it. e2e `describe('Create a task')`: "Create a task in the selected list", "Open a possible duplicate instead", "Rapid entry" (five titles typed with Enter between, all created, dialog still open), "Close after creating" (setting off). The slice's create scenarios stay as server acceptance tests in `apps/server/test/acceptance/create-task.acceptance.test.ts`; "Title is required" also gets a check in the dialog (Enter on an empty title adds nothing) in `apps/client/e2e/create-task.test.ts`.
- [ ] **Step 2: Run them** — `nix-shell --run 'pnpm test apps/client && pnpm test:e2e -- create-task'`. Expected: FAIL.
- [ ] **Step 3: Implement** per the wireframes: one box, title larger, a rule, notes smaller; Enter adds (held, with the task's title in the notice), Tab or Shift+Enter moves to notes; one chip, the list (picker; a bottom sheet on phones); matches listed below as you type (desktop) or at most three above the sheet with "+N more" (phone), choosing one opens its task detail. On phones a bottom sheet docked above the keyboard with the ⋯ menu, the chip row and an up-arrow save. Opens from + Add task, the phone's +, `q`, and (Task 12) search and the palette.
- [ ] **Step 4: Run the tests** — same command, and all of `pnpm test:e2e` (fixtures that typed into "New task" use the dialog). Expected: PASS. Add the scenarios to `scenario-scope.json`.
- [ ] **Step 5: Screenshot** desktop and phone (with the keyboard's space) against the [desktop](../specs/wireframes/2026-12-14-create-dialog-v2.html) and [phone](../specs/wireframes/2026-12-14-create-dialog-phone-v3.html) wireframes.
- [ ] **Step 6: Commit** — `git commit -m "Client: the create dialog"`.

### Task 11: Creating and linking from task detail

**Files:**
- Modify: `CreateTaskDialog.vue`, `create-display.ts`, `TaskDetailDialog.vue` ("+ Add prerequisite", "+ Add postrequisite"), `apps/client/src/components/AddLinkDialog.vue` (removed once unused), `apps/client/e2e/create-task.acceptance.test.ts`, `apps/server/test/acceptance/link-tasks.acceptance.test.ts`

**Interfaces:**
- Consumes: Task 10's `CreateContext` `linked`; `checkNewLinkFor`.
- Produces: `linkCandidates(hits: TaskHit[], context: Extract<CreateContext, { kind: 'linked' }>, state, me): { taskId: Id; disabled: LinkRejection['code'] | null }[]`.

- [ ] **Step 1: Write the failing tests**: `linkCandidates` disables the task itself, linked ones, cycles and redundant ones, each with its reason. Acceptance `describe('Link tasks')`: "Invalid candidates are shown disabled" (e2e), "Create and link in one step" (server acceptance: one held action; Undo removes both the task and the link).
- [ ] **Step 2: Run them** — `nix-shell --run 'pnpm test apps/client && pnpm test:e2e -- create-task'`. Expected: FAIL.
- [ ] **Step 3: Implement**: in `linked` context, matches are candidates (choosing one links it, held); Enter on an unmatched title creates the task in `createDefaults`'s list and links it, as one `undo.edit`.
- [ ] **Step 4: Run the tests** — same command. Expected: PASS. Add the scenarios to `scenario-scope.json`.
- [ ] **Step 5: Commit** — `git commit -m "Create and link in one step from task detail"`.

### Task 12: Search and the command palette

**Files:**
- Create: `apps/client/src/shell/commands.ts` (+ test), `apps/client/src/display/search-display.ts` (+ test), `apps/client/src/components/SearchDialog.vue`, `apps/client/e2e/search.acceptance.test.ts`
- Modify: `MainLayout.vue` (`/`, Ctrl+K), `components/shell/AppSidebar.vue` (Search), `apps/client/src/shell/navigation.ts` and `navigation.test.ts` (the Search tab opens `?search=` instead of `/placeholder/search`), `apps/client/src/shell/placeholders.ts` (`search` removed), `docs/features/app/keyboard-shortcuts.md` (the default shortcuts 1b sets: `/`, Ctrl+K, `q`, Ctrl+Z)

**Interfaces:**
- Consumes: `TaskSearch`, `matchCommands`, `dialogs.ts`, `placeholders.ts`, Task 10's `useCreateDialog`, Task 8's `completeTask`.
- Produces:

```ts
// ListName is navigation.ts's list entry type, exported in this task.
export interface CommandContext { route: string; presetId: PresetId | null; page: Page | null; openTaskId: Id | null; lists: ListName[]; settings: Settings }
export interface Command { id: string; labelKey: string; labelParams?: Record<string, string>; shortcut: string | null; group: 'go' | 'create' | 'page' | 'task' | 'app'; placeholder: boolean }
export function commandsFor(context: CommandContext): Command[];
export function searchView(text: string, hits: TaskHit[], lists: ListName[], commands: Command[], recent: { taskIds: Id[]; commandIds: string[] }, phone: boolean): SearchView;
// Recent tasks and commands: KeyValue keys 'recent.tasks' and 'recent.commands', at most 10 each, this device only.
```

- [ ] **Step 1: Write the failing tests**: `commandsFor` lists the agreed set (Go to each preset, list, Settings and each category, Invitations, Devices; Add task, New list; switch page, show or hide completed or blocked; with a task open: Complete or Mark incomplete, Move to list, Add prerequisite, Add postrequisite, Copy link; Switch theme, Log out), placeholder commands (Today, Upcoming, Trash, saved filters, Tree, Graph, Calendar) marked and opening their placeholder, and task commands only with a task open. `searchView`: groups tasks, lists, commands, then "Add task ‹text›" last; empty text shows recent items (commands only on desktop); on phones commands appear only when matched and shortcuts are hidden. e2e `describe('Keyboard shortcuts')`: "Open search", "Typing is not a shortcut", "Open the command palette while typing", "Run a command from the palette", "The palette shows shortcuts", "Jump to a task from the palette", "Recent items when empty"; and in `apps/client/e2e/search.test.ts` (not an acceptance file): choosing a task opens it and Back returns to the search with its text.
- [ ] **Step 2: Run them** — `nix-shell --run 'pnpm test apps/client && pnpm test:e2e -- search'`. Expected: FAIL.
- [ ] **Step 3: Implement** `SearchDialog.vue` opened by `?search=` (the text kept in the query with `replace` as it's typed): a centred dialog on desktop, full screen with the keyboard up on phones; arrow keys and Enter choose; "Include done" toggle; notes excerpts with the matched words marked. Choosing a task pushes `?task=` (Back returns to `?search=<text>`). The palette's Complete uses `beforeCompleting` and `completeTask`.
- [ ] **Step 4: Run the tests** — same command. Expected: PASS. Add the scenarios to `scenario-scope.json`.
- [ ] **Step 5: Screenshot** desktop (empty, typed, a notes match) and phone, against the [search and commands wireframe](../specs/wireframes/2026-12-14-search-and-commands.html).
- [ ] **Step 6: Commit** — `git commit -m "Client: search and the command palette in one box"`.

### Task 13: Docs, Electron and the full check

**Files:**
- Modify: `docs/features/tasks/create-task.md`, `search-tasks.md`, `undo.md` (Status: Implemented once all their scenarios pass), `docs/open-items.md` (resume point; the MiniSearch measurement; follow-ups), `apps/client/e2e-electron/desktop.test.ts` (closing with a held change asks first; not an acceptance file, since no scenario is named for it)

- [ ] **Step 1: Write the failing Electron test**: closing the window while a change is held shows the Leave/Stay question; Stay keeps the window and the held change.
- [ ] **Step 2: Run** — `nix-shell --run 'pnpm test:electron'`. Expected: FAIL, then PASS after fixing what Task 3 missed.
- [ ] **Step 3: Run everything** — `nix-shell --run 'pnpm lint && pnpm typecheck && pnpm test && pnpm check:scenarios && pnpm check:licences && pnpm test:e2e && pnpm test:electron'`. Expected: all pass; `check:scenarios` lists no 1b scenario without a test.
- [ ] **Step 4: Walk the Android emulator headless** (see [Building the apps](../../building-the-apps.md)): open task detail, Back gesture, create from the +, search, Undo a completion, then swipe the app away during a held change and reopen (it's applied).
- [ ] **Step 5: Update the docs**: mark Implemented specs; in `docs/open-items.md` replace the "Resume here" text with plan 1b's state and the next plan (plan 2, Dates); move deferred review findings to a "Follow-ups from plan 1b" section.
- [ ] **Step 6: Commit** — `git commit -m "Plan 1b: docs, Electron and the full check"`.
