# Faster tests: design

Date: 2027-01-01. Status: approved 2027-01-01.

## Why

A full run of the browser tests takes 21 minutes, and building plan 12 meant waiting for them over and over: most of the time its agents took went on that. The author wants quick runs while building, without losing any test that matters, and wants browser tests to check that the app does what its specs say, rather than to stand in for unit tests.

## What was measured

On the author's computer, 2027-01-01, on the branch `plan-12-list-and-tree`. All tests passed.

| Suite | Tests | Time |
| --- | --- | --- |
| Vitest: domain, sync, app core, device store, client, server | about 20,400 | 40 s |
| Browser (Playwright, four workers) | 640 | 21.3 min, 61 min of test time |
| ...of which spec scenarios (`*.acceptance.test.ts`) | 187 | about 18 min of test time |
| ...of which everything else | 453 | about 43 min of test time |

- **Setup costs more than the checks.** In a sample of 51 browser tests, about 21% of the time went on signing up through the form and opening Inbox, 19% on creating tasks and closing dialogs through the UI, and 15% on waiting for changes to reach the server, mostly until the Undo notice runs out.
- **Large files hold up the end.** One file's tests run on one worker. Two workers had nothing to do after 12 minutes, while `title-details.test.ts` ran until the 21st.
- **There are no component tests.** The client's rules are in plain modules with unit tests, but how its 99 components behave (focus, keys, menus, layout) can only be tested through the whole app.
- **Little is tested twice.** Of the spec scenarios, 11 have both a server test and a browser test, which take 1.5 minutes together.

**A trial of component tests:** four tests of the tag picker were written again with Playwright's built-in `mount`, the real component and app logic, and a device in memory. They took 1.3 s each, against 4.8 s in the browser suite (one of the four checks only half of what its original does). All 20 runs passed, and nothing had to be installed. The gallery built in under a second.

## Goals

- While building, a change is checked in seconds, by the tests for what was changed.
- Finishing plan 12 doesn't wait for Tree's tests again: those of `tree.test.ts` and `row-menu.test.ts` that move run in about a minute together (8.5 minutes of test time today).
- A full browser run takes about 13 to 14 minutes after this work, and about 8 once the other files have moved too. Both are estimates, not conditions for going on. The limit is 15 minutes for now, and 10 for good once those files have moved (see "Afterwards"): a run that takes longer fails.
- The browser suite is the spec scenarios, and the few checks that need the whole app.

## Not goals

- Moving the other browser tests. That is a plan of its own, after plan 12 (see "Afterwards").
- Changing what the app does, other than the ✕ on the Undo notice, or its architecture. A component is split only where a test of it can't be written otherwise.
- Changing the spec scenarios' tests, other than how they set up.
- Android and desktop tests.

What would make this a failure: a check that is lost without anyone noticing, or component tests that pass while the real app is broken.

## Approaches

1. **Cheaper setup only.** The least work, and no test moves. But small details would still be tested through the whole app, and the suite would grow with every plan as it did.
2. **Cheaper setup, and a layer of component tests** (chosen by the author). More work, and a small page to maintain that shows the components.
3. **Another tool for the components:** Vitest's browser mode (two new packages, and the tests written anew) or Cypress, which attempt #3 used (a second browser test tool, mostly simulated input, and one browser at a time). The author chose to stay with Playwright. If `mount` turns out badly, Vitest's browser mode is the next to try.

## The design

### 1. Cheaper setup for the browser tests

- **Scenarios set up as a user would** (the author's point, 2027-01-01): an end-to-end test goes through the whole expected process, so the spec scenarios (`*.acceptance.test.ts`) keep the real sign-up form, and create their tasks, lists, tags and links through the app. Those that add things on the server today stay as they are. The helpers they use keep their names and don't change.
- **The detail tests take shortcuts,** until they become component tests (the other 453 tests, in files that aren't `*.acceptance.test.ts`). Each shortcut is a helper of its own, whose name says so.
- **Accounts for detail tests:** `signUpByRequest` has the parameters and result of `signUp` (logged in, on Inbox), but creates the account with a request to the server's real sign-up address, in the page's own browser context, so its cookie is there. The app sets a new account's time zone itself, from the device, only when signing up through the form, so the fixture stores the browser's zone on the server too. Otherwise the account would be in UTC, and the app would offer to switch zones on every page. Detail tests about signing up keep the form.
- **Tasks, lists, tags and links for detail tests:** helpers that create them on the server, as `addOnServer` does, and wait until the page shows them. A detail test about creating things keeps going through the dialog, and so does one that needs the change to be the device's own (held for Undo, not yet sent, or made offline) or that sorts by when a task was added. What the helpers create is dated by the page's clock, so tests that set it can use them.
- **A list for the reviewer:** a test that now gets its tasks from the server usually passes even if it no longer checks what it did. So each file of detail tests is gone through, and the list says which tests kept the dialog, and why the others that deal with Undo, history, syncing or working offline didn't need it.
- **Large files:** `fullyParallel: true`, so that one file's tests are shared out over the workers. If tests then run out of time, the number of workers goes down before the time limit goes up.
- **Postgres** runs with `fsync=off`, as it does for the server's tests.

No test is removed in this step. The full suite passes before the next one starts.

**Dismissing the Undo notice** (chosen by the author, 2027-01-01): a ✕ beside Undo, announced as "Dismiss", applies the change at once, as when the notice runs out. The app core can do that already (`UndoController.apply()`). The Undo spec gets the rule and a scenario, "Dismissing the notice applies the change", first. Tests that make a change in the app and then wait for it to be applied press ✕. Those about the wait itself, such as "Change applied once the notice is gone" and the notification durations, still wait. Turning Undo off in the settings was considered and not chosen: a reversible change is made without asking because it can be undone (see [Undo over confirmation](../../design-decisions/undo-over-confirmation.md)).

### 2. Component tests

- **What they run on:** Playwright's `mount`, in Chromium, with a gallery page of our own. Nothing new is installed.
- **What a test gets:** the real component, with the real `AppController` and replica on a store in memory. There is no server and no signing up. A test says which tasks, lists, tags, links and settings exist.
- **Another device:** a test can have changes arrive as if from another device, through a stand-in for the sync transport. It can also make the store or the server refuse a change.
- **What is mounted:** the smallest thing that shows the behaviour. That's often one component, but it may be a whole page with its header and the router, as for Tree, where scrolling depends on the bars around it.
- **The same look as the app:** the gallery uses the app's own styles, Quasar variables and plugins, fonts, icons, messages and theme, from the same source and not from a copy. Otherwise tests of sizes, contrast and scrolling mean nothing.
- **Where they are:** beside what they test, as `<name>.ct.ts`. They are type-checked and linted, and don't count as a change to the app for `build-if-changed.ts`.
- **Commands:** `pnpm test:component` runs them all, and takes a file or `-g` to run some. CI runs them before the browser tests.

### 3. Tree's tests and the row menu's

`tree.test.ts` (73 tests) and `row-menu.test.ts` (19) move first. For each test, one of these:

- **Unit test**, if it checks a rule.
- **Component test**, if it checks focus, keys, menus, layout, contrast or scrolling.
- **Stays**, if it needs the whole app (see the rules below).
- **Duplicate**, if another test checks the same. That test is named.

How to do it:

- **Nothing is deleted on trust.** Before the old test goes, the behaviour is broken on purpose and the new test is seen to fail. Tests that check the same piece of code can share one such break.
- **A list records each old test:** what became of it, the new test's name, and what was broken to check it. The reviewer goes through it. It's part of the plan's ledger, not of `docs/`.
- **Phone and desktop:** many of these tests run on both. They keep both only where the code or the layout differs between them in a way that matters to the check. Otherwise they run on one, and the list says why.
- **A limit:** a test that isn't steady after two attempts stays in the browser suite, and goes on the list of follow-ups. Nobody spends hours on one test.

The 20 scenarios of `tree-view.acceptance.test.ts` and those of List stay as they are.

### 4. Rules for testing

These go into [Test-driven development](../../design-decisions/test-driven-development.md), and `CLAUDE.md` and `docs/developing.md` are brought into line.

| Level | Checks | Runs on |
| --- | --- | --- |
| Unit | Rules and calculations | Node |
| Component | How a component or page behaves: focus, keys, menus, layout, contrast, scrolling | Chromium, in memory |
| Scenario | That the app does what a spec says, one test per scenario | The whole app, or the server alone |
| Whole app | Only what no other level can show | The whole app |

"Only what no other level can show" means: what is stored survives a reload, working offline, two real devices or users, signing in and sessions, several tabs, and the real server's refusals. A new browser test that isn't a scenario says in a comment which of these it is for.

A scenario goes through the app as a user would, setup included: the sign-up form, and the dialogs. Only a test that isn't a scenario may set up by request.

When to run what, and how long it may take on the author's computer (limits asked for by the author, 2027-01-01):

| Suite | When | Limit |
| --- | --- | --- |
| Unit and component tests of what is being changed | All the time, while building | 10 seconds, from edit to result |
| All unit and server tests | At the end of a task | 2 minutes |
| All component tests | At the end of a task | 3 minutes, and the build before them |
| Browser tests of the specs a task touched | At the end of a task | 2 minutes |
| All browser tests | Once per plan, before merging, and in CI | 15 minutes for now, then 10 (see "Afterwards") |

- **Browser tests aren't for iterating.** They check that a finished step does what its spec says. A new scenario's test also runs once before the work, to see it fail.
- **The limits of the full suites are enforced:** a run that takes longer stops and fails. So a suite that grows too slow is noticed, and made faster, before it holds up the work. CI has three times as long, as its machines take two to three times as long.
- **While building, component tests run against a development server,** which takes up an edit at once. Building the app first takes too long for that (25 seconds on 2027-01-01).
- The desktop app's tests run with the full browser suite. They take about a minute and have no limit of their own.
- **No repeating to be sure:** a test is run again only when it failed, or when it is new and depends on timing.
- After the last fixes of a plan, only what they touched runs again.

Where the numbers come from: Kent Beck's rule that what runs before a commit takes ten minutes at most, and a few seconds for what runs while working ([Martin Fowler](https://martinfowler.com/bliki/UnitTest.html)); and DORA's, that developers hear from automated tests in under ten minutes ([test automation](https://dora.dev/capabilities/test-automation/)). No common limit was found for end-to-end suites alone, so the ten minutes are used for that suite too, which is stricter than either source asks. The 15 until then is a judgement: 13 to 14 are expected after this work, so a limit of 10 would fail every run.

## Order

1. The ✕ on the Undo notice, cheaper setup, and a full run.
2. Component tests: the gallery and its helpers, tried out on the tag picker's four tests from the trial.
3. Tree's tests and the row menu's.
4. The rules, and a full run.

Then plan 12 is finished as its handoff says: its final review, the full suites and the merge. The step there to try `fullyParallel` is done by then.

## Afterwards

**The full browser suite's limit goes down to 10 minutes** (30 in CI), for good. That is the last step of the plan below, which isn't done before it. If a full run already takes 8 minutes or less at the end of this work, the limit goes down then.

A plan of its own, after plan 12 is merged and before plan 13, moves the other files, the slowest first: title details (97 tests, 10 minutes of test time), advanced filter, tag picker, quick filters, saved presets, editing at the same time, and so on. Composables without tests of their own get them as their files move.

## Left to the builder

- How the gallery is built and served, and how a test names what it mounts, as long as the gallery shares the app's setup.
- How the stand-in for the sync transport works inside.
- Which tests become unit tests and which component tests, within the rules above.

Calls made without asking the author: the work is done on the branch `plan-12-list-and-tree`, as Tree's tests are only there, with a review of its own commits; the file name `.ct.ts`; the limit of two attempts; the list for the reviewer in step 1; and fewer workers before a longer time limit.
