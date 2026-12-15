# Plan 1a: the frame — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the slice's drawer with the whole app shell from the screen map (sidebar, phone tabs and Browse, header with page switcher, Settings page), with placeholders for everything not built yet, synced settings with per-device overrides, built-in presets, and other people's names.

**Architecture:** Settings are a fifth synced record kind (`settings`, ID = the user's ID, one content field per setting); device overrides live in the device's key-value store; resolving and validating settings, presets and name labels are framework-independent `@tdl/domain` modules. Names come from a new `POST /api/people` endpoint, cached on the device by `@tdl/app-core`. The Vue shell reads only resolved values from those modules.

**Tech Stack:** TypeScript, Vue 3 + Quasar 2 (Vite), Fastify + Drizzle + Postgres, Vitest, Playwright (web and Electron), pnpm, inside `nix-shell`.

**Spec:** [Plan 1a design](../specs/2026-12-15-plan-1a-frame-design.md); behaviour from [Personalization](../../features/app/personalization.md), [Filtering and sorting](../../features/views/filtering-and-sorting.md), [Sharing](../../features/app/sharing.md); layout from the [screen map](../specs/2026-12-15-screen-map-design.md). Read the design and screen map before Task 1.

## Global Constraints

- Develop and run everything inside `nix-shell`; install nothing globally. Commands below are run as `nix-shell --run '<command>'` from the repository root.
- The protocol changes freely until v1: no `PROTOCOL_VERSION` bump, no migration of queued operations, no server data migration beyond Drizzle schema changes (there are none in this plan).
- Business logic in `packages/*` or `apps/client/src/display|shell|forms/*.ts` modules with unit tests, never in `.vue` files.
- Every user-visible string is an i18n key in `apps/client/src/i18n/en-US.json` (`keys.test.ts` must keep passing).
- WCAG 2.2 AA: targets at least 24 px, the phone tab bar never hides a focused control, every control has an accessible name.
- Layout switches by width, not platform: below Quasar's `sm` breakpoint (600 px, `$q.screen.lt.sm`) the phone layout (tab bar, Browse, + button); at or above it the sidebar.
- Acceptance tests: one per scenario, `describe` title = the spec's title, test name = the scenario's title, in vitest or Playwright. Add each scenario to `scenario-scope.json` in the task whose test covers it.
- The look stays Quasar's default; no custom styling beyond what layout needs.
- Electron tests never open windows on the user's screen: only through `pnpm test:electron` (see `docs/building-the-apps.md`).
- The notice duration setting is stored in 1a (slow, medium, fast; default slow), but notices themselves arrive with Undo in plan 1b, which uses #3's durations (4500, 3000 and 1500 ms).
- Deviation from the design, recorded in Task 11: the third empty-state kind ("nothing for this page to draw") moves to plan 5, since no page in 1a draws a graph, tree or calendar; building it now would leave orphaned code (see `docs/lessons-from-previous-attempts.md`).

## Review Focus

1. **A synced setting with a value this build doesn't accept** (written by a newer build, or corrupted): the app uses the default for that setting and keeps working. Test in Task 1.
2. **What the app opens on points at a list that's gone** (deleted, unshared) or at a placeholder preset (Today, Upcoming in 1a): it opens Inbox instead. A tab pointing at a gone list opens Inbox too, but the Today and Upcoming tabs open their placeholder, as the sidebar's entries do, so the default tab bar doesn't have three tabs all opening Inbox. Tests in Tasks 1 and 6.
3. **Another user logs in on the same device:** they don't inherit the previous user's device overrides or cached names. Test in Task 5.
4. **The names endpoint can't be reached** (offline, error): people show as "Someone else", nothing blocks, and names arrive on a later attempt. Test in Task 5.
5. **Resizing across the breakpoint** (desktop window narrowed, tablet rotated): the route and open preset stay the same; only sidebar and tabs swap. Test in Task 6.

---

## File structure

| File | Responsibility |
| --- | --- |
| `packages/domain/src/settings.ts` (new) | Setting fields, defaults, validation, resolution with overrides, what the app opens on and where a tab goes |
| `packages/domain/src/presets.ts` (new) | Preset IDs and which tasks each built-in preset shows, with show/hide completed and blocked |
| `packages/domain/src/people.ts` (new) | `Person` and how a person is labelled |
| `packages/sync/src/operations.ts`, `state.ts`, `replica.ts` | The `settings` record kind, materialized settings, `Replica.setSetting` |
| `apps/server/src/sync/access-loader.ts`, `authorize.ts`, `apply.ts`, `routes/sync-push.ts` | Accepting settings operations for their own user only, fanning out to that user |
| `apps/server/src/routes/people.ts` (new) | `POST /api/people` |
| `packages/app-core/src/settings-store.ts`, `people-cache.ts` (new), `app-controller.ts`, `server-api.ts` | Device overrides, effective settings, names cache |
| `apps/client/src/shell/` (new) | Placeholder registry, navigation model, sounds, appearance — plain TS with tests |
| `apps/client/src/layouts/MainLayout.vue`, `components/shell/*.vue` (new) | Sidebar, tab bar, header, + button |
| `apps/client/src/pages/PresetPage.vue`, `BrowsePage.vue`, `PlaceholderPage.vue`, `SettingsPage.vue` (new) | The pages |
| `apps/client/src/display/preset-display.ts`, `settings-display.ts` (new) | View models for the preset page and Settings rows |

---

### Task 1: Settings in the domain

**Files:**
- Create: `packages/domain/src/settings.ts`, `packages/domain/test/settings.test.ts`, `packages/domain/test/personalization.acceptance.test.ts`
- Modify: `packages/domain/src/index.ts` (export), `scenario-scope.json`

**Interfaces:**
- Produces (all exported from `@tdl/domain`):

```ts
export const PAGES = ['list', 'calendar', 'tree', 'graph'] as const;
export type Page = (typeof PAGES)[number];
export type BuiltInPreset = 'inbox' | 'today' | 'upcoming' | 'shared' | 'all';
export type PresetId = BuiltInPreset | `list-${Id}`;
export type Tab = { kind: 'preset'; preset: PresetId; page: Page | null } | { kind: 'search' };
export interface PresetView { page: Page; showCompleted: boolean; showBlocked: boolean }
export interface Settings {
  pagesShown: Page[];            // always contains 'list'
  start: { preset: PresetId; page: Page | null };
  tabs: Tab[];                   // 0 to 4; Browse is implicit and always last
  theme: 'device' | 'light' | 'dark';
  textScale: 0.9 | 1 | 1.1 | 1.25 | 1.5;
  timeFormat: 'region' | '12h' | '24h';
  background: 'default' | 'black' | 'dark-red' | 'photo';
  noticeDuration: 'slow' | 'medium' | 'fast';
  sounds: boolean;
  presets: Record<string, PresetView>; // keyed by PresetId; from fields `preset.<PresetId>.page`, `.showCompleted`, `.showBlocked`
}
export const DEFAULT_SETTINGS: Settings;
export const DEFAULT_PRESET_VIEW: PresetView; // { page: 'list', showCompleted: true, showBlocked: true }
export function validateSetting(field: string, value: unknown): Validated<JsonValue>;
export function resolveSettings(account: ReadonlyMap<string, unknown>, overrides: ReadonlyMap<string, unknown>): Settings;
export function presetView(settings: Settings, preset: PresetId): PresetView;
export function shownPages(settings: Settings): Page[];
export function openTarget(choice: { preset: PresetId; page: Page | null }, settings: Settings, available: (preset: PresetId) => boolean): { preset: PresetId; page: Page };
```

Defaults: `pagesShown` all four; `start` `{ preset: 'today', page: null }`; `tabs` today, inbox, upcoming (each `page: null`), then `{ kind: 'search' }`; `theme` `'device'`; `textScale` 1; `timeFormat` `'region'`; `background` `'default'`; `noticeDuration` `'slow'`; `sounds` true; `presets` `{}`.

Setting fields are the keys of `Settings` except `presets`, plus three per preset: `preset.<PresetId>.page` (a `Page`), `preset.<PresetId>.showCompleted` and `preset.<PresetId>.showBlocked` (booleans). One field each, as the design says, so a page change on one device and a toggle on another never overwrite each other. `JsonValue` here is a plain JSON type declared in this module (the domain doesn't depend on `@tdl/sync`).

- [ ] **Step 1: Write the failing unit tests** in `settings.test.ts`:
  - `validateSetting('theme', 'dark')` is ok; `validateSetting('theme', 'blue')` fails with `{ field: 'theme', code: 'invalid' }`; `validateSetting('nope', 1)` fails with `unknown-field`.
  - `validateSetting('pagesShown', ['calendar'])` fails `invalid` (List can't be hidden); `['list', 'list']` fails (duplicates); `['graph', 'list']` is ok and normalized to canonical order `['list', 'graph']`.
  - `validateSetting('tabs', …)` accepts up to four tabs and rejects five; rejects a tab whose `page` isn't one of `PAGES`.
  - `validateSetting('preset.list-<uuid>.page', 'tree')` and `validateSetting('preset.inbox.showCompleted', false)` are ok; `'preset.inbox.page'` with `'kanban'` fails `invalid`; `'preset.bogus.page'` and `'preset.inbox.colour'` fail `unknown-field`. `resolveSettings` with only `preset.inbox.page = 'tree'` gives `presetView(s, 'inbox')` `{ page: 'tree', showCompleted: true, showBlocked: true }`.
  - `resolveSettings(new Map([['theme', 'light']]), new Map([['theme', 'dark']])).theme === 'dark'` (override wins); with no override `'light'`; with neither `'device'`.
  - **Review focus 1:** `resolveSettings(new Map([['theme', 'neon'], ['sounds', false]]), new Map())` gives `theme: 'device'` and `sounds: false` (an invalid value falls back to the default for that field only), and an invalid override falls back to the account's value.
  - `shownPages` returns `pagesShown` in `PAGES` order.
  - `openTarget({ preset: 'inbox', page: null }, s, () => true)` uses `presetView(s, 'inbox').page`; a fixed page wins over the remembered one; a fixed or remembered page not in `shownPages` gives `'list'`.
  - **Review focus 2:** `openTarget({ preset: 'list-<gone>', page: null }, s, (p) => p !== 'list-<gone>')` gives `{ preset: 'inbox', page: <inbox's remembered page> }`; the same for `'today'` when `available('today')` is false.

- [ ] **Step 2: Write the failing acceptance tests** in `personalization.acceptance.test.ts`, `describe('Personalization')`, each building `Settings` with `resolveSettings` and calling `openTarget` with `available = () => true`:
  - `Open on the last page used`: start `{ preset: 'upcoming', page: null }`, `preset.upcoming` page `'calendar'` → `{ preset: 'upcoming', page: 'calendar' }`.
  - `Open on a fixed page`: start `{ preset: 'upcoming', page: 'list' }`, `preset.upcoming` page `'calendar'` → page `'list'`.
  - `Hidden page falls back to List`: tab `{ kind: 'preset', preset: 'upcoming', page: 'calendar' }`, `pagesShown` `['list', 'tree', 'graph']` → page `'list'`.
  - `Tab with a fixed page`: tab `{ preset: 'upcoming', page: 'calendar' }`, `preset.upcoming` page `'list'` → page `'calendar'`.

- [ ] **Step 3: Run them to verify they fail**
  Run: `nix-shell --run 'pnpm vitest run packages/domain/test/settings.test.ts packages/domain/test/personalization.acceptance.test.ts'`
  Expected: FAIL, the module doesn't exist.

- [ ] **Step 4: Implement `packages/domain/src/settings.ts`** with the interfaces above. `validateSetting` returns the normalized value; `resolveSettings` runs `validateSetting` on each stored value (override first, then account) and takes the first valid one, else the default.

- [ ] **Step 5: Run the tests to verify they pass** (same command). Expected: PASS.

- [ ] **Step 6: Add the four scenarios to `scenario-scope.json`** under `"app/personalization.md"`, run `nix-shell --run 'pnpm typecheck && pnpm lint'`, and commit: `git commit -m "Domain: settings, their defaults, validation and resolution"`.

### Task 2: Presets and people in the domain

**Files:**
- Create: `packages/domain/src/presets.ts`, `packages/domain/src/people.ts`, `packages/domain/test/presets.test.ts`, `packages/domain/test/people.test.ts`, `apps/server/test/acceptance/filtering-and-sorting.acceptance.test.ts`
- Modify: `packages/domain/src/index.ts`, `scenario-scope.json`

**Interfaces:**
- Consumes: `PresetId`, `PresetView` (Task 1); `AccessData`, `listRole`, `visibleTaskIds`, `userGraph`, `nextUpTaskIds` (existing).
- Produces:

```ts
export function listPresetId(listId: Id): PresetId;           // `list-${listId}`
export function listIdOfPreset(preset: PresetId): Id | null;
export interface PresetInput { access: AccessData; tasks: Iterable<Task & { createdAt: string }>; links: Iterable<Link>; userId: Id; defaultListId: Id }
export interface PresetResult { tasks: (Task & { createdAt: string })[]; hiddenCount: number } // hiddenCount: tasks the preset matches that show/hide toggles hide
export function presetTasks(input: PresetInput, preset: Exclude<PresetId, 'today' | 'upcoming'>, view: PresetView): PresetResult;
export function spansLists(tasks: readonly Task[]): boolean;

export interface Person { id: Id; username: string; givenName: string; familyName: string }
export function fullName(p: Person): string;                  // "Alice Smith"
export function personLabel(p: Person, room: 'full' | 'short'): string; // full: "Alice Smith (@alice)", short: "Alice Smith"
```

Preset meanings (from Filtering and sorting): `inbox` = tasks in `defaultListId`; `list-<id>` = tasks in that list; `all` = every task the user can see; `shared` = tasks the user has a task grant on whose list they can't see (`listRole` null). Blocked = incomplete and not in `nextUpTaskIds(userGraph(...))`. Order, as the slice's list page does (`apps/client/src/display/task-display.ts`): incomplete tasks first, then `createdAt`, then ID. Today and Upcoming have no filter until plan 2, so the type excludes them.

- [ ] **Step 1: Write the failing unit tests**, adding builders for lists, grants and tasks with `createdAt` to `packages/domain/test/fixtures.ts` (it has none yet): each preset's membership as above; `showCompleted: false` hides completed tasks and counts them in `hiddenCount`; `showBlocked: false` hides a task whose hard prerequisite is incomplete; a soft prerequisite doesn't block; `spansLists` is false for one list and true for two; `personLabel` gives `"Alice Smith (@alice)"` and `"Alice Smith"`; `listIdOfPreset('inbox') === null`.

- [ ] **Step 2: Write the failing acceptance tests** in `filtering-and-sorting.acceptance.test.ts`, `describe('Filtering and sorting')`, using the server harness (`startServer`, `signUp`, `device`, `settle`, `ok`) and calling `presetTasks` on the device's state (`accessData(state)`, `state.tasks.values()`, `state.links.values()`):
  - `Inbox shows the default list`: "Buy milk" in the default list, "Paint fence" in "House" → Inbox shows only "Buy milk".
  - `Shared with me`: "bob" shares "Paint fence" (a task grant) with "alice", who can't see "House" → her `shared` preset has "Paint fence", and her state has no "House" list.
  - `Hide completed tasks`: "Buy milk" completed, `showCompleted: false` → not shown.
  - `Hide blocked tasks`: "Buy paint" before "Paint fence", "Buy paint" incomplete, preset `all`, `showBlocked: false` → "Paint fence" not shown, "Buy paint" shown.

- [ ] **Step 3: Run to verify they fail**
  Run: `nix-shell --run 'pnpm vitest run packages/domain/test/presets.test.ts packages/domain/test/people.test.ts apps/server/test/acceptance/filtering-and-sorting.acceptance.test.ts'`
  Expected: FAIL, modules missing.

- [ ] **Step 4: Implement `presets.ts` and `people.ts`** with the signatures above.

- [ ] **Step 5: Run to verify they pass** (same command). Expected: PASS.

- [ ] **Step 6: Add the four scenarios to `scenario-scope.json`** under `"views/filtering-and-sorting.md"`; typecheck, lint, commit: `git commit -m "Domain: built-in presets and people's labels"`.

### Task 3: Settings records, in sync and on the server

Sync and the server change together: adding `'settings'` to the record types breaks the server's exhaustive switches under `tsc -b` until the server handles it.

**Files:**
- Modify: `packages/sync/src/operations.ts`, `packages/sync/src/state.ts`, `packages/sync/src/replica.ts`, `apps/server/src/sync/access-loader.ts`, `apps/server/src/sync/authorize.ts`, `apps/server/src/sync/apply.ts`, `apps/server/src/sync/visibility.ts`, `apps/server/src/routes/sync-push.ts`, `apps/client/src/display/sync-display.ts` (+ test)
- Test: `packages/sync/test/state.test.ts`, `packages/sync/test/replica.test.ts` (add cases), `apps/server/test/push.test.ts`, `apps/server/test/pull.test.ts`, `apps/server/test/openapi.test.ts` snapshot, `apps/server/test/acceptance/personalization.acceptance.test.ts` (new)

**Interfaces:**
- Consumes: `validateSetting`, `resolveSettings`, `openTarget`, `listPresetId` (Tasks 1–2).
- Produces: `RecordRef['type']` includes `'settings'`; `DeviceState.settings: Map<string, JsonValue>` (the user's account settings, by field); `Replica.setSetting(field: string, value: unknown): Promise<Validated<void>>`, which validates with `validateSetting` and emits one content operation on `{ type: 'settings', id: <the replica's userId> }`. The harness's `server.device()` already returns a `Replica`, so tests call `setSetting` on it directly.

Server rules: content on `settings/<id>` is `ok` only when `id === userId`, else `not-found` (never `forbidden`, so it reveals nothing); any metadata change on a `settings` record is `invalid` (already true through `shapeErrors`: keep a test); values are checked with `validateSetting` (rejected `invalid` with field errors); the audience is exactly `[op.record.id]`, decided in `apply.ts` before `audienceOf`, which stays typed for the four shared kinds (narrow the type where `visibility.ts`'s `moveTask` case passes `op.record`); `loadAccess` returns empty access and `exists: false`; `loadVisibilityScope` returns null.

- [ ] **Step 1: Write the failing sync tests:**
  - `materialize`: two content operations on `{ type: 'settings', id: U }` for `theme` (HLC 1 `'light'`, HLC 2 `'dark'`) → `state.settings.get('theme') === 'dark'`, whatever the input order. No create operation is needed.
  - `Replica.setSetting('theme', 'dark')` puts one pending operation with `record: { type: 'settings', id: userId }` and `content: { field: 'theme', value: 'dark' }`, and the state shows it at once; `setSetting('theme', 'neon')` returns `{ ok: false }` and emits nothing.
  - `parseFeedEntry` accepts an `op` entry on a `settings` record (it was an unknown entry before).

- [ ] **Step 2: Write the failing server tests** in `push.test.ts`: a user's own `theme` is accepted; another user's settings record → `not-found`; `theme: 'neon'` → `invalid` with `[{ field: 'theme', code: 'invalid' }]`; a `createList` meta on a settings record → `invalid`. In `pull.test.ts`: the operation reaches the author's other session and no other user's feed (a user sharing a list with them included).

- [ ] **Step 3: Write the failing acceptance test** `Settings follow the user` (`describe('Personalization')`): alice's phone creates the list "Home" and sets `start` to `{ preset: listPresetId(home), page: null }`; after `settle`, a new device of hers (the laptop) resolves `openTarget(resolveSettings(state.settings, new Map()).start, …, () => true)` to `{ preset: listPresetId(home), page: 'list' }`.

- [ ] **Step 4: Run to verify they fail**
  Run: `nix-shell --run 'pnpm vitest run packages/sync apps/server/test/push.test.ts apps/server/test/pull.test.ts apps/server/test/acceptance/personalization.acceptance.test.ts'`
  Expected: the new cases FAIL.

- [ ] **Step 5: Implement**: add `'settings'` to `recordRefSchema`; `materialize` initializes `settings: new Map()` and `applyContent` sets `state.settings` for `type === 'settings'`; add `setSetting` beside `setTaskField`; the server rules above. The device store keeps operations as JSON, so it needs no change. The Couldn't sync page names a refused operation by its record's title (`sync-display.ts`); give a refused settings change the label "A setting" instead of the user's ID: add `titleKey: string | null` to `RejectedRow` and render it in `CouldntSyncPage.vue` when set.

- [ ] **Step 6: Run to verify they pass**, then the whole sync and server suites: `nix-shell --run 'pnpm vitest run packages/sync packages/device-store apps/server apps/client/src/display'`. Expected: PASS. The OpenAPI snapshot changes, because the pull response's record-type enum gains `settings`: update it and check the diff is only that.

- [ ] **Step 7: Add `Settings follow the user` to `scenario-scope.json`**; typecheck (`DeviceState` gained a field: fix object literals in tests, `apps/client/src/display/task-display.test.ts` among them), lint, commit: `git commit -m "Settings records: synced, for their own user only"`.

### Task 4: The people endpoint

**Files:**
- Create: `apps/server/src/routes/people.ts`, `apps/server/test/people.test.ts`
- Modify: `apps/server/src/app.ts` (register), `packages/app-core/src/server-api.ts` (client method), `packages/app-core/test/server-api.test.ts`

**Interfaces:**
- Consumes: `Person` (Task 2), `requireSession` (route pattern: see `routes/me.ts`).
- Produces: `POST /api/people`, body `{ ids: uuid[] }` (1 to 200 IDs), reply `{ people: Person[] }`; `ServerApi.people(ids: Id[]): Promise<Person[]>`. `username` is the display username, as `/me` returns it.

Who is answered: the caller; the owner of every list the caller has a role on (owner or list grant, or the list of a task granted to them); and the grantee of every grant the caller can see by `visibleRecords` (their own grants, and grants on lists they own and those lists' tasks). Any other ID is left out of the reply, the same as an unknown one.

- [ ] **Step 1: Write the failing tests** in `people.test.ts`: after alice shares "Home" with bob (editor), bob asking `[alice]` gets alice's `{ id, username: 'alice', givenName, familyName }`, and alice asking `[bob]` gets bob; carol, unrelated, asking `[alice]` gets `[]`; asking for your own ID answers you; with bob and carol both editors of alice's list, bob asking `[carol]` gets `[]` (bob can't see carol's grant); 201 IDs → 422 `invalid`; no session → 401.

- [ ] **Step 2: Run to verify they fail**: `nix-shell --run 'pnpm vitest run apps/server/test/people.test.ts'`. Expected: FAIL (404).

- [ ] **Step 3: Implement the route** with a Zod body and response schema, like `me.ts`, and `ServerApi.people` with a test against `fake-fetch.ts`.

- [ ] **Step 4: Run to verify they pass**, plus `apps/server/test/openapi.test.ts` (update its snapshot for the new route). Expected: PASS.

- [ ] **Step 5: Typecheck, lint, commit:** `git commit -m "Server: names of the people you share with"`.

### Task 5: Device overrides and names in the app core

**Files:**
- Create: `packages/app-core/src/settings-store.ts`, `packages/app-core/src/people-cache.ts`, `packages/app-core/test/settings-store.test.ts`, `packages/app-core/test/people-cache.test.ts`
- Modify: `packages/app-core/src/app-controller.ts`, `packages/app-core/src/index.ts`, `packages/app-core/test/app-controller.test.ts`

**Interfaces:**
- Consumes: `resolveSettings`, `validateSetting`, `Settings` (Task 1); `Person` (Task 2); `Replica.setSetting` (Task 3); `ServerApi.people` (Task 4); `KeyValue` (existing).
- Produces, on `AppController`:

```ts
settings(): Settings;                                   // effective: override, then account, then default
accountSetting(field: string): unknown;                 // the account's stored value, or undefined
deviceOverride(field: string): unknown;                 // this device's override, or undefined
setAccountSetting(field: string, value: unknown): Promise<Validated<void>>;
setDeviceOverride(field: string, value: unknown): Promise<Validated<void>>;
clearDeviceOverride(field: string): Promise<void>;
person(id: Id): Person | null;                          // null until known
requestPeople(ids: Id[]): void;                         // ask for names not yet known (e.g. history authors)
firstSync(timeoutMs: number): Promise<void>;            // resolves at once if the replica held data when opened; otherwise after its first pull completes, or after timeoutMs
```

`onChange` listeners fire after each of these changes. Overrides are stored under the key-value key `device-settings` (an object of field → value); names under `people` (an object of ID → `Person`). Both are cleared with the rest of the key-value store on logout (existing `clear()`).

The people cache asks for names whenever the replica's state holds a user ID it has no entry for: each list's `ownerId` and each grant's `userId`, plus IDs passed to `requestPeople(ids: Id[]): void` (for history authors). Requests are batched (one in flight at a time; IDs that come in meanwhile go in the next), and a failed request is retried on the next state change or when sync next succeeds, never in a loop. IDs the server leaves out are not asked again until the app restarts.

- [ ] **Step 1: Write the failing tests:**
  - Settings store: an override wins over the account's value; `clearDeviceOverride` falls back to it; an invalid override is refused with field errors; overrides survive reopening the controller on the same `MemoryKeyValue`.
  - **Review focus 3:** after `logOut()` and logging in as another user on the same key-value store, `deviceOverride('theme')` is undefined and `person(<previous collaborator>)` is null.
  - People cache: a grant to bob in the state triggers one `people([bob])` request, then `person(bob)` returns him; a second state change doesn't ask again.
  - `firstSync(5000)` resolves at once for a replica that held data when opened; for an empty one, when its first sync attempt ends, whether it succeeded or failed (offline makes it end at once); when the session has ended and `goLive` doesn't sync; and after the timeout when a pull never answers.
  - **Review focus 4:** with `people` rejecting (offline), `person(bob)` stays null, no error escapes, and no request repeats until the next state change; once it succeeds, `person(bob)` is set and listeners fire.

- [ ] **Step 2: Run to verify they fail**: `nix-shell --run 'pnpm vitest run packages/app-core'`. Expected: new cases FAIL.

- [ ] **Step 3: Implement** `SettingsStore` and `PeopleCache` as classes the controller owns. `KeyValue` is async but the getters above are sync, so each keeps an in-memory copy: load both in `open(me)`, after the existing different-user `keyValue.clear()` and before `setState({ kind: 'ready', … })`, and reset them in `wipe()`. (`openStorage()` is memoized and never closed, and `close()` also runs from `wipe()` and after every `Replica.open`, so neither is the place for this.) `firstSync`'s promise is created in `open()`, since it's asked for as soon as the state is ready, before `goLive` starts syncing. It is for the home redirect on a brand-new device (Task 6), so that a fresh login opens where the account says instead of always on Inbox.

- [ ] **Step 4: Run to verify they pass.** Expected: PASS.

- [ ] **Step 5: Typecheck, lint, commit:** `git commit -m "App core: device overrides and a names cache"`.

### Task 6: The shell: placeholders, sidebar, tabs, Browse, header

**Files:**
- Create: `apps/client/src/shell/placeholders.ts`, `apps/client/src/shell/placeholders.test.ts`, `apps/client/src/shell/navigation.ts`, `apps/client/src/shell/navigation.test.ts`, `apps/client/src/components/shell/AppSidebar.vue`, `AppTabBar.vue`, `AppHeader.vue`, `AddTaskButton.vue`, `apps/client/src/pages/BrowsePage.vue`, `apps/client/src/pages/PlaceholderPage.vue`, `apps/client/e2e/shell.test.ts`
- Create also: `apps/client/src/pages/PresetPage.vue` (thin in this task; Task 7 completes it)
- Modify: `apps/client/src/layouts/MainLayout.vue`, `apps/client/src/router/routes.ts`, `apps/client/src/router/guards.ts` (+ its test), `apps/client/src/boot/app.ts` (guard wiring), `apps/client/src/pages/ListPage.vue` (no own heading), `apps/client/src/pages/InvitationsPage.vue` (navigates with `presetPath`), `apps/client/src/i18n/en-US.json`, `apps/client/e2e/fixtures.ts`, `apps/client/e2e-electron/fixtures.ts`, and the slice e2e tests named in Step 4

**Interfaces:**
- Consumes: `AppController.settings()`, `person()` (Task 5); `openTarget`, `presetView`, `shownPages`, `listPresetId` (Tasks 1–2).
- Produces:

```ts
// shell/placeholders.ts
export interface Placeholder { labelKey: string; plan: string } // plan: e.g. '1b', '2', '5'
export const PLACEHOLDERS: Record<PlaceholderKey, Placeholder>;
export type PlaceholderKey = 'today' | 'upcoming' | 'calendar' | 'tree' | 'graph' | 'search' | 'addTask'
  | 'savedFilters' | 'tags' | 'trash' | 'notifications' | 'quickFilters' | 'sort'
  | 'settings.account.profile' | 'settings.account.password' | 'settings.account.twoStep' | 'settings.account.delete'
  | 'settings.language' | 'settings.timeZone' | 'settings.notifications' | 'settings.tasks'
  | 'settings.shortcuts' | 'settings.integrations' | 'settings.importExport' | 'settings.server' | 'settings.admin';
export function isAvailablePreset(preset: PresetId, lists: ReadonlyMap<Id, unknown>): boolean; // false for today, upcoming, and lists not in the map

// shell/navigation.ts
export function presetPath(preset: PresetId, page: Page): string;   // `/presets/${preset}/${page}`
export function startPath(settings: Settings, lists: ReadonlyMap<Id, unknown>): string;
export function tabPath(tab: Tab, settings: Settings, lists: ReadonlyMap<Id, unknown>): string; // search tab → '/placeholder/search' in 1a; Today and Upcoming → their `/presets/<id>/<page>` (the placeholder); a gone list → Inbox
export function homePath(controller: Pick<AppController, 'settings' | 'state'>): string; // startPath with the lists read from controller.state() at call time
export interface SidebarEntry { key: string; labelKey: string | null; label: string | null; path: string; placeholder: boolean }
export function sidebarSections(settings: Settings, lists: Iterable<{ id: Id; title: string }>): { presets: SidebarEntry[]; savedFilters: SidebarEntry[]; lists: SidebarEntry[]; tags: SidebarEntry[]; bottom: SidebarEntry[] };
export function browseEntries(settings: Settings, lists: Iterable<{ id: Id; title: string }>): SidebarEntry[]; // the sidebar minus presets already in the tabs, plus Edit tabs
```

Routes: `/` redirects to `startPath`; `/presets/:presetId/:page` goes to `PresetPage`, which in this task shows the slice's `ListPage` for Inbox (the default list) and list presets, and `PlaceholderPage` for everything else (Task 7 replaces it); `/lists/:listId` redirects to `/presets/list-<id>/<remembered page>` unconditionally, without `isAvailablePreset`, so a list accepted moments ago and not yet synced isn't bounced to Inbox; `/browse`; `/placeholder/:key`; the slice's `tasks/:taskId`, `couldnt-sync`, `invitations`, `settings/devices` (until Task 8), `login`, `signup` stay.

The home redirect needs the controller. New signatures, with `boot/app.ts` passing `() => homePath(controller)` and `() => controller.firstSync(5000)`:
- `redirectFor(state, to, home: () => string)`;
- `createAuthGuard(state, home: () => string, firstSync: () => Promise<void>)`;
- `followState(state, currentRoute, go, home: () => string, firstSync: () => Promise<void>)`.

Logging in moves off `/login` through `followState`, not the guard (see the comment in `LoginPage.vue`), so both await `firstSync()` before a home redirect; `followState` then re-reads `currentRoute()` and the state and recomputes `redirectFor`, so a user who has already moved on during the first sync stays put (`e2e/login-pages.test.ts`, "moving on after signing up/logging in, during the first sync, stays put"). The page shows the existing spinner meanwhile. A brand-new device thus opens where the account says. Update `guards.test.ts`: "logging in on the login page goes to the default list" now awaits `firstSync` instead of one `nextTick()`, and "waits while the app is open in another tab" expects `/presets/inbox/list`.

The `/lists/:listId` redirect needs the remembered page from `controller.settings()`, so it lives in the guard, after its existing wait for the starting state, not as a static `redirect:` in `routes.ts`.

The layout follows the screen map's "The app shell": sidebar order + Add task and Search; Inbox, Today, Upcoming, Shared with me, All tasks; saved filters; lists (with the slice's "New list" input moved here); tags; Invitations (with its count), Trash, Settings. Header: the preset's name, the page switcher (List, Calendar, Tree, Graph, limited to `shownPages`), Sort (placeholder), ⋯, the sync status (the slice's `SyncStatus`, at every width: tests find it as "Sync status"), and the bell (placeholder). The header's preset name is the page's only heading naming the preset (an `h1`); page bodies, `ListPage` included, don't repeat it, so `getByRole('heading', { name: 'Inbox' })` still finds exactly one. The sidebar is a `QDrawer` with `:breakpoint="599"` (its default, 1023, would hide it between 600 and 1023 px, where the tab bar doesn't show either; the Electron window is 1000 px wide). Phones: tab bar from `settings().tabs` plus Browse; the + button above it (placeholder in 1a, 1b makes it the create dialog). The slice's user menu goes; its Devices and Log out entries move to the header's ⋯ menu (Devices still opening `/settings/devices`), and Task 8 adds both to Settings → Account. Each placeholder, used, opens `PlaceholderPage`, which says the feature isn't built yet (and which plan builds it) and offers a way back.

- [ ] **Step 1: Write the failing unit tests**: `tabPath` for the default Today tab is `/presets/today/list`, and for a tab on a gone list `/presets/inbox/list`; `PLACEHOLDERS` keys snapshot (so adding or removing one is a visible diff); `isAvailablePreset('today', …) === false`; `startPath(DEFAULT_SETTINGS, lists)` is `/presets/inbox/list` (Today is a placeholder); a start on `list-<id>` with the list present gives `/presets/list-<id>/list`; `sidebarSections` order as above, with Today and Upcoming marked `placeholder: true`; `browseEntries` omits presets that are tabs and always ends with Settings.

- [ ] **Step 2: Run to verify they fail**: `nix-shell --run 'pnpm vitest run apps/client/src/shell'`. Expected: FAIL.

- [ ] **Step 3: Implement `placeholders.ts` and `navigation.ts`**; run the tests to PASS.

- [ ] **Step 4: Build the layout components, routes and guards.** Update `guards.ts` and its tests as above. Update the tests the shell moves controls under, changing only how they reach a control or which URL they expect:
  - `e2e/fixtures.ts`: `defaultListUrl` becomes `/\/presets\/inbox\/list$/`; `createList` uses the sidebar's "New list" input (open Browse first on a phone viewport); `acceptInvitation`'s URL check becomes `/\/(presets|tasks)\//`.
  - `e2e-electron/fixtures.ts`: `defaultListUrl` becomes `/#\/presets\/inbox\/list$/`.
  - `login.acceptance.test.ts` (Revoke a lost device), `task-pages.test.ts` and `login-pages.test.ts`: Devices and Log out are in the header's ⋯ menu instead of the user menu.

- [ ] **Step 5: Write `e2e/shell.test.ts`** (not an acceptance file): on desktop the sidebar shows every entry in order and Trash opens the placeholder page naming its plan; on a 390×844 viewport the tab bar shows Today, Inbox, Upcoming, Search, Browse and Browse lists Settings; **Review focus 5:** on `/presets/list-<id>/list`, resizing from 1280 to 390 px wide and back keeps the URL and the list heading, swapping the sidebar for the tab bar.

- [ ] **Step 6: Run the client unit tests, the web e2e suite and the Electron suite**: `nix-shell --run 'pnpm vitest run apps/client && pnpm test:e2e && pnpm test:electron'`. Expected: PASS, the slice's tests included.

- [ ] **Step 7: Commit:** `git commit -m "Client: the app shell with placeholders"`.

### Task 7: Preset pages

**Files:**
- Create: `apps/client/src/components/TaskListView.vue`, `apps/client/src/components/EmptyState.vue`, `apps/client/src/display/preset-display.ts`, `apps/client/src/display/preset-display.test.ts`, `apps/client/e2e/presets.acceptance.test.ts`
- Modify: `apps/client/src/pages/PresetPage.vue` (from Task 6), `apps/client/src/display/task-display.ts`, `apps/client/src/router/routes.ts`, `apps/client/src/i18n/en-US.json`, `scenario-scope.json`; remove `apps/client/src/pages/ListPage.vue` once `PresetPage` covers it

**Interfaces:**
- Consumes: `presetTasks`, `spansLists`, `presetView` (Tasks 1–2); `AppController.setAccountSetting` (Task 5); `PLACEHOLDERS`, `presetPath` (Task 6).
- Produces:

```ts
// display/preset-display.ts
export interface PresetPageView {
  titleKey: string | null; title: string | null;        // a built-in preset's key, or a list's title
  rows: TaskRow[];                                      // existing TaskRow, plus `list: { id: Id; title: string } | null` when spansLists
  empty: { kind: 'nothing'; messageKey: string } | { kind: 'filtered'; hiddenCount: number } | null;
  addToListId: Id | null;                               // where the "New task" input adds: the list, or the default list for Inbox; null elsewhere
  sharedBy: Id | null;                                  // the list's owner, when it isn't the user
  content: 'found' | 'loading' | 'not-found';           // as the slice's `pageContent`: a list not synced yet shows the spinner, not "not found"
}
export function presetPageView(state: DeviceState, me: Me, preset: Exclude<PresetId, 'today' | 'upcoming'>, view: PresetView): PresetPageView;
```

`PresetPage` shows `TaskListView` for `page === 'list'` and `PlaceholderPage` for the others; Today and Upcoming show their placeholder on every page. Switching page in the header saves `preset.<id>.page` with `setAccountSetting`. The ⋯ menu has "Show completed tasks" and "Show blocked tasks" toggles, saving `preset.<id>.showCompleted` and `preset.<id>.showBlocked`. From `ListPage`, which this task removes, two things move: the Share button goes to the header for list presets when `listControls(...).share`, opening `ShareDialog` (its `left` event goes to `/`); the "New task" input and its error alert go to `PresetPage`, adding to `addToListId` and shown only when it isn't null. The tests that click Share (`e2e/fixtures.ts` `invite`, `sharing.acceptance.test.ts`, `sharing-pages.test.ts`, `offline.acceptance.test.ts`) must keep passing unchanged. Empty states: "nothing there" with a message per preset (Inbox: "Your Inbox is empty. New tasks land here until you sort them into lists.", with the "New task" input focused), and "filtered" saying how many tasks are hidden, with Reset, which restores `showCompleted` and `showBlocked` to their defaults. A shared list's header says who shares it (the owner's short label, from Task 10; "Someone else" until then).

- [ ] **Step 1: Write the failing unit tests** for `presetPageView`: `content` is `loading` for a list not in the state before the first sync, and `not-found` after it; Inbox's title key and `addToListId === me.defaultListId`; a list preset's title is the list's; All tasks rows carry `list` when tasks span two lists and not when they're all in one; `empty` is `nothing` with no tasks, and `filtered` with `hiddenCount: 1` when the only task is completed and `showCompleted` is false. In `presets.acceptance.test.ts` (not a scenario test), switching Inbox to Calendar and reloading opens Inbox on Calendar's placeholder, so the remembered page persists.

- [ ] **Step 2: Write the failing acceptance test** `Tasks show their list across lists` (`describe('Filtering and sorting')`, Playwright): "Buy milk" in "Groceries", "Paint fence" in "House"; on All tasks each row shows its list's name.

- [ ] **Step 3: Run to verify they fail**: `nix-shell --run 'pnpm vitest run apps/client/src/display/preset-display.test.ts'` and the e2e test. Expected: FAIL.

- [ ] **Step 4: Implement** `preset-display.ts`, `TaskListView` (the slice's list rows, checkboxes and next-up badges, moved from `ListPage`), `EmptyState`, and the full `PresetPage`, replacing Task 6's thin one. `content` reuses `pageContent` from `sync-display.ts`, so accepting an invitation and landing on the list before it has synced still shows the spinner (`sharing.acceptance.test.ts` relies on it).

- [ ] **Step 5: Run the client unit tests and the e2e suite**. Expected: PASS.

- [ ] **Step 6: Add the scenario to `scenario-scope.json`; commit:** `git commit -m "Client: preset pages with remembered pages and empty states"`.

### Task 8: The Settings page and navigation settings

**Files:**
- Create: `apps/client/src/pages/SettingsPage.vue`, `apps/client/src/components/settings/*.vue` (one per category with real rows: `AccountSettings.vue`, `AppearanceSettings.vue`, `NavigationSettings.vue`, plus `SettingRow.vue` and `TabEditor.vue`), `apps/client/src/display/settings-display.ts`, `apps/client/src/display/settings-display.test.ts`, `apps/client/e2e/personalization.acceptance.test.ts`
- Modify: `apps/client/src/router/routes.ts` (`/settings/:category?`; `/settings/devices` now redirects to `/settings/account`), `apps/client/src/pages/DevicesPage.vue` (becomes a section of Account), the header's ⋯ menu (Devices opens Settings → Account), `apps/client/e2e/login.acceptance.test.ts` and `task-pages.test.ts` (Devices is reached through Settings → Account; the expected URL becomes `/settings/account`; in Revoke a lost device, scope `getByText('This device')` to the devices section, since the Account | This device switch now also says it), `apps/client/src/i18n/en-US.json`, `scenario-scope.json`

**Interfaces:**
- Consumes: `AppController` settings methods (Task 5); `shownPages`, `validateSetting` (Task 1); `PLACEHOLDERS` (Task 6).
- Produces:

```ts
// display/settings-display.ts
export type SettingsMode = 'account' | 'device';
export const SETTINGS_CATEGORIES: readonly { key: string; labelKey: string; adminOnly?: true }[]; // the screen map's order
export interface SettingRowView {
  value: unknown;                                       // what the row's control shows
  overriddenHere: boolean;                              // account mode: "This device uses its own value" note
  followsAccount: boolean;                              // device mode: "Same as account"
  accountValue: unknown;                                // device mode: shown beneath when overridden, with "Use account"
}
export function settingRowView(mode: SettingsMode, field: string, controller: Pick<AppController, 'accountSetting' | 'deviceOverride' | 'settings'>): SettingRowView;
export function fixedPageOptions(settings: Settings): (Page | null)[]; // null = "Last used", then shownPages
```

The page follows the screen map's Settings section. Desktop: categories on the left, the chosen one on the right; phone: the category list, then the category. The Account | This device switch is at the top, opens on Account every time (not remembered), and in device mode the page is clearly marked and names the device ("This device: Firefox on Linux", from the user agent; Electron and Android give their platform name). Changing a row in account mode calls `setAccountSetting`; in device mode `setDeviceOverride`, with "Use account" calling `clearDeviceOverride`. Navigation category: pages shown (List's switch disabled), what the app opens on (a preset, plus a fixed page from `fixedPageOptions`), phone tabs (`TabEditor`: four slots, each a preset or Search, with a fixed page; Browse shown last and not editable), and "Reset navigation" (sets `pagesShown`, `start` and `tabs` back to defaults). Account category: the slice's devices list, Log out, and placeholder rows. Every other row in the screen map's categories is a disabled row naming its placeholder, except the appearance rows (Task 9).

- [ ] **Step 1: Write the failing unit tests** for `settingRowView` in both modes (override present and absent) and `fixedPageOptions` (with Calendar hidden it's `[null, 'list', 'tree', 'graph']`).

- [ ] **Step 2: Write the failing acceptance tests** (`describe('Personalization')`, Playwright):
  - `Override on one device`: two browser contexts logged in as alice (laptop, phone). On the laptop, set "Open the app on" to the list "Home" (account). On the phone, switch to This device and set it to Inbox. Reloading `/` on the phone lands on `/presets/inbox/list`; on the laptop on `/presets/list-<home>/list`.
  - `Fixed page must be shown`: hide Calendar; the fixed-page options for "Open the app on" and for a tab don't include Calendar.
  - `List can't be hidden`: List's switch under pages shown is disabled.
  - `Reset navigation`: hide Graph, reset navigation; Graph is shown again (in the switcher and the setting).
  - `Choose a phone tab`: 390×844 viewport, create "Home", replace the Upcoming tab with "Home"; the tab bar shows Today, Inbox, Home, Search, Browse, and Browse lists Upcoming.
  - `Browse is always there`: in the tab editor there are four editable slots and Browse can't be removed or moved.

- [ ] **Step 3: Run to verify they fail.** Expected: FAIL.

- [ ] **Step 4: Implement** `settings-display.ts`, the page, the components and the routes.

- [ ] **Step 5: Run the client unit tests and the e2e suite.** Expected: PASS.

- [ ] **Step 6: Add the six scenarios to `scenario-scope.json`; commit:** `git commit -m "Client: Settings page, the device switch and navigation settings"`.

### Task 9: Appearance and sounds

**Files:**
- Create: `apps/client/src/shell/appearance.ts` (+ test), `apps/client/src/shell/sounds.ts` (+ test), `apps/client/src/assets/background.webp`, `apps/client/src/assets/sounds/task-checked.wav`, `apps/client/src/assets/sounds/task-unchecked.wav`, `apps/client/e2e/appearance.acceptance.test.ts`
- Modify: `apps/client/src/components/settings/AppearanceSettings.vue`, `apps/client/src/boot/app.ts` (apply appearance on start and on change), `TaskListView.vue` and `TaskPage.vue` (both complete tasks, so both play sounds), `apps/client/src-electron/app-protocol.ts` (`contentType` gains `.webp` → `image/webp` and `.wav` → `audio/wav`, with a test case: it serves with `nosniff`), `apps/client/src-electron/electron-main.ts` (add `stream: true` to the `tdl` scheme's privileges, which media elements on custom schemes need), `apps/client/src/i18n/en-US.json`, `scenario-scope.json`

**Interfaces:**
- Produces:

```ts
// shell/appearance.ts
export function darkMode(theme: Settings['theme']): boolean | 'auto';  // for Quasar's Dark.set
export function rootFontSize(scale: Settings['textScale']): string;   // e.g. '110%'
export function backgroundStyle(background: Settings['background'], photoUrl: string): Record<string, string>;
// shell/sounds.ts
export function completionSound(completed: boolean, settings: Settings): 'checked' | 'unchecked' | null; // null when sounds are off
export function playCompletionSound(completed: boolean, settings: Settings): void; // plays through an `Audio` (HTMLAudioElement), not Web Audio, so the acceptance test can count `play()` calls
```

Background colours: `black` `#000000` and `dark-red` `#220000` (both from #3); `default` leaves Quasar's background; `photo` uses the author's photo. Assets (the author holds full rights to each, recorded in the design):
- `background.webp` from `historical-versions/web.tdl.app/src/assets/background.jpg`: `nix-shell -p imagemagick --run 'magick historical-versions/web.tdl.app/src/assets/background.jpg -auto-orient -strip -resize 2560x2560\> -quality 80 apps/client/src/assets/background.webp'`. Check with `exiftool` or `magick identify -verbose` that no metadata (location included) remains.
- `task-checked.wav` and `task-unchecked.wav` copied from `historical-versions/web.tdl.app/src/assets/task_checked.wav` and `task_unchecked.wav` (about 65 KB each, so kept as they are).

Time format and notice duration are stored and shown in Settings, but nothing uses them yet: times arrive in plan 2, and notices with the Undo notice in plan 1b (the slice shows no notices, and Quasar's Notify plugin isn't enabled). Their scenarios, "24-hour time", "Notification duration" and "Errors stay until dismissed", wait for those plans.

- [ ] **Step 1: Write the failing unit tests**: `darkMode('device') === 'auto'`; `rootFontSize(1.25) === '125%'`; `completionSound(true, { ...s, sounds: false }) === null`; `completionSound(false, s) === 'unchecked'`.

- [ ] **Step 2: Write the failing acceptance tests** (`describe('Personalization')`):
  - `Theme follows the device` (Playwright, `colorScheme: 'dark'`, no theme chosen): `body` has the class `body--dark`.
  - `Turn off sounds` (Playwright): an init script counts `HTMLMediaElement.prototype.play` calls; with sounds off in Appearance, completing a task plays nothing (and, as a control in the same test, with sounds on it plays once).

- [ ] **Step 3: Run to verify they fail.** Expected: FAIL.

- [ ] **Step 4: Implement** the modules, the assets, Appearance settings (theme, text size, time format, background, notice duration, sounds) and apply them app-wide.

- [ ] **Step 5: Run the client unit tests and e2e suite.** Expected: PASS.

- [ ] **Step 6: Add the two scenarios to `scenario-scope.json`; commit:** `git commit -m "Client: appearance and sounds"`.

### Task 10: Names in the UI

**Files:**
- Modify: `docs/features/app/sharing.md` (scenario), `apps/client/src/components/ShareDialog.vue`, `apps/client/src/components/TaskHistory.vue`, `apps/client/src/display/sharing-display.ts` (+ test), `apps/client/src/display/preset-display.ts` (owner label), `apps/client/e2e/fixtures.ts` (`signUp` takes optional given and family names), `apps/client/e2e/sharing.acceptance.test.ts`, `apps/client/src/i18n/en-US.json`, `scenario-scope.json`

**Interfaces:**
- Consumes: `AppController.person`, `requestPeople` (Task 5); `personLabel` (Task 2).
- Produces: `CollaboratorRow` gains `userId: Id`; `peopleLabel(person: Person | null, you: boolean, room: 'full' | 'short', keys: { you: string; someone: string }): { key: string } | { text: string }`. The share dialog passes `share.you` and `share.someone`; history passes `history.byYou` and `history.byOther`.

Add to Sharing's Scenarios:

```md
### Collaborators shown by name

- Given "bob", named "Bob Jones", has access to the list "Home"
- When "alice" opens the sharing for "Home"
- Then "Bob Jones (@bob)" is listed
```

The share dialog uses the full label, history and the shared list's header the short one; until a name is known, "Someone else" as now. `TaskHistory` passes its authors to `requestPeople`.

- [ ] **Step 1: Write the failing tests**: `peopleLabel` for you, unknown and known people; the acceptance test `Collaborators shown by name` (`describe('Sharing')`, Playwright, bob signed up as "Bob" "Jones").

- [ ] **Step 2: Run to verify they fail.** Expected: FAIL.

- [ ] **Step 3: Implement.**

- [ ] **Step 4: Run the client unit tests and e2e suite.** Expected: PASS.

- [ ] **Step 5: Add the scenario to `scenario-scope.json`; commit:** `git commit -m "Client: show people by name"`.

### Task 11: Docs, Electron and the full check

**Files:**
- Modify: `docs/superpowers/specs/2026-11-11-sync-protocol-design.md` (the `settings` record kind and `POST /api/people`), `docs/superpowers/specs/2026-12-15-plan-1a-frame-design.md` (the third empty-state kind moves to plan 5; "Errors stay until dismissed" waits for notices in plan 1b), `docs/superpowers/specs/2026-12-15-v1-build-order-design.md` (the same, in plan 5's row), `docs/open-items.md` (plan 1a done; next is plan 1b), `apps/client/e2e-electron/desktop.acceptance.test.ts` (selectors only, if the shell moved them)
- Create: `docs/design-decisions/synced-settings.md` (context, decision, the two alternatives from the design, consequences: overrides lost on logout, one record per user, no create operation)

- [ ] **Step 1: Write the docs above.**

- [ ] **Step 2: Run the whole suite**, in order:
  Run: `nix-shell --run 'pnpm typecheck && pnpm lint && pnpm test && pnpm test:e2e && pnpm test:electron && pnpm check:scenarios && pnpm check:licences'`
  Expected: every step passes; `check:scenarios` reports no missing or skipped scenarios, and its count has grown by the 19 scenarios this plan scopes (13 Personalization, 5 Filtering and sorting, 1 Sharing).

- [ ] **Step 3: Walk the shell in a browser** at desktop and 390 px widths (`pnpm --filter @tdl/client dev` against a local server, or the Compose stack): every sidebar, tab, Browse, header and Settings entry either works or opens a placeholder naming its plan; `PLACEHOLDERS` lists exactly those placeholders. In the Electron build (`pnpm test:electron`'s build, or `quasar dev -m electron` with the display variables unset as in `docs/building-the-apps.md`, never on the user's screen), check that the background photo shows and a completion sound plays (e.g. a Playwright script asserting the audio element reaches `ended` without an error).

- [ ] **Step 4: Commit:** `git commit -m "Docs: synced settings and the people endpoint; plan 1a done"`.
