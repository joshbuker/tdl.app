# Faster tests: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A change is checked in seconds while building, and a full browser run takes about 14 minutes instead of 21, without losing a check that matters.

**Architecture:** The browser tests keep running the whole app. The spec scenarios set up as a user would; the others get their accounts and tasks straight from the server, until they become component tests. Below them comes a layer of component tests: Playwright's `mount` on a "gallery", which is the app's own Quasar build with one boot file exchanged, so that it runs on a store and a server in memory. Tree's and the row menu's tests move there.

**Tech stack:** Playwright 1.65.2 (its built-in `mount`), Quasar CLI with Vite, Vitest, all installed already.

**Spec:** [Faster tests: design](../specs/2027-01-01-faster-tests-design.md)

## Global constraints

- Tasks 1 to 3 are on the branch `plan-12-list-and-tree`. Plan 12 is then finished and merged into local `main` (the author's order, 2027-01-01), and Tasks 4 to 8 are done on a new branch `faster-tests` from there. Don't push.
- The spec scenarios (`*.acceptance.test.ts`) go through the app as a user would, setup included: no scenario is switched to `signUpByRequest` or to a helper that creates on the server.
- Install nothing. No new dependency, and no change to a lockfile.
- No check is lost without a word. A test goes only as Tasks 5, 6 and 7 say, and never in Tasks 1 to 4.
- Commit after every step that says so, at least once per task, naming the files. Never `git add -A`. End each message with the attribution lines of the session.
- What happened to each test (the lists of Tasks 3, 5, 6 and 7) goes into the commit messages: `.superpowers/` is ignored by Git.
- Run only the tests of what was changed, with `-g` or by file; component tests with `pnpm test:component:dev` while building. Browser tests aren't for iterating: a new scenario runs once to see it fail, and the files a task touched run at its end. Full browser runs: one at the end of Task 3, one in Task 8, with nothing else running.
- How long a suite may take is limited, as the table in the design says. Over the limit, the run stops and fails.
- Run a test again only when it failed, or when it is a new component test that depends on timing (then with `--repeat-each=5`, once). Browser tests can't be repeated that way: their usernames are fixed, so the second sign-up is refused.
- A new component test that isn't steady after two attempts stays in the browser suite, and goes on the list of follow-ups.
- If tests run out of time with `fullyParallel`, lower `workers` before raising `timeout`.
- Comments, docs and test names are in the plain style of the repository.

## Review focus

1. **✕ pressed twice, or ✕ and then Undo:** the change is applied once, nothing fails (Task 5).
2. **✕ while offline:** the notice goes, and the change waits to sync (Task 5).
3. **✕ on an invitation's notice:** it is sent once, at once (Task 1).
4. **An error in the page during a component test:** the test fails and says what it was, instead of passing on a half-mounted app (Task 4).
5. **A detail test whose account or tasks now come from the server, in a zone other than UTC:** no offer to switch zones, and the same dates as before (Task 2).

## Files

| File | What it is for |
| --- | --- |
| `apps/client/e2e/pages.ts` (new) | The helpers that only need a `Page`: locators, presses, waits. From `fixtures.ts`, which re-exports them. |
| `apps/client/e2e/changes.ts` (new) | Turns tasks, lists and links into operations. No I/O. Used for the real server and the one in memory. |
| `apps/client/e2e/fixtures.ts` | The `test` of the browser suite, accounts, and the helpers that push to the real server. |
| `apps/client/src/shell/install-app.ts` (new) | Starts the app core and provides it to the app. From `boot/app.ts`. |
| `apps/client/ct/memory-server.ts` (new) | The server in memory: the sync tests' `createFakeServer`, with an Inbox and the few HTTP answers the app needs. |
| `apps/client/ct/boot.ts` (new) | The gallery's boot file, in place of `boot/app.ts`. Defines `window.mount`. |
| `apps/client/ct/fixtures.ts`, `serve.ts`, `global-setup.ts` (new) | The `test` of the component suite, and the server of its files. |
| `apps/client/playwright.ct.config.ts` (new) | The component suite's settings. |
| `apps/client/src/**/<name>.ct.ts` (new) | Component tests, beside what they test. |

---

### Task 1: ✕ on the Undo notice

**Files:**
- Modify: `docs/features/tasks/undo.md`, `apps/client/src/components/NoticeHost.vue`, `apps/client/e2e/undo.acceptance.test.ts`, `apps/client/e2e/row-menu.test.ts:309`, `packages/app-core/test/undo.test.ts`

**Interfaces:**
- Consumes: `UndoController.apply(): Promise<void>` (exists).
- Produces: a button named "Dismiss" on the Undo notice, used by Task 2's `waitForApplied`.

- [ ] **Step 1: Spec.** In `undo.md`, add the rule after the one about Undo cancelling: "The notice also has a ✕ (Dismiss), which applies the change at once, as when the notice runs out." Add the scenario after "Change applied once the notice is gone":

```markdown
### Dismissing the notice applies the change

- Given "alice" and "bob" share the list "Home"
- And "alice" renamed "Paint fence" to "Stain fence", and her Undo notice is showing
- When she dismisses the notice
- Then the notice is gone, and "bob" sees "Stain fence" without waiting for it to run out
```

- [ ] **Step 2: Failing acceptance test** `Dismissing the notice applies the change` in `undo.acceptance.test.ts`, under `Undo`, with two users (`shareTask`). Alice's notice duration stays at the default 4.5 s. After ✕: her `undoNotice` has count 0 and Bob's page shows "Stain fence", both with `{ timeout: 3000 }`, which is shorter than the notice.
- [ ] **Step 3:** Run `pnpm test:e2e undo.acceptance -g "Dismissing the notice"`. Expected: fails, no button "Dismiss".
- [ ] **Step 4: Unit test** in `undo.test.ts`, beside the one that `apply` sends a held invitation (line 278): calling it again sends nothing.
- [ ] **Step 5: Build it.** A second entry in the Undo notice's `actions`, after Undo: an icon button (`icon: 'close'`), `aria-label` from `notices.dismiss`, white, as high as Undo. Its handler sets `undoNotice = null` as Undo's does, then calls `state.value.undo.apply()`, with the same `catch`.
- [ ] **Step 6:** In `row-menu.test.ts:309`, `refusal` can now match the Undo notice too: take the notification that has no Undo button. Run `undo.acceptance`, and that test (`-g "after a refusal"`). Expected: pass.
- [ ] **Step 7:** Take a picture of the notice at 1280 and 390 px wide, in the dark theme, and hand it to the controller for the user.
- [ ] **Step 8: Commit** `Undo notice: ✕ applies the change at once`.

### Task 2: Accounts by request, and a faster database

**Files:**
- Modify: `apps/server/test/e2e-server.ts`, `apps/client/playwright.config.ts`, `apps/client/e2e/fixtures.ts`, the detail tests in `apps/client/e2e` (and, for step 5 only, the scenario files that wait for the notice), `package.json`, `.github/workflows/ci.yml`

**Interfaces:**
- Produces: the fixture `signUpByRequest(page, username, name?)`, with the parameters and result of `signUp` (logged in, on Inbox). `signUp` stays as it is, through the form. `waitForApplied(page)` presses ✕. `waitForNotice(page)`: the old `waitForApplied`, which waits until the notice runs out.

- [ ] **Step 1:** `startE2eServer` starts Postgres with `.withCommand(['postgres', '-c', 'fsync=off'])`, as `apps/server/test/global-setup.ts` does. `playwright.config.ts` gets `fullyParallel: true`, and its comment about workers says so. It also gets `globalTimeout`: 15 minutes, and 45 in CI, whose machines take two to three times as long. Its comment says that 15 is temporary, and becomes 10 (30 in CI) when the other browser test files have moved (the design's "Afterwards"). The `test` script in `package.json` deletes `reports/vitest.json` first, so that a stopped run leaves no old report for `check:scenarios`, and runs Vitest under `timeout --foreground ${TEST_LIMIT:-120}` (without `--foreground`, Ctrl+C doesn't stop it). CI sets `TEST_LIMIT` to 360.
- [ ] **Step 2:** Use `signUpByRequest` (step 3) in place of `signUp` in the detail tests: the files in `apps/client/e2e` that aren't `*.acceptance.test.ts`, except `tree.test.ts` and `row-menu.test.ts`, which move in Tasks 6 and 7. Tests about signing up or a new account keep `signUp`, in `login-pages.test.ts` and wherever a search finds them. No `*.acceptance.test.ts` file changes its sign-up.
- [ ] **Step 3: `signUpByRequest`.**
  1. `page.context().request.post('/api/auth/sign-up/email', …)` with the body `ServerApi.signUp` sends (`acceptTerms: true`) and the header `origin`. The cookie is then in the page's context. Fail with the reply's text if it isn't OK.
  2. Push the operation that sets `timeZone` to the browser's zone: `Intl.DateTimeFormat().resolvedOptions().timeZone`, evaluated in the page, so that `timezoneId` counts. It is dated now, not a minute ahead. `pushChanges` needs an `origin` that doesn't come from the page's address, as the page is still blank.
  3. `openInbox(page)`, then wait for the empty page's own button, `getByRole('main').getByRole('button', { name: 'Add task', exact: true })`. The heading "Inbox" shows before the first sync has brought the list, and the sync status says `ok` from the start, so neither says that the app is ready.
- [ ] **Step 4: Test** in `time-zone.test.ts`: `an account made by request is in the browser's zone`. In a `describe` of its own with `timezoneId: 'Asia/Tokyo'`, as the file is in Paris, after `signUpByRequest`, Settings → Language shows a zone matching `/Tokyo/`, and the bar that offers to switch has count 0. This pins what the other detail tests rely on.
- [ ] **Step 5:** `waitForApplied` waits for the notice, presses its "Dismiss", and expects it gone. Tests about the wait itself use `waitForNotice`: look at each of the 36 calls, and at "Notification duration". ("Change applied once the notice is gone" is a server test, and stays as it is.) `useFastNotices` goes from tests that only used it to wait less.
- [ ] **Step 6:** In one run: `login-pages`, `time-zone` (both files), every file step 5 touched, and `sorts`, `shell` and `settings` as samples of step 2. Expected: pass. The other detail tests run in Task 3, where each is gone through.
- [ ] **Step 7: Commit** `Browser tests: accounts by request for detail tests, notices dismissed, files shared out`.

### Task 3: Tasks, lists, tags and links from the server

**Files:**
- Create: `apps/client/e2e/pages.ts`, `apps/client/e2e/changes.ts`, `apps/client/e2e/changes.test.ts`
- Modify: `apps/client/e2e/fixtures.ts`, `apps/client/vitest.config.ts`, `apps/client/playwright.config.ts`, and the detail tests in `apps/client/e2e`: the files that aren't `*.acceptance.test.ts`, except `tree.test.ts` and `row-menu.test.ts`, which move in Tasks 6 and 7

**Interfaces:**
- Produces, in `changes.ts` (no import of Playwright or the server):
  - `interface Change`, `interface ServerTask` (moved from `fixtures.ts`)
  - `taskChanges(tasks: readonly ServerTask[], defaultListId: Id): { changes: Change[]; idOf: (title: string) => Id }`
  - `operationsOf(changes: readonly Change[], now: number): Operation[]`
- Produces, in `fixtures.ts`: `addTaskOnServer`, `openNewTaskOnServer`, `createListOnServer`, `createTagOnServer` and `addLinkOnServer`, each with the signature and result of the helper without `OnServer`. `addTask`, `openNewTask`, `createList`, `createTag` and `addLink` stay as they are, through the app.

- [ ] **Step 1: Split, changing no behaviour.** Move the helpers that need only a `Page` to `pages.ts`, which imports `expect` from Playwright itself, and the making of operations to `changes.ts`. `fixtures.ts` re-exports both, so no test file changes. `vitest.config.ts` includes `e2e/**/*.test.ts` only for `changes.test.ts`, by name, and Playwright ignores that file. Unit tests: `a link names the tasks it joins`, `a list is made once for its tasks`, `operations are in the order of their changes`, `two calls at the same time keep their order`. Commit `Browser tests: helpers by what they need`.
- [ ] **Step 2: The new helpers.**
  - What they create is dated by the page's clock (`Date.now()` evaluated in the page), so a test that sets the clock can use them. The counter in the dates (`hlc`) goes on from one call to the next: at a fixed clock, two tasks added one after the other keep their order. Changes to records that exist already (`setTaskFields` and so on) stay a minute ahead of the real clock, as now.
  - They push through `pushChanges`, then wait until the page shows the result. `createListOnServer` and `createTagOnServer` end on its page, by pressing its entry in the sidebar or in Browse, not by loading the app anew.
  - `addTaskOnServer` and `openNewTaskOnServer` add to the list on the page, or to the default list. On a page where the dialog would fill in more (a tag's, say), they throw, and the message names the helper that goes through the dialog.
  - `addLinkOnServer` finds the other task by its title, among those the helpers made on this page or whose rows are shown, and throws if there is none.
- [ ] **Step 3: Go through the detail tests,** in three groups with a commit each. (A name below means the `.test.ts` file, never the `.acceptance.test.ts` one.) For each call, decide: does the test check the creating, or need the change to be this device's own (Undo, held, not sent, offline, history by this device, focus after the dialog closes, words recognized in a title)? Or does it sort by when a task was added? Then it stays with the dialog. Setting the page's clock is no reason to stay. Otherwise it gets the new helper, and an `untilOnServer` that only waited for the creating goes.
  1. `title-details`, `tag-picker`, `tags`, `task-pages`, `subtasks`, `edit-base`, `create-task`, `complete-task`, `date-picker`
  2. `advanced-filter`, `quick-filters`, `sorts`, `presets`, `saved-presets`, `search`, `shell`, `settings`, `lists`, `appearance`
  3. `delete-task`, `login-pages`, `polyfill`, `reload`, `sharing-pages`, `storage`, `task-history`, `time-zone`

  Run each group's files once. The commit message lists, by file, the tests left with the dialog and why, and for each test about Undo, history, syncing or working offline that was switched, why it still checks the same.
- [ ] **Step 4: Full run:** `pnpm test:e2e`, to a log file with a watcher for silence. Expected: all pass. Write down the time. If tests run out of time, lower `workers` to 3 and run again. If the run itself reaches its 15 minutes, don't raise the limit: report which files took longest, and ask.
- [ ] **Step 5: Commit** what the run made necessary, with the time in the message.

### Task 4: The app in memory

**Files:**
- Create: `apps/client/src/shell/install-app.ts`, `apps/client/ct/memory-server.ts`, `apps/client/ct/memory-server.test.ts`, `apps/client/ct/boot.ts`, `apps/client/ct/serve.ts`, `apps/client/ct/global-setup.ts`, `apps/client/ct/fixtures.ts`, `apps/client/ct/app.ct.ts`, `apps/client/playwright.ct.config.ts`
- Modify: `apps/client/src/boot/app.ts`, `apps/client/quasar.config.ts`, `apps/client/tools/build-if-changed.ts` and its test, `apps/client/vitest.config.ts`, `apps/client/package.json` (lint globs), `apps/client/eslint.config.js`, `package.json`, `.github/workflows/ci.yml`

**Interfaces:**
- Consumes: `taskChanges`, `operationsOf`, `ServerTask`, `Change` from `e2e/changes.ts`; the helpers of `e2e/pages.ts`.
- Produces:

```ts
// src/shell/install-app.ts: what boot/app.ts does now, with what differs passed in
export function installApp(options: {
  app: App;
  router: Router;
  platform: Platform;
  serverUrl: string;
  acquireLock: (onWaiting: () => void) => Promise<void>;
  fetch?: FetchLike;
}): { state: ShallowRef<AppViewState>; controller: AppController };

// ct/memory-server.ts: one user's server, around createFakeServer() of packages/sync/test/fake-transport.ts
export class MemoryServer {
  constructor(me: Me);
  /** For `Platform.transport`. Accepts what is pushed, and gives it its place in the feed. */
  transport(): Transport;
  /** Answers GET /api/me and the names of people; anything else fails as if offline. */
  readonly fetch: FetchLike;
  /** Changes from another device. Open apps hear of them at once. */
  receive(ops: readonly Operation[]): void;
  /** While true, every call fails as if offline. Setting it to false tells open apps, so that they sync. */
  set offline(value: boolean);
  /** Which pushed operations it refuses, as `FakeServer.reject`. */
  set refuses(value: ((op: Operation) => boolean) | undefined);
  /** What apps have pushed, in order. */
  readonly pushed: readonly Operation[];
}

// ct/fixtures.ts
export const test: /* Playwright's, with */ {
  openApp: (path: string, given?: Given) => Promise<Device>;
  expected: { errors: RegExp[] };
};
export interface Given {
  tasks?: readonly ServerTask[];
  tags?: readonly string[];
  /** Account settings by field, such as `saved.<id>.base`, `.view` and `.title`, and `savedOrder`. The time zone is the browser's unless given. */
  settings?: Record<string, unknown>;
}
export interface Device {
  idOf: (title: string) => string;
  /** As another device would. */
  add(tasks: readonly ServerTask[]): Promise<void>;
  setTaskFields(id: string, fields: Record<string, unknown>): Promise<void>;
  trash(id: string, type?: 'task' | 'list'): Promise<void>;
  link(prerequisiteId: string, postrequisiteId: string): Promise<void>;
  /** The device's storage refuses every write with 'The disk is full', until it is called with false. */
  failWrites(on: boolean): Promise<void>;
  goOffline(on: boolean): Promise<void>;
  /** The server refuses changes of this field, or none with null. */
  refuse(field: string | null): Promise<void>;
  pushed(): Promise<Operation[]>;
}
```

- [ ] **Step 1: `installApp`.** Move the body of `boot/app.ts` there, the appearance, guards and notices included. `boot/app.ts` keeps choosing the platform, and calls it. No behaviour changes: unit tests, `login.acceptance` and `appearance.acceptance` pass. Commit.
- [ ] **Step 2: `MemoryServer`, test first** (Vitest, with real `Replica`s on `MemoryStore`s). Tests: `what one device pushes, another pulls`, `a change received reaches an open device at once`, `offline, pushes wait, and go through once back`, `a refused change comes back as rejected`, `a page of the feed goes on where the last one ended`, `a new user has an Inbox` (the two operations `ensureInbox` in `apps/server/src/auth.ts` makes). Import `createFakeServer` by its relative path, as `web-driver.test.ts` does with the store's contract: what it does already isn't written again. Add `ct/**/*.test.ts` to `vitest.config.ts`. Commit.
- [ ] **Step 3: The gallery's build.** With `TDL_GALLERY=1`, `quasar.config.ts`:
  - has `'~@/../ct/boot.ts'` in `boot` in place of `'app'` (Quasar drops the `~` and leaves the path to the `@` alias),
  - builds to `dist/gallery`, and leaves out `vite-plugin-checker`, as `pnpm typecheck` and `pnpm lint` cover it.

  Everything else stays, so styles, Sass variables, plugins, fonts, icons, router and messages are the app's own. Generalize `build-if-changed.ts` to take the target: `spa` (as now) or `gallery` (`TDL_GALLERY=1`, output and stored hash of its own, and `ct/boot.ts`, `ct/memory-server.ts` and what those two import from `e2e/` and `packages/sync/test/` among its inputs: the rest of `ct/` runs outside the page). `.ct.ts` files are inputs of neither. Extend its test for each of these.
- [ ] **Step 4: `ct/boot.ts`.**
  - It returns a promise that ends once `window.mount({ story, props })` has been called, so Quasar mounts the app after that. Boot files load late, and Playwright calls `window.mount` right after the page's `load`, so `ct/fixtures.ts` adds an init script that defines `window.mount` as a function that waits for the boot file's own.
  - The platform: `auth: 'token'`, `device: null` (or the app would push what the device is), `loadToken` gives a fixed token (without one the app ends `logged-out` and never asks the server), `MemoryStore` and `MemoryKeyValue`, with writes that can be made to fail.
  - The order matters. `app.use(router)` opens the address the page was loaded at, which is `/`, over anything pushed before it, and `router.isReady()` never ends before that:
    1. make the `MemoryServer` with the operations given,
    2. `installApp`, which adds the guards,
    3. `router.options.history.replace(props.path)`,
    4. end the boot file's promise, so that Quasar uses the router and mounts the app,
    5. wait for the state `ready`, the operations given in the replica, and `router.isReady()`.
  - `mount` rejects with the reason if the state becomes `failed` or `logged-out`.
  - The only story is `app`, the whole app at `props.path`. Any other name is refused. One component by itself isn't needed in this plan; whoever needs it first adds it.
  - `window.tdl` has what `Device` needs: `receive`, `failWrites`, `offline`, `refuses`, `pushed`.
- [ ] **Step 5: Serving and settings.** `serve.ts`: `serveGallery(root: string): Promise<{ url: string; close(): Promise<void> }>` with `node:http`, on 127.0.0.1 and a free port, answering unknown paths without an extension with `index.html`, and giving each file its MIME type (browsers refuse a module script without one). `global-setup.ts` starts it and sets `TDL_CT_BASE_URL`. `playwright.ct.config.ts`: `testDir: '.'`, `testMatch: ['src/**/*.ct.ts', 'ct/**/*.ct.ts']`, `fullyParallel: true`, `workers: 4`, `timeout: 15_000` (30 s in CI), `globalTimeout` of 3 minutes (9 in CI), `serviceWorkers: 'block'`, reporter `list`, traces as in the browser suite.
- [ ] **Step 6: `ct/fixtures.ts`.** `baseURL` comes from `TDL_CT_BASE_URL`, as `mount` needs one. Operations are dated by the page's clock (`Date.now()` evaluated in the page, so an installed clock counts), a second before it for what is given, and at it for what comes later. An uncaught error in the page, or a `console.error` that the test hasn't said it expects (`test.use({ expected: { errors: [/The disk is full/] } })`: an object, as Playwright takes an array of two for a value and its options), fails the test with its text.
- [ ] **Step 7: Tests of the layer itself,** `ct/app.ct.ts`:
  - `a page opens with the tasks given`: `openApp('/presets/inbox/list', { tasks: [{ title: 'Buy milk' }] })` shows the row, under the heading Inbox, and no offer to switch zones.
  - `a change by another device shows`: `device.setTaskFields(id, { title: 'Buy oat milk' })`.
  - `a change made here is pushed`: complete, dismiss the notice, `device.pushed()` holds a `completedAt`.
  - `it looks as the app does`: the computed `font-family`, `font-size` and background of the body, and the height of a button, are the values the real app has, written down as constants.
  - `a change the server refuses is put back`: `device.refuse('title')`.
  - `an error in the page fails the test`, with `test.fail()`.
- [ ] **Step 8: Commands.** In `package.json`: `"test:component": "TDL_GALLERY=1 node apps/client/tools/build-if-changed.ts gallery && pnpm --filter @tdl/client exec playwright test -c playwright.ct.config.ts"`. And for building: `"dev:component"`, which runs Quasar's development server with `TDL_GALLERY=1` on port 9310 without opening a browser, and `"test:component:dev"`, which sets `TDL_CT_BASE_URL` to it and runs Playwright without a build; `global-setup.ts` starts no server when that variable is set. A build takes too long to wait for after each edit (the web app's took 25 s on 2027-01-01, type check and lint included). CI: run `test:component` after Playwright's Chromium is installed and before `pnpm test:e2e`. Lint: add `./ct/**/*.ts` and `playwright.ct.config.ts` to both globs in `apps/client/package.json`, and `ct/**/*.ts` to the `no-empty-pattern` exception in `eslint.config.js`.
- [ ] **Step 9:** Run `pnpm test:component`, `pnpm typecheck`, `pnpm lint`, `pnpm test`. Then change nothing and run `pnpm test:component` again: the gallery isn't built again. Then, with `pnpm dev:component` running, edit a component and run one test with `pnpm test:component:dev -g`, and check that it sees the edit. Report three times to the controller: the gallery's build, the tests, and edit to result with the development server. If the last is over 10 seconds, or the build over 30, stop and ask.
- [ ] **Step 10: Commit** `Component tests: the app in memory, in a real browser`.

### Task 5: The first component tests

**Files:**
- Create: `apps/client/src/components/TagPicker.ct.ts`, `apps/client/src/components/NoticeHost.ct.ts`
- Modify: `apps/client/e2e/tag-picker.test.ts`

**Interfaces:**
- Consumes: `openApp`, `Device` from `ct/fixtures.ts`; helpers of `e2e/pages.ts`.

- [ ] **Step 1: Tag picker.** Move these four, with their names and all their checks, opening the task's dialog over Inbox (`/presets/inbox/list?task=<id>`, or by its row):
  - `two tags with the same title are numbered for a screen reader`
  - `a second click on what opened the picker closes it and saves the ticks` (both halves, task detail and the create dialog)
  - `a title too long for a tag says so`
  - `the picker works by keyboard alone`
- [ ] **Step 2: See them fail.** For each, break what it checks in `TagPicker.vue` or `forms/tag-picker.ts`, see it fail, and put it back. Then delete the four browser tests. The commit message says what was broken for each.
- [ ] **Step 3: The Undo notice,** `NoticeHost.ct.ts`:
  - `✕ pressed twice applies the change once`: two presses without waiting between them, `device.pushed()` holds one `completedAt`.
  - `Undo just after ✕ does nothing`: the task stays completed, and no error shows.
  - `offline, ✕ lets the change wait`: after `goOffline(true)`, the notice goes and `pushed()` is empty. After `goOffline(false)`, it is pushed.
  - `✕ works by keyboard`: focus it, press Enter.
- [ ] **Step 4:** Run `pnpm test:component`. Expected: pass, each in about a second or two. If the tag picker's tests take more than half of what they took in the browser suite (3.4, 6.9, 4.1 and 4.9 s), stop and report: the layer isn't worth it as it is.
- [ ] **Step 5: Commit** `Tag picker: four browser tests are component tests`.

### Task 6: Tree's tests

**Files:**
- Create: `apps/client/src/components/TaskTreeView.ct.ts`; split by topic if it passes about 600 lines (`TaskTreeView.keyboard.ct.ts`, `TaskTreeView.scrolling.ct.ts`)
- Modify or delete: `apps/client/e2e/tree.test.ts`

**Interfaces:**
- Consumes: `openApp`, `Device`. `openTree(page, tasks, open)` and the other helpers at the top of `tree.test.ts` move along, on `openApp('/presets/all/tree', { tasks })`.

**No `page.goto` or `page.reload` after `openApp`:** the app and its server are in the page's memory, and go with it. Instead: a link or a tab in the app; `settings` in `Given`, also for saved presets; or `openApp` again, when nothing has to be remembered. This concerns the tests at lines 170, 373, 597, 689, 921, 1031, 1065, 1413 and 1469. The one at 170 goes to List and back in place of its reload.

Where each goes, unless reading it says otherwise (then say why):

| Tests (line in `tree.test.ts`) | Becomes | Runs on |
| --- | --- | --- |
| By keyboard (170 to 269), in a long tree (1319 to 1355) | Component | Desktop |
| Presses, "also under", width, sizes, press areas (308, 391, 446, 492, 522) | Component | Both: the layout or touch differs |
| Menu, names, hints, warning, nesting (355, 373, 406, 428, 565) | Component | Desktop |
| Contrast (597, 1500) | Component | Phone for rows, desktop for Reverse, each in both themes |
| Only a viewer (665) | Stays: two real users | Desktop |
| Too many branches (689) | Component. If it only checks a count, a unit test | Desktop |
| Rows that change (785 to 1087) | Component, other devices through `Device` | Desktop |
| Scrolling as soon as there are rows (1211) | Stays: it scrolls while the app is still loading, which `openApp` waits for | Phone |
| Other scrolling (1108, 1133, 1162, 1279) | Component | Phone, where rows have two heights and the faults were found |
| A jump to the top and the end (1251) | Component | Both |
| Reversing (1387, 1413, 1438, 1469) | Component. The reload in 1413 is checked by the scenarios "Expanded branches are remembered" and "Reversing is remembered" | As now |

- [ ] **Step 1:** Move the helpers and the keyboard tests. Run them.
- [ ] **Step 2: See each fail,** as in Task 5. Tests of the same piece of code can share one break. Then delete the old ones, and commit, with the list in the message: old test, what it became, new name, what was broken.
- [ ] **Step 3:** The same for presses, menus, names, sizes and contrast. Commit.
- [ ] **Step 4:** The same for rows that change. Commit.
- [ ] **Step 5:** The same for scrolling. Here the real browser's scrolling counts: keep the real wheel, touch and key input of the old tests, and no clock installed where the old ones had none. New tests that depend on timing run once with `--repeat-each=5`. Commit.
- [ ] **Step 6:** What is left in `tree.test.ts` says in a comment which reason of the spec's rules keeps it there.
- [ ] **Step 7:** Time `pnpm test:component TaskTreeView` and report it. Expected: under 45 s. Limit for the work on this task: 45 minutes. What hasn't moved by then stays, and goes on the list of follow-ups.

### Task 7: The row menu's tests

**Files:**
- Create: `apps/client/src/components/TaskRowMenu.ct.ts`
- Delete: `apps/client/e2e/row-menu.test.ts`

**Interfaces:**
- Consumes: `openApp`, `Device`, including `failWrites`.

- [ ] **Step 1:** Move the 19 tests. All are about focus, menus, touch and layout, so all become component tests. Repeating tasks are given with `fields: { schedule, recurrence }`. The two "that couldn't be stored" use `device.failWrites(true)` in place of the exchanged `Worker.prototype.postMessage`, and expect the console error. The rule about `goto` and `reload` of Task 6 holds here too (lines 171, 199, 318, 510, 523): "Opening such a page moves no focus" uses `openApp` again in place of its reload.
- [ ] **Step 2: See each fail,** delete the old ones, and commit with the list, as in Task 6.
- [ ] **Step 3:** Time Tree's and the row menu's tests together. Expected: about a minute.

### Task 8: The rules, and a full run

**Files:**
- Modify: `docs/design-decisions/test-driven-development.md`, `docs/developing.md`, `CLAUDE.md`, `docs/open-items.md`, and `.superpowers/sdd/2026-12-31-plan-12-list-and-tree/HANDOFF.md` (not in Git)

- [ ] **Step 1: The record.** In `test-driven-development.md`: the four levels, the limits and "When to run what" from the design's section 4, word for word in substance; the workflow's third step says unit and component tests; the alternatives get the design's approaches 1 and 3, with Cypress and Vitest's browser mode; the consequences get the gallery (the app's own build with one boot file exchanged), `build-if-changed.ts` with two targets, and new times in place of the old 4.4 minutes. The paragraph on running tests during a plan is replaced, not added to.
- [ ] **Step 2:** `docs/developing.md` lists `pnpm test:component`, and `pnpm dev:component` with `pnpm test:component:dev` for building, and how to run one test of each suite. `CLAUDE.md`: workflow steps 2 and 3 name the component tests, and one line says what to run when, linking the record.
- [ ] **Step 3: Full run,** with nothing else running and logs with a watcher: `pnpm lint`, `pnpm typecheck` and `pnpm test` side by side, then `pnpm test:component`, `pnpm test:e2e`, `pnpm test:electron`, `pnpm check:scenarios`. Expected: all pass. Put the times into the record. If the browser suite took 8 minutes or less, set its limit to 10 minutes now (30 in CI), in `playwright.config.ts` and the record, and say so in step 4.
- [ ] **Step 4:** `docs/open-items.md`: the Now line says that finishing plan 12 is next, and that moving the other browser tests comes after it. Bring the entry "Move the other browser tests" under "Next steps" up to date with the times measured, and keep its last step, the limit of 10 minutes, unless step 3 has set it already. Follow-ups from this plan get their own short list. Take `fullyParallel` and the full runs just done out of the handoff's steps, as far as no code changes after them.
- [ ] **Step 5: Commit** `Testing: four levels, and what to run when`.
- [ ] **Step 6: Review.** One final review (Opus) of this plan's commits only, with the lists from the commit messages: is any check lost, and does any component test pass for the wrong reason? One round of fixes.
