# Plan 7: Tags and soft dependencies — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The user tags tasks and opens a page per tag, marks a link as preferred instead of required, and an offline logout is finished before the account can open again.

**Architecture:** Tags and taggings are two new synced record types. A tag is visible to its owner; a tagging to those who see both its task and its tag. The server routes them by metadata, as links and subtasks. A tag's page is a preset, `tag-<id>`, so counts, tabs and remembered pages work as for lists. Soft links already work in the domain, so they only get screens. A note that outlives the device's data records an owed logout.

**Tech Stack:** TypeScript, Vue 3 + Quasar 2 (Vite), Fastify + Postgres (Drizzle), SQLite on devices, Vitest, Playwright, pnpm. No new dependencies.

**Spec:** [Plan 7 design](../specs/2026-12-28-plan-7-tags-and-soft-dependencies-design.md) (approved 2026-12-28); behaviour from [Tags](../../features/organization/tags.md), [Soft dependencies](../../features/dependencies/soft-dependencies.md) and [Login](../../features/account/login.md); [wireframe](../specs/wireframes/2026-12-28-tags-and-preferred-links.html).

## Global Constraints

- **Commands:** when `IN_NIX_SHELL` is set, run `pnpm …` directly. Otherwise use `nix-shell --run '<command>'`. Install nothing globally.
- **Tests per task:** run the test files for what the task touched, plus `pnpm typecheck` and `pnpm lint` before committing, all at the same time. Browser tests run on their own: they are sensitive to load. Task 4 also runs `pnpm test apps/server`. Full suites run in Task 9.
- The protocol changes freely until v1: no `PROTOCOL_VERSION` bump, no data migration. Development databases and devices are reset.
- Nothing reveals to anyone that a tag they can't see exists: not in a feed, a refusal, history or a count. A record the user can't see is `not-found`.
- A soft link never blocks: next up, implied deadlines and "blocks" counts read hard links only, as today.
- The specs and code say `hard` and `soft`; the screen says "Required" and "Preferred". No "@" before a tag on screen.
- Domain and sync code return codes, IDs and structured values, never English. Every user-visible string is a key in `apps/client/src/i18n/en-US.json`, and `keys.test.ts` keeps passing.
- Business logic goes in `packages/*` or `apps/client/src/{display,forms,shell}/*.ts` with unit tests, never in `.vue` files.
- WCAG 2.2 AA: targets at least 24 px, 4.5:1 text contrast, nothing told by colour alone, everything reachable by keyboard.
- Acceptance tests: `describe` title is the spec's title, test name is the scenario's title, only scenarios go in `*.acceptance.test.ts`. A task adds its scenarios to `scenario-scope.json`.
- Commits name their files (`git add <paths>`), never `git add -A`. Electron tests run only through `pnpm test:electron`.

## Review Focus

1. **A new login after an unfinished logout:** the note is cleared before the new session is made, or the next start would log the new user out and delete their data. Test in Task 1.
2. **A tag added elsewhere while the picker is open** stays when the picker closes: only what the user ticked or unticked is saved. Test in Task 6.
3. **A tag deleted elsewhere while the create dialog has it chosen:** the task is still created, without it. Test in Task 6.
4. **The same tag on a task twice,** from two devices: shown once, counted once, and one untick removes it everywhere. Tests in Tasks 3 and 6.
5. **Tag titles that differ only in case or Unicode form** ("Café" typed two ways) are the same title for the tag's page and for "Create". Test in Task 2.

---

## File structure

| File | Responsibility |
| --- | --- |
| `packages/device-store/src/{key-value,sqlite-store}.ts`, `packages/app-core/src/{platform,app-controller}.ts` | The owed-logout note, and finishing the logout |
| `packages/domain/src/tags.ts` (new), `model.ts`, `fields.ts`, `settings.ts`, `presets.ts`, `next-up.ts`, `access/{resolver,visibility}.ts` | Tag rules, validation, order, preset and visibility |
| `packages/sync/src/{operations,state,store,replica}.ts` | The record types, their merging, forgetting and edits |
| `apps/server/src/db/schema.ts`, `drizzle/`, `sync/{access-loader,authorize,apply,visibility,purge}.ts` | Storing, authorizing and routing them |
| `apps/client/src/components/shell/{NavigationList,NewListInput,ListRenameInput}.vue`, `components/{ListMenu,ListStyleDialog}.vue`, `shell/{navigation,placeholders,commands,notices}.ts` | Tags in navigation; parts shared with lists |
| `apps/client/src/components/DeleteTagDialog.vue` (new) | Asks before deleting a tag that tasks use |
| `apps/client/src/forms/tag-picker.ts`, `components/{TagPicker,TagChips}.vue` (new) | Choosing and showing a task's tags |
| `apps/client/src/display/{preset-display,task-display,task-detail-display,create-display}.ts`, `forms/create-task.ts` | Tags and the soft hint in rows, detail and the create dialog |
| `apps/client/src/display/activity/{grouping,history-index,lines}.ts` | The new history entries |
| `apps/client/e2e/{tags,soft-dependencies}.acceptance.test.ts` (new) | Acceptance tests |

---

### Task 1: Finish an owed logout

**Files:**
- Modify: `docs/features/account/login.md`, `docs/open-items.md`, `packages/app-core/src/{platform,app-controller}.ts`, `packages/device-store/src/{key-value,sqlite-store}.ts`, `packages/sync/src/{store,index}.ts` (the prefix), `scenario-scope.json`
- Test: `packages/app-core/test/app-controller.test.ts`, `packages/device-store/test/` (the store and key-value tests), `apps/client/e2e/login.acceptance.test.ts`

**Interfaces:**
- Produces: `DEVICE_KEY_PREFIX = 'device:'`, exported by `@tdl/sync`, which `device-store` and `app-core` both already depend on. `KeyValue.clear()` and `ReplicaStore.wipe()` keep keys that start with it; `KeyValue` gains `delete(key: string): Promise<void>`.
- `app-controller.ts`: private `LOGOUT_OWED_KEY = 'device:logoutOwed'` (value `true`) and `finishOwedLogout(): Promise<void>`, which rejects with the sign-out's or the deletion's error. Calls made while one is running share its promise.

- [ ] **Step 1: Spec.** In `login.md`, replace the end of the "waits at most 5 seconds" rule ("After a restart in between, they still can …") with: a logout that couldn't finish, because the server didn't answer or the data couldn't be deleted, is finished the next time the app starts, before anything else, and the login page shows meanwhile; logging in first finishes it too. Add two scenarios:

```markdown
### Logging out offline is finished later

- Given "alice" logs out in a browser while the server can't be reached
- When she opens the app again once the server answers
- Then the login page shows, and the session no longer works

### Discarded changes never come back

- Given "alice" chose "Discard and log out", and deleting the device's data failed
- When the app is restarted and she logs in again
- Then the discarded changes are gone, and never sync
```

- [ ] **Step 2: Failing unit tests** in `app-controller.test.ts`, with a memory store kept between two controllers to stand for a restart:
  - `an offline logout is finished on the next start`: cookie platform, sign-out rejects with a network error; after `logOut` the note is set. A new controller's `start()` sends `POST /api/auth/sign-out` before any other request, ends `logged-out`, and the note is gone. The state is `logged-out` before the sign-out answers, so the login page doesn't wait for it.
  - `still offline, the next start shows the login page`: `start()` ends `logged-out` and never calls `/api/me`; the note stays.
  - `a failed deletion is finished on the next start`: `wipe` fails once; the next `start()` never opens the replica, and the store's `load()` is null.
  - `logging in finishes an owed logout first`: the sign-out comes before the sign-in; when it can't be reached, `logIn` rejects with the `NetworkError` and no sign-in is sent. A login made while `start()`'s sign-out is still running waits for it, so its late answer can't clear the new session's cookie.
  - `a new login leaves no logout owed` (Review Focus 1): for `logIn` and `signUp` after an unreachable sign-out on a cookie platform, and `logInAgain` after a failed deletion, the note is gone before the sign-in request, and a restart afterwards is `ready`. (After a failed deletion the state stays `ready`, so the other two can't be called.)
  - `a logout that fails while logging in again is not owed by the new session` (Review Focus 1): `logOut`'s deletion fails while `logInAgain` waits for the server; afterwards the note is gone and a restart is `ready`. If the note can't be deleted, the new session is ended and the login fails.
  - `logging out while logging in again opens a fresh replica`: `logOut('discard')` during that, with the sign-out unreachable, ends `logged-out` with nothing stored.
  - `a deletion that fails again at the start` makes `start()` reject, as other storage failures do, without opening the replica.
  - `on a token platform only the deletion can be owed`: an unreachable server leaves no note once the data is deleted.
  - `a 401 to the sign-out counts as ended`; a 500 doesn't.
  - `another user logging in after an unfinished logout` finds none of the first user's data.
- [ ] **Step 3: Run them,** `pnpm test packages/app-core packages/device-store`. Expected: the new ones fail.
- [ ] **Step 4: Implement.** In `leave()`: write the note, close the replica, sign out, wipe, then delete the note if the session is known to be ended (any 2xx or a 401) or the platform holds a token. If writing the note fails, report it through `onError` and log out as today. With the note there, `start()` wipes right after opening storage, offline too, sets `logged-out`, and then signs out with the 5-second limit, without waiting for it; a sign-out that fails there leaves the note and is not reported. On a token platform there is only the wipe, which takes the token too, and then the note goes. `logIn`, `signUp` and `logInAgain` wait for `finishOwedLogout()` before their request and fail with its error. In `logInAgain`'s closed-replica branch, delete the note after `wipe()` and before saving the new token; don't call `finishOwedLogout()` there, since its sign-out would end the new session. Everything in that branch from the wipe to storing `me` runs under `this.returning`, as in the other branch, and going live comes after it, or a logout would wait for the sync. `leave()` writes the note only after waiting for `returning`.
- [ ] **Step 5: Run them again.** Expected: all pass, existing logout tests included.
- [ ] **Step 6: Acceptance tests** for both scenarios in `login.acceptance.test.ts`. For the first, block `**/api/auth/sign-out` with `page.route`, log out, unblock, reload, and check that `/api/me` answers 401 with the page's cookies. For the second, use the controller-level test if the browser can't fail a deletion honestly: put it in `packages/app-core/test/login.acceptance.test.ts`.
- [ ] **Step 7: Open items:** remove "On the web, logging out while the server can't be reached" and the first bullet under "Logging out, what is left".
- [ ] **Step 8: Commit** — "A logout that couldn't finish is finished on the next start".

### Task 2: Tag rules

**Files:**
- Create: `packages/domain/src/tags.ts`, `packages/domain/test/tags.test.ts`
- Modify: `docs/features/organization/tags.md`, `docs/features/dependencies/soft-dependencies.md`, `packages/domain/src/{model,fields,settings,presets,next-up,index}.ts`, `packages/domain/src/access/{resolver,visibility}.ts` and their tests, `apps/client/src/shell/list-icons.ts`

**Interfaces:**
- Produces, from `@tdl/domain`:

```ts
interface Tag { id: Id; ownerId: Id; title: string; color: string; icon: string }  // '' as for List
interface Tagging { id: Id; taskId: Id; tagId: Id }

// AccessData gains, both optional as `subtasks` is:
tags?: ReadonlyMap<Id, { ownerId: Id }>;
taggings?: ReadonlyMap<Id, { taskId: Id; tagId: Id }>;

function canSeeTag(data: AccessData, userId: Id, tagId: Id): boolean;   // its owner; plan 17 adds grants
function canEditTag(data: AccessData, userId: Id, tagId: Id): boolean;  // its owner, always
function canTag(data: AccessData, userId: Id, taskId: Id, tagId: Id): boolean; // edit on the task, and sees the tag

const DEFAULT_TAG_ICON = 'tag';
function sameTitle(a: string, b: string): boolean;                      // ignoring case, after NFC
function tagPresetId(tagId: Id): PresetId;                              // `tag-${tagId}`
function tagIdOfPreset(preset: PresetId): Id | null;
function taskIdsWithTagTitle(tagId: Id, tags: ReadonlyMap<Id, Pick<Tag, 'title'>>, taggings: Iterable<Tagging>): Set<Id>;
function nextUpCountByTag(g: Graph, tags: ReadonlyMap<Id, Pick<Tag, 'title'>>, taggings: Iterable<Tagging>): Map<Id, number>;

// validateField accepts type 'tag' with 'title', 'color' and 'icon', as for 'list'.
// PresetId gains `tag-${Id}`; Settings gains `tagOrder: Id[]`, default [], parsed as `listOrder`.
// PresetInput gains optional `tags?: ReadonlyMap<Id, Tag>` and `taggings?: Iterable<Tagging>`, so callers
// compile until Task 5 passes them.
// RecordKey['type'] and VisibleRecords gain 'tag' and 'tagging'.
```

- [ ] **Step 1: Specs.** Set both to `Status: Specified`. In Tags, add the rules the design settled (one entry in the picker per tag, ticks saved when the picker closes, a task created from a tag's page starts with it, removing a tag already gone is silent) and these scenarios, each with Given/When/Then: "Create a tag", "Tag a task", "Create a tag while tagging a task", "A tag's page shows its tasks", "Reorder tags", "Undo deleting an unused tag", "Deleting a tag that tasks use asks first", "A deleted tag stays in history", "Others don't see your tags on a shared task". In Soft dependencies, add "Choose preferred when adding a link", and the rule that converting a subtask always makes a required link.
- [ ] **Step 2: Failing tests:**
  - `sameTitle('Errands', 'errands')`, and `'Caf\u00e9'` against `'CAFE\u0301'`, are true; `'Errand'` and `'Errands'` false.
  - `validateField('tag', …)`: a trimmed title, 501 characters refused, `#ABC` lower-cased, an unknown icon refused, any other field `unknown-field`.
  - `isPresetId('tag-' + id)` is true, `'tag-x'` false; `preset.tag-<id>.page` parses as a setting; `listIdOfPreset(tagPresetId(id))` is null.
  - `presetTasks` for a tag: tasks in several lists; two tags with the same title both show both tags' tasks; a task tagged twice shows once; the toggles hide completed, blocked and later tasks as elsewhere; the user's tagging on a task they can't see any more shows nothing.
  - `nextUpCountByTag` equals the number of next-up tasks `presetTasks` gives for each tag.
  - `visibleRecords`: alice sees her tag and its tagging on a task shared with bob; bob sees neither. Losing the task loses the tagging and not the tag, and in `lost` the tagging comes before the task. `audienceOf` finds a tag's owner who has no list in the data.
  - `canTag`: an editor of the task who owns the tag; not a viewer; not someone else's tag.
- [ ] **Step 3: Run them,** `pnpm test packages/domain`. Expected: they fail.
- [ ] **Step 4: Implement.** Add `'tag'` to `LIST_ICONS`, so both use one set, and its drawing in `apps/client/src/shell/list-icons.ts` (its test checks that every name has one). `listColor` works for tags as it is. Every place that takes a null `listIdOfPreset` to mean "built in" is now wrong for a tag. In this package that is only `presets.ts`; Task 5 has the client's.
- [ ] **Step 5: Run them again,** with `pnpm typecheck`. Expected: pass.
- [ ] **Step 6: Commit** — "Tag rules: titles, colours, presets, counts and who sees them".

### Task 3: Tags in sync

**Files:**
- Modify: `packages/sync/src/{operations,state,store,replica,index}.ts`, `docs/superpowers/specs/2026-11-11-sync-protocol-design.md`
- Modify so that everything compiles: `apps/server/src/sync/{authorize,apply}.ts` and `apps/server/src/routes/sync-push.ts`, which refuse the new record types as `invalid` until Task 4, and the client's test fixtures that build a `DeviceState` by hand (`forms/complete-task`, `display/{task-detail,create,subtasks,task,preset}-display`), which get empty maps
- Test: `packages/sync/test/{operations,state,replica}.test.ts`, `packages/device-store/test/sqlite-store.test.ts`

**Interfaces:**
- Consumes: Task 2's types and `canTag`, `canEditTag`.
- Produces, from `@tdl/sync`:

```ts
// recordRefSchema's type gains 'tag' and 'tagging'. metaChangeSchema gains:
{ kind: 'createTag' } | { kind: 'deleteTag' }
{ kind: 'createTagging', taskId: Id, tagId: Id } | { kind: 'removeTagging' }

// DeviceState gains:
tags: Map<Id, Tag & { createdAt: string }>;
taggings: Map<Id, Tagging>;               // on live tasks; those on trashed tasks are in trash.taggings
deletedTagTitles: Map<Id, string>;        // the last title of each deleted tag, for history

function tagIdsOf(state: DeviceState, taskId: Id): Set<Id>;     // each tag once, live or trashed task
function taskCountOfTag(state: DeviceState, tagId: Id): number; // tasks with it, the Trash included

// Replica:
createTag(input: { title: string; color?: string; icon?: string }, options?: EditOptions): Promise<Validated<Id>>;
setTagField(tagId: Id, field: 'title' | 'color' | 'icon', value: unknown, options?: EditOptions): Promise<Validated<void>>;
deleteTag(tagId: Id, options?: EditOptions): Promise<Validated<void>>;
addTag(taskId: Id, tagId: Id, options?: EditOptions): Promise<Validated<void>>;    // nothing to do if it has it
removeTag(taskId: Id, tagId: Id, options?: EditOptions): Promise<Validated<void>>; // every tagging of the pair

// HistoryEntry['recordType'] gains 'tag' and 'tagging'.
```

- [ ] **Step 1: Protocol doc:** the two records in the table, their operations, audiences, and that several taggings of one pair are allowed and shown as one.
- [ ] **Step 2: Failing tests** for `materialize`:
  - Operations in any order give the same state. A tagging whose tag or task is missing or deleted isn't in it.
  - `deleteTag` removes the tag and all its taggings, also one created later by the clock; its title is in `deletedTagTitles`. An edit to it afterwards changes nothing.
  - A trashed task's taggings are in `trash.taggings`, and back in `taggings` once it's restored.
  - Two taggings of one pair: `tagIdsOf` has the tag once; removing one leaves it.
- [ ] **Step 3: Failing tests** for `Replica`: each method's happy path and refusals (`forbidden` for a task the user can't edit and for an unknown tag; `invalid` on a trashed task, as for subtasks); `removeTag` with two taggings emits two `removeTagging` in one action; `addTag` on a task that has it emits nothing; a held `createTag` with `addTag` undoes as one; `removeTagging` and `deleteTag` refused as `not-found` are dropped without a "couldn't sync" entry, while a refused `createTagging` is listed, titled with its task.
- [ ] **Step 4: Failing tests** for `historyOf`: the task's `createTagging` and `removeTagging`, and a `deleteTag` only if the task had that tag when it was deleted, by the clock. None has a flag. For `forgetOps` and `purgeOps`: a task's taggings go with it, and the tag stays.
- [ ] **Step 5: Random edits:** in `state.test.ts`, shuffle a set of all four tag operations with `seededRandom` for 200 seeds; every order gives one state. Run `pnpm test packages/sync packages/device-store`. Expected: the new tests fail.
- [ ] **Step 6: Implement,** following subtasks. `accessData` passes tags and taggings. `createTag` writes a colour only when given one; without, `listColor` derives one from the ID, as for lists, so every device shows the same.
- [ ] **Step 7: Run them again,** with `pnpm typecheck`. Expected: pass.
- [ ] **Step 8: Commit** — "Tags sync as records, and each tag on a task as its own".

### Task 4: Tags on the server

**Files:**
- Modify: `apps/server/src/db/schema.ts` with a new `drizzle/` migration, `apps/server/src/sync/{access-loader,authorize,apply,visibility,purge}.ts`, `apps/server/src/routes/sync-push.ts`, `apps/server/test/acceptance/harness.ts`, `apps/server/test/conformance/{script,seeds,server-state}.ts`, the OpenAPI snapshot
- Create: `apps/server/test/tags.test.ts`

**Interfaces:**
- Consumes: Task 3's operations; Task 2's `canTag`, `canSeeTag`, `canEditTag`, `audienceOf`.
- Produces: tables `tags(id, ownerId → user)` and `taggings(id, taskId → tasks cascade, tagId → tags cascade)`, each foreign key indexed, with no unique index on the pair. `LoadedAccess.access` and `VisibilityScope` carry tags and taggings.

- [ ] **Step 1: Failing tests** in `tags.test.ts`, against real feeds:
  - Pushing: create, rename and delete a tag; tag and untag a task; the same pair twice is accepted.
  - Refusals: another user's tag is `not-found` to edit, delete or tag with, the same as for an ID that never existed; a viewer tagging a task they can see is `forbidden`; an ID used before, by a removed tag or tagging too, can't be created again (`forbidden`, as for lists); tagging with a deleted tag is `not-found`; a record type that doesn't fit its change is refused by `shapeErrors`, as is any content on a tagging.
  - **Nothing leaks:** alice shares a task that has her tags with bob, then moves it, tags it more, removes a tag, deletes a tag and permanently deletes the task. At every step, bob's feed holds no entry with record type `tag` or `tagging`, `forget` and `purge` rows included. The other way round, bob's own tags on alice's task never reach alice.
  - **Access lost and regained:** bob tags a task shared with him and loses access: his feed gets a `forget` for the tagging, before the task's, and none for the tag. Shared again, the tagging's operations come back, with a removed tagging's, and with one whose tag he deleted meanwhile.
  - Purging a task deletes its taggings and their operations, removed ones too; the tag stays.
- [ ] **Step 2: Run them,** `pnpm test apps/server/test/tags.test.ts`. Expected: they fail.
- [ ] **Step 3: Implement.** The scope of a visibility change takes every tagging ever made on its tasks from `createTagging` metadata, as `subtasksOf` does. A deleted tag has no row, so its owner is read from the author of its `createTag` operation. `deleteTag` deletes the tag's row, and its taggings' with it.
- [ ] **Step 4: Conformance:** the script's random edits gain creating, renaming and deleting tags, and tagging and untagging. `serverState` already compares whole states; add a comparison of the server's `tags` and `taggings` tables with them, as `serverLists` does, and the new record types to the hand-written list in `seeds.ts`. Add a fixed case for each of: two devices adding the same tag, one adding while the other removes, deleting a tag that an offline device then uses, and losing and regaining a tagged task. If one device's count of taggings for a pair differs from another's, that is a failure.
- [ ] **Step 5: Run** `pnpm test apps/server`, and `pnpm typecheck` with `pnpm lint`. Expected: pass.
- [ ] **Step 6: Commit** — "The server stores tags and sends each only to those who may see it".

### Task 5: Tags in navigation, and a tag's page

**Files:**
- Modify: the shell files in the table above, `composables/{useApp,useCommands}.ts`, `display/{preset-display,settings-display,search-display,sharing-display,delete-display}.ts`, `pages/` (the preset page), `boot/app.ts`, `apps/client/src/i18n/en-US.json`, `scenario-scope.json`
- Create: `apps/client/src/components/DeleteTagDialog.vue`, `apps/client/e2e/tags.acceptance.test.ts`

**Interfaces:**
- Consumes: Task 2's preset and count functions; Task 3's replica methods.
- Produces:

```ts
// shell/navigation.ts
type TagEntry = SidebarEntry & { tagId: Id; color: string; count: number };   // SidebarSections.tags: TagEntry[]
interface NavigationTag { id: Id; title: string; icon: string; color: string; count: number }
function navigationTags(tags, order: readonly Id[], counts: ReadonlyMap<Id, number>): NavigationTag[];  // as navigationLists
interface PresetNames { lists: ReadonlyMap<Id, { title: string }>; tags: ReadonlyMap<Id, { title: string }> }
// presetLabel, isAvailablePreset, startPath and tabPath take PresetNames where they took lists.

// display/task-display.ts
interface TagChip { id: Id; title: string; icon: string; color: string; textColor: string }
function tagChips(state: DeviceState, taskId: Id, order: readonly Id[]): TagChip[];  // by order, then title
```

- [ ] **Step 1: Failing unit tests:** `navigationTags` order and counts; a tag's entry path remembers its page; a tab or start setting on a deleted tag opens Inbox, as for a list; `presetPageView` for a tag has its title, "loading" before the first sync and "not-found" after, its own empty message, and `spansLists` chips; commands and search offer "Go to" each tag, once; the tab editor offers tags; `tagChips` lists each tag once.
- [ ] **Step 2: Run them.** Expected: they fail.
- [ ] **Step 3: Implement the modules,** `preset-display.ts` passes tags and taggings to `presetTasks`. These places take a null `listIdOfPreset` to mean "built in", which is wrong for a tag: `shell/navigation.ts` (`presetLabel`), `shell/commands.ts`, `shell/placeholders.ts`, `display/create-display.ts` and `display/preset-display.ts` (twice). The palette gains "New tag" beside "New list", since tags work like lists. Remove the `tags` placeholder.
- [ ] **Step 4: Components.** Share the draggable, renamable section and the style dialog between lists and tags rather than copying them. A tag's ⋮ has Rename, Color and icon, Move up, Move down and Delete, and no Share. The + adds a tag in place and then opens its page, unless the user has gone elsewhere meanwhile, as for a new list (`NewListInput.vue`). Every change is held with an Undo notice.
- [ ] **Step 5: Deleting:** with `taskCountOfTag` above 0, `DeleteTagDialog` says "3 tasks have “Phone”. Deleting it removes it from all of them. This can't be undone.", with Cancel focused first, and then deletes without holding. With 0, it is held with Undo. On the tag's own page, go to Today first.
- [ ] **Step 6: Acceptance tests:** "Create a tag", "A tag's page shows its tasks", "Reorder tags", "Undo deleting an unused tag", "Deleting a tag that tasks use asks first". Until Task 6 brings the picker, tag tasks through a fixture like `setTaskFields`. In `e2e/lists.test.ts`' style, also test creating and reordering on a phone, from Browse.
- [ ] **Step 7: Run** the unit tests, then `pnpm test:e2e e2e/tags.acceptance.test.ts e2e/lists.test.ts e2e/lists.acceptance.test.ts e2e/shell.test.ts e2e/presets.test.ts e2e/personalization.acceptance.test.ts`. Expected: pass.
- [ ] **Step 8: Commit** — "Tags in the sidebar and Browse, and a page for each".

### Task 6: Tags on tasks

**Files:**
- Create: `apps/client/src/forms/tag-picker.ts` with its test, `apps/client/src/components/{TagPicker,TagChips}.vue`
- Modify: `apps/client/src/components/{TaskListView,TaskDetailDialog,CreateTaskDialog}.vue`, `display/{preset-display,task-display,task-detail-display,create-display}.ts`, `forms/create-task.ts`, `composables/{useCreateDialog,useCommands}.ts`, `components/SearchDialog.vue`, `shell/{commands,notices}.ts`, `i18n/en-US.json`, `scenario-scope.json`, `apps/client/e2e/{tags.acceptance.test,fixtures}.ts`

**Interfaces:**
- Consumes: `tagChips`, `TagChip`, `sameTitle`, `tagIdsOf`, the replica's tag methods.
- Produces:

```ts
// forms/tag-picker.ts
/** What the user changed in the picker, never the whole set, so a tag added elsewhere meanwhile stays. */
interface TagChanges { add: Id[]; remove: Id[]; create: string[] }
class TagSelection {                                  // the picker's state
  constructor(initial: ReadonlySet<Id>);
  toggle(tagId: Id): void;                            // twice is no change
  create(title: string): void;                        // chosen at once; the tag is made when saved
  isChosen(tagId: Id): boolean;
  changes(): TagChanges | null;                       // null when nothing changed
}
function tagOptions(tags: readonly TagChip[], query: string): { shown: TagChip[]; create: string | null };
function saveTags(undo: UndoController, replica: Replica, taskId: Id, changes: TagChanges): Promise<Validated<void>>;

// CreateTarget gains `tags?: TagChanges` (its `remove` is empty).
// CreateContext's `plain`, and the `addTask` effect in shell/commands.ts and search, gain `presetTagId: Id | null`,
// so adding a task from a tag's page brings the tag whichever way it's added.
// TaskRow and TaskDetailView gain `tags: TagChip[]`; a tag page's rows leave out tags with its title.
```

- [ ] **Step 1: Failing unit tests:**
  - `tagOptions`: matches anywhere in the title, ignoring case; `create` is the trimmed text only when no title is the same by `sameTitle` and it's a valid title; two tags with one title both show.
  - `TagSelection`: ticking and unticking gives null; a tag added elsewhere while open isn't in `changes()`.
  - `saveTags`: adds, removes and creates in one action with one notice; Undo reverts all, the created tag too; a tag deleted meanwhile is skipped; two taggings of one tag both go.
  - `createTask` with tags is one action; a chosen tag that was deleted meanwhile is left out and the task is still created.
  - Keeping the dialog open for the next task: the chosen tags clear with the dates, except the tag of the page it was opened from. If adding fails they come back, unless new ones were chosen meanwhile. A new tag is made once, for the task it was typed for.
  - `createDefaults` from a tag's page chooses that tag, from + Add task, the palette and search alike; `subtaskPrefill` brings the original's tags.
- [ ] **Step 2: Run them.** Expected: they fail.
- [ ] **Step 3: Implement the modules.**
- [ ] **Step 4: Components.** `TagPicker` is a menu on wide screens and a sheet on phones: a labelled search box with focus, then the tags as checkboxes, moved through with the arrow keys and ticked with Space or Enter. Closing saves, however it is closed: Escape, outside, or the phone's back button. Ticks not yet saved are saved when the page is hidden and before logging out (`useSaveWhenHidden.ts`). `TagChips` shows all on wide screens and two with "+N" on phones, where the "+N" is read out as the names.
- [ ] **Step 5: Place them** as in the wireframe: rows under the title, after the dates; task detail under List, and as chips on phones; the create dialog's Tags chip, and a chip with ✕ for each chosen tag. Someone who can't edit the task, or whose task is in the Trash, sees the tags without the picker.
- [ ] **Step 6: Acceptance tests:** "Tag a task", "Create a tag while tagging a task", "Others don't see your tags on a shared task" (bob's page and his task detail), and "Tags added at the same time are all kept" (in `apps/server/test/acceptance/`, with two headless devices). Extend the subtasks spec's convert scenario with its @Errands tag, which waited for this plan.
- [ ] **Step 7: Run** the unit tests, then `pnpm test:e2e e2e/tags.acceptance.test.ts e2e/create-task.acceptance.test.ts e2e/create-task.test.ts e2e/edit-task.acceptance.test.ts e2e/subtasks.acceptance.test.ts e2e/task-pages.test.ts`. Expected: pass.
- [ ] **Step 8: Commit** — "Tag tasks from their detail and the create dialog, and see tags on rows".

### Task 7: Preferred links

**Files:**
- Modify: `apps/client/src/components/{LinkedTaskRow,TaskLinks,TaskDetailDialog,TaskListView,CreateTaskDialog}.vue`, `composables/useLinkEditing.ts`, `display/{task-detail-display,preset-display,task-display}.ts`, `forms/create-task.ts`, `shell/notices.ts`, `i18n/en-US.json`, `scenario-scope.json`
- Create: `apps/client/e2e/soft-dependencies.acceptance.test.ts`

**Interfaces:**
- Produces:

```ts
// LinkedTask gains `kind: LinkKind`.
// CreateTarget gains `linkKind?: LinkKind` ('hard' when left out); linkTask(undo, replica, link, otherId, kind: LinkKind).
/** The task's incomplete soft prerequisites the user sees: the first, as task detail orders them, and how many more. */
function idealAfter(g: Graph, taskId: Id): { title: string; more: number } | null;
// TaskRow and TaskDetailView gain `idealAfter`.
```

- [ ] **Step 1: Failing unit tests** for `idealAfter`: one, and three (`more: 2`); completed, trashed, hidden and hard ones don't count; null for a completed task and for ignored links (a recurring end); the first is the one task detail lists first. For `createTask` and `linkTask`: a soft kind is set in the same action, and converting a subtask always makes a hard link.
- [ ] **Step 2: Run them.** Expected: they fail.
- [ ] **Step 3: Implement.** `Replica.setLinkField(linkId, 'kind', …)` exists. The ⋮ gets "Make preferred" or "Make required" between Open and Edit reason, only when `editable`, held with an Undo notice. Only soft links show the "Preferred" badge.
- [ ] **Step 4: The create dialog** shows Required | Preferred above the title only when linking, as a radio group, starting at Required. The choice stays while the dialog stays open, applies to a new task and to an existing match alike, and starts at Required each time the dialog opens. Converting a subtask doesn't show it.
- [ ] **Step 5: The hint** "Ideally after Buy paint", with "+1" when there are more, under the title in rows and in task detail. Search results don't show it.
- [ ] **Step 6: Acceptance tests:** "Soft prerequisite doesn't block", "Soft prerequisites are hinted", "Soft links can't create cycles", "Redundancy ignores hard and soft", "Switch a link to soft", "Choose preferred when adding a link". "Soft prerequisite orders dependency order" waits for plan 9: leave it out of `scenario-scope.json`.
- [ ] **Step 7: Run** the unit tests, then `pnpm test:e2e e2e/soft-dependencies.acceptance.test.ts e2e/link-tasks.acceptance.test.ts e2e/create-task.test.ts e2e/task-pages.test.ts`. Expected: pass.
- [ ] **Step 8: Commit** — "Links can be preferred instead of required".

### Task 8: History

**Files:**
- Modify: `docs/features/tasks/task-history.md`, `apps/client/src/display/activity/{grouping,history-index,lines,section}.ts` and their tests, `i18n/en-US.json`, `apps/client/e2e/tags.acceptance.test.ts`, `scenario-scope.json`

**Interfaces:**
- Consumes: Task 3's history entries and `deletedTagTitles`.
- Produces: `ActivityContext` gains `tagTitle(id: Id): string | null` (a live tag's title, else a deleted one's last). New keys: `activity.tagsAdded`, `activity.tagsRemoved`, `activity.tagsChanged`, `activity.tagDeleted`, and `activity.{prerequisite,postrequisite}{Preferred,Required}`.

- [ ] **Step 1: Spec:** the new entries, in the words of the design.
- [ ] **Step 2: Failing unit tests:**
  - Added the tag “Phone”; Added the tags “Phone” and “Errands”; removed likewise; both in one action is one entry, "Changed the tags: added “Phone”, removed “Errands”". Names are joined with `Intl.ListFormat` in the user's language.
  - Two taggings of one tag removed at once name it once.
  - Creating a task with tags stays one "Created" entry.
  - A deleted tag: "Removed the tag “Phone”: the tag was deleted", under its last title, only on tasks that had it.
  - "Made “Buy paint” a preferred prerequisite" and its three siblings, named from this task's side; a deleted or hidden other task as other link entries have it. An overridden switch is still flagged.
  - The 2,000-operation performance test still passes with taggings among them.
- [ ] **Step 3: Run them.** Expected: they fail.
- [ ] **Step 4: Implement,** in `findParts` and `lineOf`. `HistoryIndex` gains taggings by ID, from their `createTagging`, so a `removeTagging` can name its tag. `history.linkChanged` stays for unknown fields.
- [ ] **Step 5: Acceptance test:** "A deleted tag stays in history".
- [ ] **Step 6: Run** the unit tests, then `pnpm test:e2e e2e/tags.acceptance.test.ts e2e/task-history.acceptance.test.ts e2e/task-history.test.ts`. Expected: pass.
- [ ] **Step 7: Commit** — "Task history shows tags and preferred links".

### Task 9: Finish

- [ ] **Step 1: Pictures.** Screenshot every frame of the wireframe in the app, desktop and phone, dark and light, and compare them side by side. Fix what differs without a reason, and show the author the pictures.
- [ ] **Step 2: Accessibility:** the picker, the Required | Preferred choice and the delete dialog by keyboard alone; names and states read out; chip contrast for every palette colour in both themes.
- [ ] **Step 3: Docs.** The specs stay Specified, noting what plans 8, 9 and 17 add. Update `CLAUDE.md` only if a workflow changed. In `docs/open-items.md`: plan 7 done, next plan 8, "Follow-ups from plan 7" with every deferred finding, and that development databases need a reset. Mark plan 7 Done in the build order.
- [ ] **Step 4: Everything:** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm check:licences` and `pnpm check:audit` together; then `pnpm test:e2e`; then `pnpm test:electron`; then `pnpm check:scenarios`. Expected: all pass.
- [ ] **Step 5: Whole-branch review** by a fresh reviewer, with the design and this plan. Ask it to look hardest at the Review Focus list and at Task 4's leak tests.
- [ ] **Step 6: Commit** — "Plan 7 is done: tags and preferred links".
