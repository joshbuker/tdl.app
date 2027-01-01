# Open items

Cross-cutting questions and follow-ups that don't belong to a single feature spec. Per-feature questions live in each spec's "Open questions" section; list them with:

```sh
grep -rn -A12 "## Open questions" docs/features
```

Like the rest of `docs/`, this file is evergreen: remove an item once it's resolved or recorded elsewhere.

## Next steps

**Now:** plan 12, List and Tree, is built on the branch `plan-12-list-and-tree` ([design](superpowers/specs/2026-12-31-plan-12-list-and-tree-design.md), [plan](superpowers/plans/2026-12-31-plan-12-list-and-tree.md)). Left to do: its final review with one round of fixes, the full test suites, and merging it (reordered by the author, 2027-01-01: plan 12 is finished first). The branch also has the first three tasks of the faster tests ([design](superpowers/specs/2027-01-01-faster-tests-design.md), [plan](superpowers/plans/2027-01-01-faster-tests.md)): the ✕ on the Undo notice and cheaper setup. Tasks 4 to 8 of that plan, the component tests, come right after the merge, on a branch of their own; then the other browser tests are moved too ("Move the other browser tests", below). `.superpowers/sdd/2026-12-31-plan-12-list-and-tree/HANDOFF.md` (on the author's computer, git-ignored) lists the steps left. After those comes plan 13, Graph. The choices to confirm from plan 12 are under "Follow-ups from plan 12", and those from plan 11, with the question whether "morning" and "evening" should set a time, under "Follow-ups from plan 11". The browser tests don't run axe yet, though [Accessibility](design-decisions/accessibility-wcag-aa.md) says they do: adding it (`@axe-core/playwright`, a new dependency) is a choice of its own.

**Move the other browser tests** (agreed 2027-01-01, after plan 12 is merged and before plan 13; no plan written yet). Tests of small details that run through the whole app become component or unit tests, as in the [faster tests design](superpowers/specs/2027-01-01-faster-tests-design.md), slowest files first: title details, advanced filter, tag picker, quick filters, saved presets, editing at the same time. **Its last step is to lower the limit of the full browser suite from 15 minutes to 10 (from 45 to 30 in CI), for good:** `globalTimeout` in `apps/client/playwright.config.ts`, and the table in [Test-driven development](design-decisions/test-driven-development.md). The plan isn't done before that.

The stack is chosen (each choice is a record in `design-decisions/`), except the payment provider, which is decided before launch (below). End-to-end encryption moved to v2.

The [thin slice](superpowers/specs/2026-11-10-thin-slice-design.md) is built: all four plans are merged into `main`. **Next:** decide what follows it: the deferred homelab check (under thin-slice plan 3) once the homelab is back, the UI/UX work (accessibility, undo, the command palette, navigation and the visual style were decided on 2026-11-30. The look stays Quasar's default until the UX and features are settled; **next is the UX and features: flows, screens and which features to build first**, see [UI and UX research](ui-ux-research.md)), and which features to build first. It was built from these plans, in order. It proves sync, auth and sharing end to end before features, per [Lessons from previous attempts](lessons-from-previous-attempts.md).

Of the [v1 build order](superpowers/specs/2026-12-15-v1-build-order-design.md), plans 1 to 12 are done (the frame, the dialogs, Dates, Subtasks and the Trash, Recurring tasks with typed dates in date fields, Task history with its conflict flags, Tags and preferred links, Quick filters, Sorts, the Advanced filter and saved presets, Natural-language entry in titles, except reminders, which come with plan 15, and List and Tree). Development databases from before plan 7 need a reset. **Next:** plan 13, Graph ([Graph view](features/views/graph-view.md)), which also picks the graph library. It has no design or plan yet. Deferred review findings from plans 3 to 12 are under "Follow-ups from plan 3" to "Follow-ups from plan 12" below.

1. [Foundation and domain](superpowers/plans/2026-11-10-thin-slice-1-foundation-and-domain.md): done and merged into `main` (reviewed, CI green). Deferred review findings are listed below under "Follow-ups from thin-slice plan 1".
2. [Sync and server](superpowers/plans/2026-11-11-thin-slice-2-sync-and-server.md), from the [sync protocol design](superpowers/specs/2026-11-11-sync-protocol-design.md): done and merged into `main` (PR #1: reviewed, CI green, including the container image smoke test). It includes the container image, Compose file and [self-hosting guide](self-hosting.md). Deferred review findings are listed below under "Follow-ups from thin-slice plan 2".
3. [Web app](superpowers/plans/2026-11-13-thin-slice-3-web-app.md): done and merged into `main` on 2026-11-26 (reviewed; pushed, CI run on push). Task 18 ran on this machine on 2026-11-26 instead of the homelab, which is down for a few weeks: the Compose stack with `ORIGIN=http://localhost:3000`, and the browser demo checklist scripted with Playwright (two accounts sharing a list, notes edits arriving in about 1.3 s, a prerequisite chain with next up, a rejected loop, removing a collaborator, revoking a session, and logging in again after a session expired). Every step passed. The plan includes the device storage and app core that Android and Electron reuse. Deferred review findings are listed below under "Follow-ups from thin-slice plan 3".
   - **Deferred: the homelab deployment check.** What running locally can't show, to check once the homelab is back:
     - HTTPS: the `Secure` session cookie and the `wss://` live-update socket.
     - The reverse proxy passes websocket upgrades on and keeps `Origin` and `Host` as the browser sent them.
     - The proxy doesn't drop quiet live-update sockets: the server sends no keepalive pings, so a short idle timeout means reconnects and up to 30 s of lag after each drop.
     - `TRUST_PROXY=true` with a proxy that overwrites `X-Forwarded-For`, so the sign-up and sign-in rate limits see real client addresses.
     - `ORIGIN=https://tdl.app` (the server ignores a trailing slash and capital letters).
     - Live edits still arrive within a second or two over the LAN and through the proxy, and the image builds and runs on the VM.
     - The Android app on a real phone over HTTPS at `https://tdl.app`: a release build, so no cleartext.
     - A link in a task's notes opens the phone's browser, and a `mailto:` link its mail app (Capacitor hands any address outside the app to Android; not checked on a device yet).
     - Real airplane mode on the phone: offline changes, then catching up.
     - Search's index build on the phone with about 5,000 tasks: the total time, whether any idle step (100 tasks) blocks the UI for over 100 ms, and the memory used. On desktop it took about 0.2 s in total, at most 10 ms per step (see [Client search](design-decisions/client-search.md)); no emulator measurement was made. Also the cost of updating the index after a sync: search compares the fields of every changed task.
     - The desktop app built for and running against `https://tdl.app`.
4. [Android and Electron](superpowers/plans/2026-11-26-thin-slice-4-android-and-electron.md): done and merged into `main` on 2026-11-30 (reviewed, CI green). Task 9 walked the phone and desktop demo locally on 2026-11-29 and 2026-11-30, with the emulator headless and the desktop app driven by Playwright under `xvfb-run` (see [Building the apps](building-the-apps.md)), and every item passed with no fixes: the emulator synced its offline changes 14.5 s after reconnecting; notes edits took about 1.3 s each way between the browser and the desktop app; a revoked emulator showed the login page and emptied its database, and an expired one kept its unsynced changes and synced them after logging in again; with the server stopped, the emulator and the desktop app each linked A and B the opposite way, and about 8 s after the server started both showed both links flagged "In a loop"; and after 200 changes in the browser while the emulator was offline, it showed them all 12.7 s after reconnecting (mostly the socket's backoff), or 2.2 s from a cold start. The full suites passed. The whole-branch review found 1 important and 6 minor issues; one fix round handled them, and the rest are listed below under "Follow-ups from thin-slice plan 4". Parked review findings are in `.superpowers/sdd/` on the machine that ran them (git-ignored); the deferred ones are listed below under "Follow-ups from thin-slice plan 4". Covers the Capacitor and Electron SQLite drivers, bearer-token platforms, the Capacitor and Electron Quasar modes, and the phone and desktop parts of the demo checklist. Researched 2026-11-13 (rechecked 2026-11-26: `@capacitor-community/sqlite` 8.1.1, Capacitor 8.6, Electron 45.3.4 in nixpkgs with `node:sqlite` working in it):
   - **Android SQLite:** `@capacitor-community/sqlite` 8.x (MIT, Capacitor 8). `@capgo/capacitor-fast-sql` (MPL-2.0) is the fallback if bridge throughput is a problem. `@capawesome-team/capacitor-sqlite` fails the licence rules (paid), and `jeep-sqlite` is unmaintained since 2024.
   - **Quasar's Capacitor mode** uses Capacitor 8, with `src-capacitor/` as its own pnpm install root. Keep the default `https://localhost` origin.
   - **Sign-in from the apps:** Better Auth's first-login CSRF check validates `Origin` on sign-in and sign-up even without cookies, so `trustedOrigins` includes `APP_ORIGINS`, and the server checks the origin of every sign-up and sign-in itself, since Better Auth's username sign-in has no check (done in thin-slice plan 4, Task 1). Bearer sign-out sends no cookie and isn't checked.
   - **Electron:** 45 (Node 24, Chromium 156). SQLite through `node:sqlite` in the main process (release candidate stability), with `better-sqlite3` 13 (MIT, Node-API prebuilds) as the drop-in fallback. Quasar's Electron mode defaults to `@electron/packager`.

   Decided for plans 3 and 4:
   - **Live updates:** built, as decided in [Live-update authentication](design-decisions/live-update-authentication.md): cookie for the browser web app, session token in the first message for everything else, an `Origin` allow-list scoped by credential (`APP_ORIGINS`), and CORS for the Capacitor apps. Electron's window origin is `tdl://app` (below), added to `APP_ORIGINS` in plan 4.

   Decided for plan 4 (2026-11-26):
   - **Server address:** a build-time `TDL_SERVER_URL` for the apps. [Choose a server](features/account/choose-server.md) stays a later feature.
   - **Testing Android while the homelab is down:** the Android emulator, reaching the laptop's server through `adb reverse` at `http://localhost:3000`. A real phone joins the deferred homelab check.
   - **Desktop origin:** the window loads the app from a private `tdl://app` scheme, so it has a real origin instead of `null`.
   - **Session tokens:** OS-protected storage: the Android Keystore through `@aparajita/capacitor-secure-storage` (MIT, about 559,000 downloads a week, AES-GCM with a Keystore key; chosen over `capacitor-secure-storage-plugin`, which is as popular but encrypts with RSA and PKCS#1 v1.5 padding and is still 0.x), and Electron's `safeStorage` on desktop.

**README pictures:** retake them (`pnpm screenshots`, about half a minute) once the features that change the look and feel are built: the Graph and Calendar pages, which could each have a picture of their own. The README says those two pages aren't there yet; update that too.

### Screen map and core flows: in progress

Every screen is mapped for desktop and tablet **and** for phones, side by side, with the on-screen keyboard drawn wherever there's typing, so nothing is missed on mobile.

Started 2026-11-30 (brainstorming; no design doc yet). The goal is one document mapping every screen and how you move between them, walking capture, organise, plan, do and review, with each screen's actions and controls, before more features are built. Agreed so far:

- **Scope:** v1 specs only. All 13 v2 specs (Focus, Board, Triage review, Statuses, and the rest) are left out of the map for now.
- **Home:** the List page with the Today preset. Today already hides blocked tasks, so it shows today's next-up tasks.
- **Pages and presets are both first class in navigation** (confirmed 2026-12-14): presets in the sidebar and tabs, a page switcher in every page's header, a built-in preset per list and per tag, and each preset remembering its page, sorts and added filters. Recorded in [Pages and presets](design-decisions/pages-and-presets.md).
- **Navigation** (2026-12-14): phone tabs Today, Inbox, Upcoming, Search, Browse, with a floating + for adding; the sidebar and Browse list presets, saved filters, lists, tags, then Trash and Settings. Recorded in [Navigation](design-decisions/navigation-tabs-and-sidebar.md). Quick filters on top of any preset, and a visible "Changed · Reset" on any preset that differs from its defaults. Wireframe: [navigation](superpowers/specs/wireframes/2026-12-14-navigation-v2.html), desktop and phone.
- **Calendar, like Google Calendar adapted for tasks:** Day, Week and Month layouts plus a rolling Schedule (a list grouped by date from today forward, with overdue tasks under "Earlier"). Untimed tasks go in the all-day row, or first under each date. Tasks have checkboxes and can be completed there; dragging onto a time sets it, with a non-dragging alternative. On the calendar the layout decides the dates and the preset decides everything else. The user called this "a reasonable enough start"; the calendar spec still says day, week and month only.
- **Task detail:** B1 chosen (2026-12-14): Todoist-style layout (content on the left: title, notes, subtasks, then Prerequisites and Postrequisites, then Activity; attributes in a sidebar on the right; chips on phones). From #3: a dialog over the current page, full screen on phones; choosing a linked task opens it in place, with a Back button along the path; a ⋮ menu on each linked task (Open, Unlink). Copy link and Show in graph in the header, no Previous and Next. Done subtasks and linked tasks stay listed, crossed out. Labels say prerequisites and postrequisites, as #3 did. Recorded in [Edit a task](features/tasks/edit-task.md). Wireframes: [desktop, round 4](superpowers/specs/wireframes/2026-12-14-task-detail-b1-v4.html) and [phone](superpowers/specs/wireframes/2026-12-14-task-detail-phone.html) (fragments for the brainstorming companion, dark; the desktop file's phone column is an older sketch). On phones: full screen, attributes as wrapping chips with "+ Add", pickers in bottom sheets, the comment box pinned to the bottom, and the back gesture working like Back. Order on the left for now: notes, subtasks, prerequisites and postrequisites, then comments. The badge on a blocked task reads "1 open prerequisite". Back shows only after moving to a linked task, the same on every platform, and Close always closes. Search and the command palette are one box (2026-12-14): `/` and Ctrl+K open it, with tasks and lists first, then commands; on phones it's the search button. Wireframe: [search and commands](superpowers/specs/wireframes/2026-12-14-search-and-commands.html), desktop and phone. **Tree and Graph under a preset** (2026-12-14): they show the tasks matching the preset and quick filters, plus the tasks on paths between them, dimmed as outside the filter; recorded in [Tree view](features/views/tree-view.md) and [Graph view](features/views/graph-view.md). **Graph layouts** (2026-12-14): both in v1 behind a Clusters | Steps toggle: Clusters is free-floating, as in #3, and Steps puts each task one column right of its furthest prerequisite; wireframe: [graph layouts](superpowers/specs/wireframes/2026-12-14-graph-layouts.html). **Dragging on the graph** (2026-12-14): a drag mode in the header (Move, Add postrequisite, Add prerequisite, more later); a plain drag pans, and on phones a long press starts a node drag. On desktop, dragging a node's body moves it (it resettles afterwards, as in Obsidian) and dragging its handle or Shift-dragging links it; on phones a plain drag pans and a long press starts what the mode says, including Move. The mode defaults to Add postrequisite, per device. Recorded in [Graph view](features/views/graph-view.md). **Tree rows** (2026-12-14): Quasar's tree as in #3, tidied: arrow, small checkbox, title, elbow connector lines, scrolling sideways instead of cutting titles off; recorded in [Tree view](features/views/tree-view.md). Focus on a task is deferred; a setting chooses whether a repeated task expands in one place (default) or everywhere; repeated tasks say where else they appear. Every v1 screen is mapped, and written up in the [screen map design](superpowers/specs/2026-12-15-screen-map-design.md) (approved 2026-12-15). The work follows the [v1 build order](superpowers/specs/2026-12-15-v1-build-order-design.md) (approved 2026-12-15). Undo is settled (2026-12-15): a change is held while its Undo notice shows and applied once it's gone, like Undo Send, for tasks, lists, tags and sharing alike; one held at a time, typing not held, and held changes kept across closing the app, with a warning where possible (see [Undo](features/tasks/undo.md)). Plan 1 is split in two (2026-12-15): 1a, the frame (navigation, presets, all of Personalization, names, empty states, placeholders), then 1b, the dialogs (task detail, create, search and palette, Undo, slice leftovers). The [plan 1a design](superpowers/specs/2026-12-15-plan-1a-frame-design.md) is approved (2026-12-15), and its [plan](superpowers/plans/2026-12-15-plan-1a-the-frame.md) is written and was checked against the code twice (2026-12-15); approved by the user on 2026-12-16. Plan 4, Subtasks and the Trash, is merged into `main` (2026-12-24, locally; not pushed; [design](superpowers/specs/2026-12-24-plan-4-subtasks-and-trash-design.md), [plan](superpowers/plans/2026-12-24-plan-4-subtasks-and-trash.md)): Tasks 1 to 11 are done and reviewed, and the whole-branch review passed after one fix wave. Subtasks and Delete a task are Implemented; Lists stays Specified (changing the default list is open, and "Pick between lists with the same title" isn't built). Its deferred findings are under "Follow-ups from plan 4 (Subtasks and the Trash)", and its ledger is `.superpowers/sdd/2026-12-24-plan-4-subtasks-and-trash/progress.md` (git-ignored, this machine only). What comes next is under "Next steps" above. Plan 3 (Dates, once plan 2) is merged into `main` (2026-12-24; [design](superpowers/specs/2026-12-23-plan-2-dates-design.md), [plan](superpowers/plans/2026-12-23-plan-2-dates.md)): Time zone, Schedule, Deadlines and Prioritize date are Implemented; Today and Upcoming are real pages. **Renumbered on 2026-12-24:** the v1 build order is now 27 plans in one sequence; the frame, the dialogs and Dates (once 1a, 1b and 2) are plans 1 to 3, and older text here uses the old numbers. Decisions made while building plan 2 that changed behaviour: the date pickers follow the agreed wireframe over the plan (Deadline offers Today, Tomorrow, End of next week, None; Prioritize has Next week, its first day, in place of End of next week); the time zone list on phones is Quasar's top dialog, not a bottom sheet, so the keyboard doesn't cover it; the chosen zone shows as city and offset, e.g. "Los Angeles (UTC-08:00)"; `/` opens on Today, the default start page; Playwright runs with 4 workers (see [Test-driven development](design-decisions/test-driven-development.md)). Plan 2's ledger (progress, rulings, deferred findings) is in `.superpowers/sdd/2026-12-23-plan-2-dates/progress.md`, git-ignored, this machine only. Plan 1b, the dialogs, was merged on 2026-12-23 ([design](superpowers/specs/2026-12-23-plan-1b-dialogs-design.md), [plan](superpowers/plans/2026-12-23-plan-1b-the-dialogs.md)); its deferred findings are under "Follow-ups from plan 2 (the dialogs)", and its ledger is `.superpowers/sdd/2026-12-23-plan-1b-the-dialogs/progress.md`. Decisions made while building plan 1b that changed behaviour: completed tasks are hidden by default, with their completion time when shown (as the specs say); the "filters hide everything" empty state's Reset turns on completed and blocked tasks; `www.` addresses in notes become links; after linking an existing match, the create dialog follows the "keep the create dialog open" setting (see [Link tasks](features/dependencies/link-tasks.md)). Release-age exceptions for markdown-it and MiniSearch end on 2026-12-30 and 2026-12-29 (below). Plan 1a, the frame, is merged into `main` (2026-12-22, locally; not pushed). After the author compared screenshots with the wireframes, the screens follow them under a light-touch visual style ([Visual style](design-decisions/visual-style.md)), backgrounds are dark-theme only and stay a faint tint, as in #3, the header keeps to one line beside the sidebar (Share and Sort move into ⋯ below about 840 px, the switcher becomes "List ▾" below about 760 px), and an edit is stored before it is shown, so nothing seen is lost on a reload. Plan 1a's ledger is in `.superpowers/sdd/2026-12-15-plan-1a-the-frame/progress.md`, also git-ignored; on another machine, read `git log` for the merge of `plan-1a-the-frame`. Rulings made during that run that change the plan: time format goes under Language and region (screen map), not Appearance; changes made outside Settings (page switch, show/hide, Reset) write this device's override when it has one, else the account (rule added to Personalization); Reset navigation's behaviour per mode is an open question in Personalization. The user switches from Todoist once all of v1 is built (decided 2026-12-15), so the order is about building well, not about using it sooner. Built feature by feature with placeholders: [Build v1 feature by feature](design-decisions/build-v1-feature-by-feature.md). Open: how to build iOS without an easy Mac (options in the build order).
- **Capture** (started 2026-12-14): two kinds, a very quick jot with minimal effort, and a more detailed capture (breaking a task down, or typing up tasks from a meeting). One create dialog covers both, as in Todoist. Also wanted: a quick-add shortcut on phone and desktop that opens a small capture window outside the app, straight into the Inbox, and voice-to-text capture. Quick add outside the app is v1: [Quick add from outside the app](features/tasks/quick-add.md). Voice capture is v2, and smarter than dictation: an AI assistant you talk to that creates tasks, like Todoist's Ramble: [Voice capture](features/tasks/voice-capture.md).
  - **Android quick add entry points:** all four in v1 (2026-12-14): a quick settings tile, a press-and-hold shortcut on the app icon, a one-button widget, and Share to TDL App. The user's launcher, Niagara, opens Todoist's quick add on a tap today; TDL App's should replace it. Niagara's tap action is set to Todoist's "Add task", the shortcut Todoist offers on its app icon, so TDL App's "Add task" shortcut covers it. Check it on the user's phone once built.
  - **Desktop quick add on Wayland:** check that Electron's system-wide shortcut works under Wayland (the user's desktop), and what the fallback is if it doesn't.
  - **Create dialog, agreed (2026-12-14):** the compact proposal with chips for list, dates, tags and other details, plus #3's search for existing tasks shown as a list of matches, to catch duplicates (from task detail, a match is linked instead of opened). Title and description in one box, as Todoist does: the title in a larger font, a line, then the description in a smaller one. It opens as one empty box, with chips and matches appearing once you type; Enter adds, Tab or Shift+Enter moves to the description; "+ Add subtask", "+ Add prerequisite" and "+ Add postrequisite" open it already linked. Recorded in [Create a task](features/tasks/create-task.md). Wireframes: [desktop](superpowers/specs/wireframes/2026-12-14-create-dialog-v2.html) and [phone](superpowers/specs/wireframes/2026-12-14-create-dialog-phone-v3.html) (fragments for the brainstorming companion, dark). On phones: a sheet above the keyboard; one line of ⋯ menu on the left, the main fields scrolling sideways in the middle, and an up-arrow save on the right; recognised words in filled cells ([wireframe](superpowers/specs/wireframes/2026-12-30-recognized-words-cells.html)); matches float above the sheet.
- **Settings** (started 2026-12-15): its own page, reached from the sidebar and Browse. On desktop, a list of categories on the left with the chosen one on the right; on phones, the category list, then tap into one. An "Account | This device" switch at the top of Settings chooses what you're editing, and Settings always opens on Account. In Account mode, a setting this device overrides says so underneath. In This device mode, each setting shows "Same as account" or its own value with the account's beneath it and "Use account" to drop the override, and the page clearly marks that you're editing this device (the switch and the indicators were agreed; the look in the wireframe wasn't). Proposed categories, not yet confirmed: Account (username, email, password, two-step login, devices, delete account), Language and region (language, time zone, 12/24-hour time), Appearance (theme, text size, background, notice duration, sounds), Navigation (pages, what the app opens on, phone tabs), Notifications, Tasks (keep create dialog open, default reminder, expanding repeated tasks), Keyboard shortcuts, Integrations (API tokens, MCP), Import and export, Server (which server, link to billing). Categories confirmed 2026-12-15. Settings save as they change.
- **Sharing** (started 2026-12-15): a Share button in the header of a list and of task detail, and Share in their ⋮ menus, opens a dialog (full screen on phones) with people and roles, invite by username, the invite link and Activity, like Google Drive. "Shared with me" is a built-in preset, always shown, as is Invitations. Agreed with its wireframe: [share dialog](superpowers/specs/wireframes/2026-12-15-share-dialog.html). Notifications live behind a bell in the header. Invitations show there as notifications, and opening one goes to it on the Invitations page, which the sidebar and Browse always list, beside Trash and Settings; recorded in [Navigation](design-decisions/navigation-tabs-and-sidebar.md). Server admin is an "Administration" group in Settings that only admins see (accounts, sign-up and invites, billing and trials, limits and push, admin log), for now.
- **Trash** (2026-12-15): newest first, grouped Today, This week, Earlier; each row has the title, list, who trashed it, days left and Restore. A trashed list is one expandable row. Opening a trashed task shows it read-only with a Restore notice. Items can be selected for bulk Restore or Delete permanently, beside Empty Trash. Recorded in [Delete a task](features/tasks/delete-task.md). Wireframe: [Trash](superpowers/specs/wireframes/2026-12-15-trash.html).

## Deferred past the thin slice

- **Breached-password check** at sign-up (see [Account details](features/account/user-validation.md)). The slice checks length only. Options:
  - **Allow the password if Have I Been Pwned can't be reached**, logging a warning. Self-hosted servers without internet still work.
  - **Refuse sign-up if it can't be reached.** Strict, but self-hosters without outbound internet couldn't sign anyone up.
  - **Make it a server setting**, on by default, so self-hosters without internet can turn it off.

- **Devices after a server restore.** Restoring a backup (see [Self-hosting](self-hosting.md)) rewinds the server's feed, so feed IDs that devices already pulled are handed out again for new entries, and devices that pulled past the backup would skip them. Devices may also hold changes the server acknowledged after the backup and has now lost. Options:
  - **Server instance ID:** the server keeps a random ID that a restore changes (e.g. the admin runs a command after restoring); pulls return it, and a device that sees a new one pulls its whole feed again and re-sends its own operations.
  - **Feed IDs that never repeat across restores**, e.g. starting each server start above the highest ID ever issued, kept outside the database. Devices still need to detect the gap to re-send lost changes.
  - **Document it only:** after a restore, every device signs out, clears its local data and signs in again. Changes made after the backup are lost.

- **Automated tests for the Android app**, decided before plan 15 (Reminders and notifications), when the Android-only code grows: notifications, quick add, the widget and tile. Today the web build (`pnpm test:e2e`, with phone-sized viewports for the phone layout) and the desktop app (`pnpm test:electron`) have suites, but Android was only checked by hand with the emulator in plan 4. The shared client is covered through the browser; what no test reaches is the Android layer: native SQLite, the Keystore session token, the back gesture, and later notifications, the quick settings tile, the widget, the app-icon shortcut and Share to TDL App. Browser tests also click with a mouse unless they use Playwright's `tap()`, so a fault that only touch has needs `tap()` or the emulator. Evaluate fresh, per `CLAUDE.md`, before choosing. Options to start from:
  - **Playwright's Android support:** drives the app's WebView over `adb`, reusing the existing Playwright tests and fixtures. Experimental, and it can't touch native UI (notifications, tiles, widgets).
  - **Appium with WebdriverIO (UiAutomator2):** switches between the WebView and native UI in one test, so it reaches notifications and widgets. A heavier setup and a second test stack.
  - **Maestro:** short YAML flows over the emulator, with native UI and WebViews. Simple, but a separate test language from the rest of the suite.
  - **Android's own instrumented tests (Espresso, UI Automator):** native-first, in Kotlin or Java, for the native plugin code. They don't see the Vue app well.
  - **Keep the manual emulator checklist:** walk a scripted checklist each plan that touches Android, as plan 4 did. No new tooling, but nothing catches a regression between walks.
  - Whichever is chosen: whether it runs in CI (an emulator needs KVM) or only locally, headless, as the Electron suite does.

- **Research UI/UX design before polishing the app.** The slice uses plain Quasar components, enough to drive the scenarios. Before the work that makes TDL App look good and flow well, do a research pass on how to design its UI and UX: current, well-regarded approaches and sources, including design systems, navigation, layout and interaction patterns for task apps. Then record what to follow in `design-decisions/`. A first pass (2026-11-26) is in [UI and UX research](ui-ux-research.md): findings with sources, candidate decisions to settle, and what's still to research.

## Current state and history: constraints for later

Left from an audit of every spec against [Current state and history](design-decisions/current-state-and-history.md) on 2026-11-11.

- **Compaction** ("may be needed later", [Offline first](design-decisions/offline-first.md)) must not drop operations that task history, undo or metrics need.

## Follow-ups from thin-slice plan 1

Minor findings from plan 1's final review, deferred. Fix each when its area is next touched:

- A title of only U+0085 (next line) is accepted, because `String.prototype.trim` doesn't strip it. Zero-width characters (U+200B, U+180E) are accepted too. Decide whether they count as blank.
- `checkNewLink` accepts a task ID missing from the graph when `canEdit` allows it, e.g. if the access data and the task list disagree. It should reject such IDs as `not-editable`.
- `redundantLinkIds` slows down on very high fan-out (about 300 ms for one task with 3,000 postrequisites). Check before graph views call it on every render.
- `buildGraph` indexes a link twice if the same record is passed twice.
- Licence exceptions are keyed by package name only, so a package that later changes licence would still pass. Key them by name and licence.
- The CI workflow has no `permissions: contents: read` block.
- The scenario check ignores `~~~` code fences, doesn't report two tests for one scenario, and lets two specs with the same title collide.
- Add a randomized test comparing the pruned redundancy search with the unpruned `hasPath`.

## Follow-ups from thin-slice plan 2

Findings from plan 2's final review, deferred.

- **Push must stay push-before-pull.** A constraint on any refactor of `Replica.syncOnce`: if sync pulled first, an operation whose reply was lost could be forgotten by the pull and then re-added by the retry's `accepted`, leaving a confirmed operation for a record the device no longer has.
- **Global feed-write lock.** Every write on the server takes one lock, so writes run one at a time. Fine for the slice. Options if write load grows:
  - **Keep the global lock.**
  - **Pull watermark with finer-grained locks:** pulls stop at the highest feed ID below which every ID has committed, so writers no longer need to commit in order.
- **Pushing is slow per operation:** the server applies each pushed operation in its own transaction, with about 15 statements sent one after another (measured 2026-12-27 on the Catch-up conformance test: 2,000 pushed operations took 13 to 14 s with a normal Postgres, 3.7 s of it waiting for commits to reach the disk, and about 9 s with `fsync=off`). A device back from a long time offline waits about 7 ms per change, under the global lock above. The device's own state rebuilds took only 0.65 s of that test. Options:
  - **One transaction per batch, with a savepoint per operation:** one commit, lock and feed check instead of one per operation, and a rejected operation still doesn't abort the others. The lock is held for the whole batch, and devices are notified once, at the end.
  - **Fewer statements per operation:** load the task, its list and their grants in one query, and take the lock once (`applyOperation` takes it again).
  - **Leave it:** ordinary pushes are a few operations.
- **Unindexed scans on `operations`**, run under the global lock on every `moveTask`, grant and revoke: the history query filters `record_id` without `record_type`, so the `(record_type, record_id)` index isn't used, and `linksTouching` filters `meta->>'kind'` with no index. Options:
  - **Add an index** on `operations(record_id)`, and expression indexes on the two ends of `createLink`.
  - **Filter by type and ID pairs**, so the existing index applies.
- **End-to-end encryption (v2) and the Inbox:** the server can't write an encrypted title, so Inbox creation, at sign-up and when `GET /api/me` repairs a missing one, moves to the device. Two devices could then each create one. Options:
  - **Derive the Inbox ID from the user ID**, so both devices write the same record.
  - **Create the list on the server without content**, and let the device name it.
- **An existing but invisible ID answers `forbidden`**: `createList`, `createTask` or `createLink` with an ID that already exists where the user can't see it. The [error contract](design-decisions/error-contract.md) says they learn nothing, but UUIDv7 IDs make probing impractical. Options:
  - **Answer `not-found`**, or a generic conflict code.
  - **Leave it as is.**
- **Spec wording in [Sharing](features/app/sharing.md), "Grants only add access":** its Given (bob is an editor of House, then alice shares Paint fence with him as a viewer) can't be set up through the API, because the server refuses a lesser grant as `already-shared`. Options:
  - **Reword the Given** so the task grant comes first.
  - **Allow lesser grants.**
- **Device clocks far in the future** win newest-wins for good if a device's clock is wrong. Options:
  - **Reject** operations whose HLC is beyond now plus a margin.
  - **Clamp** such HLCs to now plus the margin.
  - **Leave it.**
- **Rate limiting:** `@fastify/rate-limit` is registered with `global: false`, but no route opts in, so it does nothing. Sign-up and sign-in rely only on Better Auth's limiter, which is on only when `NODE_ENV=production` and untested. Sync, invitation and session routes are unlimited. Options (possibly combined):
  - **Opt routes in** to `@fastify/rate-limit`.
  - **Remove the plugin** and rely on Better Auth and the reverse proxy.
  - **Test Better Auth's limiter.**
- **Duplicate grants:** two pending invitations for the same person and target, both accepted, make two grants, because accepting doesn't re-check `already-shared` and `grants` has no unique constraint on user and target. Removing the collaborator then takes two deletes. Options:
  - **A unique constraint, and a re-check on accept.**
  - **No duplicate invitations:** refuse or reuse one at creation.

## Browser tests that sometimes fail in CI

Each failed once on `main` on 2026-12-30 and passed in the runs around it. Not looked into yet:

- `advanced-filter.test.ts`, "on a phone, the page follows each condition of a nested filter at once": the Task dialog was still open after 5 seconds.
- `saved-presets.test.ts`, "deleted on another device while it is open, a tab and the start, nothing breaks": the message that it is gone didn't show within 5 seconds.

## Follow-ups from the faster tests

- **An invitation can be refused when it is sent at once:** a person who creates a list, invites someone right away and dismisses the Undo notice quickly may have the invitation refused, because it can reach the server before the list does. Found in the review of the ✕ on the Undo notice. Options: hold the invitation until the list has synced; try again after a "not found" while changes are waiting to sync; leave it, as the error notice says so.
- **The Undo notice doesn't follow the light theme** (the author, 2027-01-01): it looks as if the dark theme got stuck on for it. Quasar's notices are dark grey in both themes by default, and nothing in the app changes that, so the light blue Undo and the grey ✕ were chosen for dark grey too. Give it a light look in the light theme, with its own blue and grey, and measure the contrast: 4.5:1 for the text and for Undo's word, 3:1 for its outline and the ✕. The short notice after copying something (`useCopy.ts`) has the same default. It's all in `NoticeHost.vue`, apart from that one.

## Follow-ups from plan 12 (List and Tree)

Choices made while building, for the author to confirm or change:

- **On Tree, a completed task goes under the completed task it waited on,** so it isn't at the top level. Option: completed tasks always at the top level.
- **A task outside the filter that is only there to connect others never starts a branch,** even when a loop of links leaves nothing else to start it. Its dimmed row would show what the filter hides.
- **A completed task whose prerequisite is still open, and isn't in the tree, keeps its "1 open prerequisite" badge,** as task detail does.
- **A task with more than 5,000 tasks directly under it can't be unfolded.** The line about too many open branches is the only explanation. Option: show part of a branch.
- **The Reverse button shows its label only in windows from 1180 px wide,** more with larger text. Below that it is an icon with a tooltip, so that a preset's name isn't cut short.
- **Implied deadlines show on every row of a branch,** as on List, so the same date repeats down it. Option: on Tree, show only a task's own deadline.
- **The ⋮ of every row on Tree is at the right end of the widest row,** so one very wide row pushes them all off screen, until the user scrolls sideways or makes the window wider. On desktop the rows stay that wide after the long title has scrolled away, as the tree never gets narrower, and the sideways scrollbar is at the bottom of the whole tree. Option: keep ⋮ at the edge of the screen, where it would cover text.

Touch sizes below our 44 px on phones, all above WCAG's 24:

- **A title on a row of two lines** can be tapped over 31 px of height. 44 would cover the dates under it.
- **The number of places ("⧉ 2")** is 44 px wide and 28 px high: its own line of 22, and 6 above it. Higher, it would cover the letters of the title, so that pressing the title would open the list of places.

Deferred review findings. None loses data:

- **Speed with very many tasks:**
  - A List of 1,500 tasks opens in about 0.9 s, of which 0.3 s is for the rows' menus. At 100 tasks they cost about 20 ms. Options: one menu for the whole list; draw only the rows near the screen, as Tree does.
  - Counting what is inside the folded rows takes 160 to 195 ms in a chain of 1,000 tasks with 500 branches open. Option: count from the bottom up, once for all rows.
  - Sorting by blocks in total takes about 210 ms in a chain of 5,000 tasks.
- **Keyboard focus in rare moments:**
  - A row removed by another device while its menu is open leaves focus nowhere.
  - After a choice made before the menu has faded in, Quasar focuses ⋮ again about 0.3 s later, even if the user has moved on.
  - On Tree, a task opened from the command palette while nothing had focus gives focus to the last row used in the tree when it closes (`giveBack` in `TaskTreeView.vue`).
  - Pressing ✕ or Undo on the Undo notice by keyboard leaves focus nowhere.
  - The Undo shortcut shows only in a mouse tooltip, so keyboard users don't see it.
  - When Tree's Tab stop has scrolled out of the drawn rows, Tab enters at the first drawn row, up to a screen above what is in sight, and the page jumps there (`useDrawnRows.ts`).
- **Rows that may slip:**
  - On iOS the page is pinned while a dialog is open, so changes behind it may move Tree's rows. Read in the code, not tried: there is no iOS app yet.
  - In a hidden tab scrolled to the very bottom, a removal and then an addition may move the rows once.
- **Scrolling Tree:** its sideways scrollbar is at the bottom of the whole tree, not of the screen. On phones and in narrow windows, where rows have two heights, a jump to the end (End, or the scrollbar) can stop a few rows short, as the page grows while rows are measured. The last changes to scrolling (jumps, and scrolling right after the page opens) were tried in headless Chromium only, not in the Android emulator.
- **Messages that don't show:**
  - "Skip this occurrence" or "Complete forever" refused just as its row goes away shows no error.
  - A change that the device's storage fails to write is only reported in the console, on every page (older than this plan).
- **Screen readers on List can't tell a schedule from a deadline by words:** the schedule's icon is hidden from them. Tree's rows say "Scheduled". Option: the same on List.
- **With text at 150%, a short preset name is cut on Tree** in some windows narrower than about 1240 px. List cuts it at other widths.
- **Tests:** the property tests of folding cover only the normal direction, not the reversed one. Tree's drawing and focus were tried only in Chromium, not in Safari or Firefox.

To settle in plan 13: [Graph view](features/views/graph-view.md) adds "any tasks on a path between two matching tasks, as in Tree view", but Tree adds only incomplete tasks between incomplete ones.

## Follow-ups from plan 11 (Natural-language entry)

A title is read with the same date parser as the date fields, so most of these hold in both. Recognized words show as cells before anything is saved, and pressing a cell turns it back into text.

Choices made while building, for the author to confirm or change:

- **A weekday typed on that same day means next week's:** "Party thursday", typed on a Thursday, is a week later. "This thursday" is today, and so is "thursday at 5pm" while 5pm is still to come.
- **A comma, colon, semicolon or full stop after a part that starts the title goes with it:** "Tomorrow, call Bob" is saved as "call Bob". Other marks stay: "Tomorrow - call Bob" leaves "- call Bob", and "Tomorrow! Call Bob" leaves "! Call Bob".
- **"Start" and "prioritize" are ordinary words** as the title's first word, unless "on" follows, and after "to", "and" or "or": "Start Monday report" keeps "Start".
- **"Within 2 weeks" and "after 2 weeks" stay text in a title,** though a date field takes them as a day two weeks away. "Within" sounds more like a deadline.
- **Enter adds the task instead of picking from the menu** when a full name that only one list or tag has is typed, or when only "Create" is offered. So "Sweep floor #Shed" and Enter keeps "#Shed" as text. A new name typed in a title is one word; one with spaces can only be made elsewhere.
- **Only "#" or "@", then Enter, picks the first list or tag:** "Fix bug #" and Enter puts the first list's name in the title.
- **With two lists called "Home", part of the name chooses neither:** after "Sweep floor #Ho", Enter waits until the user moves to one. Add and ↑ add the task with "#Ho" as text, as nothing was recognized.
- **Undo in the title doesn't bring back a date that a chip replaced:** type "tomorrow", pick Friday with the chip, and Ctrl+Z never makes "tomorrow" count again.
- **Escape in task detail's title** closes the menu, then drops typing that isn't saved, then closes the dialog.
- **"3pm to tomorrow 5pm" starts today,** as "3pm to friday 5pm" does.
- **"End of next week" is that week's Friday in every field,** as the deadline picker's button is.

Phrases not understood, or only in part. Where a part still makes sense alone, that part counts:

- **A time range before "next week":** "Meet friday 3pm to 5pm next week" is the first day of next week, titled "Meet friday 3pm to 5pm". "Next friday 3pm to 5pm" is right. Restructure the range code in `typed-dates.ts` before adding another special case.
- **A range of days:** "Trip dec 28 to dec 30" is December 30, and "Trip dec 28 to 30 3pm" is December 28, titled "Trip to 30 3pm".
- **A range that ends on a date with a year:** "Trip 3pm to 2027-01-02 5pm" is only January 2 at 17:00.
- **A repeat with a comma or a part of the day before its time:** "Gym every monday, 5pm" repeats on Mondays without the time, titled "Gym, 5pm". "Gym every tuesday morning at 9" is titled "Gym morning at 9".
- **A repeat with a time range:** "Standup every weekday 9:30 to 9:45" repeats at 9:30, titled "Standup to 9:45", as the repeat's rule holds no length. With "9:30-9:45" it has no time either.
- **A deadline's time after a day:** "Leave friday by 5pm" is scheduled for Friday and due today at 17:00, as "by 5pm" is read alone.
- **"Until" or a semicolon before a time:** "Lunch friday until 1pm" is Friday without a time, titled "Lunch until 1pm", and "Call mom today; 7pm" is today, titled "Call mom; 7pm".
- **"Before" and "after" a time count only where chrono reads them:** "Leave friday before 5pm" and "next friday, before 5pm" are at 17:00, while "next friday before 5pm" and "every monday before 5pm" leave "before 5pm" in the title.
- **"9 in the evening":** "Dinner tomorrow at 9 in the evening" is at 9:00 in the morning, titled "Dinner in the evening". "Tomorrow evening at 9" and "9 in the morning" are right.
- **"This morning" and "this evening"** set nothing, in date fields either.
- **A bracket between two dates:** "Pay (by friday) tomorrow" sets nothing, and "Pay (see friday) tomorrow" is tomorrow but titled "Pay (see", without its ")". chrono reads "friday) tomorrow" as one date.
- **Days of the month:**
  - "Pay rent 15th of each month" sets nothing. With "every", it repeats.
  - "Pay on the twenty first of every month" repeats on the 1st.
  - "Pay on the 2nd and 15th of every month" repeats only on the 15th.
- **A repeat that starts in a month without a day:** "Pay on the 1st of every month starting march" starts with the next 1st, and leaves "starting march" in the title.
- **"Every morning at 9" sets nothing,** nor do "every morning" and "every night" without a time.
- **"The" inside braces:** "File taxes {the 5th of may}" sets nothing, while "{5th of may}" and "by the 5th of may" are deadlines.

Readings that may surprise:

- **"Deadline" before a date is always the word for one:** "Check project deadline tomorrow" is titled "Check project", due tomorrow.
- **A number after a day, or after "at", is a time:** "Tomorrow 10 eggs" is tomorrow at 10:00, titled "eggs", and "Look at 2 houses" is at 2:00, titled "Look houses". "Call at 5 p" is at 5:00, titled "Call p". A bare number before a day is the title's, so "Lunch around 12 tomorrow" has no time.
- **Numbers that read as a range, a time or a date:** "Read chapters 10 to 12 tomorrow" is tomorrow from 10:00 to 12:00, "Pay 5.50 tomorrow" is at 5:50, "Version 12 dec 25" is December 12, 2025, and "Call mom dec 28, 12 people" is December 28, 2012.
- **"Now" is a date:** "Buy now pay later" is scheduled for this minute, titled "Buy pay later". So are "Yoga now 5pm" and "Call now 5pm", titled "Yoga 5pm" and "Call 5pm".
- **"About" before a time is taken for "around":** "Ask Ann tomorrow about 3pm meeting" is tomorrow at 15:00, titled "Ask Ann meeting".
- **Names and sayings with a day in them:** "Buy sun cream" is Sunday, titled "Buy cream", and "Last day of school" is yesterday, titled "of school". "Next day delivery" is tomorrow, titled "delivery".
- **Words left behind, or taken along:** "Plan the weekend" leaves "Plan the", "Trip (from friday)" leaves "Trip (from)", "Movie night at 9" leaves "Movie", and "Call Bob, friday, about rent" leaves two commas. "Tomorrow morning, call Bob" is titled "morning, call Bob".
- **"Movie night friday at 8" is Friday at 8:00 in the morning,** titled "Movie night". "Friday night at 8" is 20:00.
- **A part of the day inside `{}` is dropped:** "File taxes {friday evening}" is due Friday, and "evening" is gone.
- **"In the week" is a week from today.**
- **"Every night at 1" is 13:00.** "Every night at 1am" is right.
- **"Last" with something other than a weekday's name can be a day to come:** "monday last week", "last weekend" and "last weekday".
- **"Friday next week" always counts weeks from Monday,** while "next friday" follows the week start setting. With weeks that start on Sunday, typed on a Sunday, the two are a week apart.
- **Time ranges:**
  - "Work 9 to 5" is 20 hours, from 9:00 to 5:00 the next morning. "9am to 5pm" is right.
  - "Lunch noon to 2pm friday" starts today at noon and ends on Friday. "Friday noon to 2pm" is right.
  - "Lunch noon to 2pm", typed just after noon, is 22 hours from 14:00. "11am to noon", typed between the two, is as odd.
  - "Trip 3pm to dec 24 5pm", typed on December 24 after 17:00, lasts a year. So does "friday 3pm to dec 28 5pm", typed on Saturday the 26th, as that Friday is after the 28th.
- **Counting from a day:**
  - "2 days after dec 20", typed on December 24, is December 22, though "dec 20" alone is next year's.
  - "2 days after thursday 5pm", typed on a Thursday morning, counts from next week's Thursday, though "thursday 5pm" alone is today.
- **A device in a time zone that skips 23:00 to 24:00** when summer time starts (Nuuk) can give a day too late for "today" and "tomorrow" in that hour, if the account is in another time zone.

Should morning, afternoon, evening and tonight set a time? Now they set none: "tomorrow morning" is only tomorrow, with "morning" left in the title, and "tonight" is today.

- **No time, as now.** Nothing is guessed, and the words stay readable in the title.
- **Fixed times,** such as 9:00, 13:00, 18:00 and 20:00. Quick, but wrong for people with other hours.
- **Times set in settings,** with those as defaults. It fits everyone, for one more setting.
- **A part of the day as a kind of schedule of its own,** without a clock time, that sorts between timed tasks. The most exact, and the most work: every view would have to show and sort it.

Deferred review findings:

- **Typing on while an edit's title is being saved:** " tomorrow", Enter, " friday" and Enter within about 50 ms keeps the word being saved as text in the title.
- **At a 200% font size on Android,** task detail's section headings run into their "+ Add" buttons, and the tab bar's labels overlap.
- **Pressing with a pen** (stylus) on Android isn't checked. A finger's press is held until its click, which can come late; a pen's still ends as a mouse's does (`shell/press.ts`).
- **Buttons in task detail wait for the title being saved,** up to 2 seconds. On a device slow enough for the dialog to show another task by then:
  - The first task's error, or its warning about open prerequisites, shows over the second. It names the right task.
  - Completing two blocked tasks in a row shows only the second's warning, and the first stays open without a word.
- **On Android, the dialog's ✕ can miss a tap right after a scroll:** in one build, 4 of 30 times after typing in the title and 1 of 79 without. The page got the press but no click, and nothing was lost. The next build had none in 63 tries, with no change that explains it. The cause isn't known.
- **A notice covers the last row of a list too long for the page,** so a tap on that task lands on the notice until it goes, after about 5 seconds.
- **"Error injecting safe area CSS"** sometimes shows in the console as the Android app starts. It comes from Capacitor's own `SystemBars.java`, and the layout was right each time.
- **The Gradle wrapper pins no checksum.** Set `distributionSha256Sum` in `apps/client/src-capacitor/android/gradle/wrapper/gradle-wrapper.properties` to the one published for `gradle-8.14.3-all`; the download matched it on 2026-12-31.
- **A task moved elsewhere to a list it can't leave** still offers its earlier lists in the title's menu until the typing is saved or dropped. Picking one is refused, with a reason.
- **A list whose own title has " #" in it:** after typing "#Fix #Home" for the list "Fix #Home", the menu goes by the second "#", so picking a row there replaces only "#Home". Typed in full without picking, the list is recognized.

Code to tidy:

- **`title-details.ts` is over 500 lines.** Its word lists could move to a file of their own.
- **Two exported types are called `TitleChange`,** in `forms/title-save.ts` and `composables/useTitleDetails.ts`.

Tests:

- **"next month" in "next friday, in 1 week and next month are the same for a deadline"** (`typed-dates.test.ts`) checks nothing, as no field understands it.
- **Titles were only tried in Chromium,** not in Safari or Firefox.
- **"a list picked moves the first task"** (`title-details.test.ts`) presses Tags and Schedule during one wait, and the second press is dropped as a repeat. So it doesn't check that the date picker stays closed over another task.

## Follow-ups from plan 10 (Advanced filter and saved presets)

Choices made while building, for the author to confirm or change:

- **Saved presets are private settings of the account,** synced and merged field by field, not records like lists. Sharing one would need another design.
- **A saved preset is the preset it was made from plus a saved view.** A new task on it goes where that preset puts it.
- **The advanced filter applies as it is built,** as every other menu does, and is stored whole: of two devices changing it offline, the newest wins. An open builder takes another device's change unless it holds unfinished input.
- **Quick filters turn into conditions at the first change in the builder,** not on opening it.
- **There are no conditions on subtasks, links or comments.** Next up covers being blocked.
- **New filter starts with the chosen preset's own conditions** (Today: next up). Left as they are, they stay quick filters.
- **A press beside New filter doesn't close it,** as that would throw away what is built.
- **Saved presets show no count, and no Share or "Shared by",** even when made on a shared list.
- **The page switcher's icons are hidden below 1180 px,** where they would cut a list's name short.

Deferred review findings:

- **An error from the save made on leaving the page isn't shown.**
- **An open builder stays open when its saved preset is deleted on another device,** over the message that it is gone. What is changed in it then is stored for a preset nobody sees.

## Follow-ups from plan 9 (Sorts)

Choices made while building, for the author to confirm or change:

- **"Blocking the most" in Today's order counts in total,** through other tasks too, not only the tasks waiting directly.
- **Completed tasks come after incomplete ones, whatever the sort.** In Upcoming that holds within each day, sorted or not.
- **Tasks without the value sorted by come last,** with the direction turned round too.
- **Sorts placed before dependency order win over it,** so after "Title" it only orders tasks with equal titles. Option: always apply dependency order first.
- **A task behind a loop of links waits only for the task it is linked to,** not for the whole loop, in dependency order.
- **The names "Deadline or implied" and "Own deadline"** for the two deadline sorts.
- **Move up and Move down buttons, not dragging.**
- **On phones, Sort is in the ⋯ menu,** as the header has no room for it. Option: a chip in the row of quick filters.
- **Titles sort by English rules on every device,** so the order is the same everywhere: Swedish å, ä and ö sort beside a and o. To look at again with other languages (v2).
- **The command palette has no command for sorting.**

Deferred review findings:

- **A slow double click on Move up or Remove** can hit the sort that has just taken its place.
- **With 150% text, a shared list's name is cut short in the header,** down to nothing at about 1024 px, by "Shared by …" and the words on Share and Sort. By reading, it was so before plan 9. Option: make every width the header goes by grow with the text size, as the one for Sort's full text does.
- **Hiding completed tasks after completing one that stayed in the list** may move focus from the ⋯ menu into the list (from reading the code, not reproduced; older than plan 9).
- **With 90% text, Sort shows its full text from 1152 px,** which may cut a shared list's name a little. Option: never go below 1280 px (`Math.max(1, textScale)` in `AppHeader.vue`).
- **In Upcoming, a task with focus that moves to another day** (its date changed elsewhere) loses focus, as each day is a list of its own. Older than plan 9.

## Follow-ups from plan 8 (Quick filters)

Choices made while building, for the author to confirm or change:

- **Next up stays outside All and Any:** with "Any" on, blocked tasks still stay hidden while Next up is on.
- **The counts in navigation ignore filters.**
- **The empty page's button is "Show them":** it turns off the filters and shows completed, blocked and later tasks, but leaves the page (List, Tree and so on) alone. Reset puts back everything, the page included.
- **The Tags menu has one row per title,** since tag filters match by title.
- **Under "Any" with two or more filters, a new task takes nothing** from them, as none of them is certain.
- **A filter for a deleted list or tag is ignored but stays stored,** so it comes back if the list or tag is restored.

Deferred review findings:

- **A filter holding 100 deleted lists or tags has no direct way out:** its menu says it is full with nothing ticked, and there is no chip or Reset until something else changes. Options: drop deleted ones when a new one is ticked at the limit; count only those that still exist towards it.
- **Switching a tag mode and straight back** before the first change is stored drops the second tap (`FilterMenu.vue`): the radios show the stored mode, so the old one still looks chosen.
- **"A filter hides it here." can show on Calendar and Graph,** which don't show tasks yet. Goes away with plans 13 and 14.
- **`CreateTaskDialog.vue` checks the route twice.**
- **`tagTest` in `filters.ts` maps titles much as `nextUpCountByTag` does:** a possible shared helper in `tags.ts`.
- **Closing or reloading the app right after Reset** can leave it half done, as its settings are stored one after another. The chips and Reset still show what is left. Option: store them in one go.
- **A Reset that fails partway** can leave the app on Tree while the preset remembers List, and its error isn't shown if the user has left for a page without quick filters.
- **Hiding a page can mark presets as changed for no visible reason:** All tasks last used on Tree still counts as changed after Tree is hidden in Settings, though it opens on List. Reset clears it. Option: compare the page it would open on.
- **For plan 17:** ticking a title in the Tags filter stores every tag with that title, so renaming one of two same-titled tags adds its new title to the filter. Rare until shared tags make same titles common.
- **Untested:** `amend` in `undo.ts` after a session is revoked or while a sharing request is held, and a refused filter change while another menu is in use.

## Follow-ups from plan 7 (Tags and soft dependencies)

Deferred review findings and questions from plan 7 of the v1 build order.

- **A page closed right after Enter in the create dialog** can store the task without its dates or repeat. The task, its tags and its link are stored together; the dates and the repeat wait for the task. Option: start them with it too.
- **Logging in and out:**
  - An aborted late sign-in can leave a session on the server that no device holds. It shows in the device list until it's revoked or expires. Options: wait a few seconds for the answer before aborting; or accept it.
  - `logOut()` can answer "done" while the user is still logged in, after a failed deletion followed by logging in again.
  - `app-controller.test.ts` is over 2,400 lines. Its logout tests could move to a file of their own.
- **Speed and size on the server** (sharing, moving and permanent deletion hold up everybody's pushes while they run):
  - Every share, move and purge reads all `createTagging` and `createSubtask` operations. Index the metadata's `taskId`, and `feed.op_seq`.
  - A purge works out each task's audience over the whole list: 2,500 tasks with 1,100 of them shared one by one took 154 s. Working out each user's visible tasks once per purge should fix it. Purging 40,000 taggings adds about 0.9 s (4.0 s becomes 4.9 s).
  - A share or move with over 65,000 subtasks in scope fails, as it passes Postgres's limit on parameters (`parentTasks` and `conversionsWhere` in `apps/server/src/sync/visibility.ts`). Option: read them in chunks, as the other queries there do.
- **An edit that fails partway stays half done if another edit starts first.** The later edit applies what was already stored, so a new task stays without its link or date, with no notice, and trying again makes a duplicate. It needs a storage failure at that moment.
- **The server accepts a removed link's ID again** (`access-loader.ts`), unlike the ID of a subtask, tag or tagging, which it checks with `wasUsed`. Refusing it would remove the cause of the special case in `linksTouching`.
- **A new tag chosen just as an Undo is being stored** can be left off its task. It happens when the Undo brings back a tag with the same title: `tagTitled` finds that tag, and `addTag` still takes it for deleted. The window is one write to the device. Option: have `tagTitled` return only a tag that is in `latest` too.
- **When "Color and icon" closes because its list or tag was deleted elsewhere,** keyboard focus isn't moved to another entry.
- **For plan 17:** a new tag typed on a task uses any tag the user can see with that title. Decide whether that may be a tag someone else shared.
- **Task detail differs from its wireframe:** "1 of 2 done · 1 next up" sits under the title, instead of "Next up" beside the title and the count in the Prerequisites heading, and badges are filled, not outlined.
- **`useNavigationTags` builds the task graph and the next-up set again** beside `useNavigationLists`, also where the counts aren't shown. Option: work both out once, and only where they're needed.
- **The conformance script's random edits** rarely unshare and then reshare a tagged task, so that order is covered mostly by `tags.test.ts`.
- **Text that is too faint in the light theme** (under 4.5:1) remains outside task detail and the create dialog: `text-grey`, `text-grey-5` and `text-grey-6` in the date picker, search, the sharing dialog, the "blocked" and "edit reason" dialogs and the time zone setting. Use the `muted` class there too.

## Follow-ups from plan 6 (Task history)

Deferred review findings and questions from plan 6 of the v1 build order.

- **A refused change can stay under "couldn't sync"** after the server accepts it later, if removing it from the device's store failed the first time.
- **A crafted history can slow a reader's device:** 20,000 identical completions take 1 to 3 seconds to show, and chains made for the purpose take longer (`pairGroup` in `packages/sync/src/conflicts.ts`). It takes an editor with a modified app. Option: while walking back, scan only the later outcomes that didn't know of earlier ones.
- **The feed still carries a moved task's list ID** to people who can't see that list (`moveTask.listId`, and `createTask.listId`). Accepted (2026-12-28), narrowing an earlier answer: every task is in some list, task history already says "another list", and a device needs the ID to know when a directly shared task's list is in the Trash. What it tells is that two tasks shared with someone are in the same list. The alternative is stand-in list IDs for each person. A converted subtask's new task ID, which did reveal a hidden task, is no longer sent.
- **A failed Undo leaves the replica not knowing that a group is held** (`holding` is null). A later edit can then reach the server before the held group, or hide it until a restart. Option: put `holding` back when the Undo fails.
- **A sync beside a failing link merge ends `ok`** when an edit started that merge: only the merge a sync runs itself reports the failure. The next sync tries again.
- **History arriving in bulk while a task is open** (a first sync) shows every entry, without the limit of 30: entries that arrive are added to those shown. Accepted (2026-12-28): reopening the task brings the limit back. The alternative is to add only those newer than the ones shown.
- **Logging out, what is left** (found in the review of the plan 6 follow-up):
  - Sharing changes kept while the session has ended are dropped at logout without being counted in the warning. Option: count them as unsynced changes.
  - Text in forms with their own button (the create-task dialog, a link's reason, a new list's name) is lost at logout without a warning. Options: leave it, as nothing was submitted; or count it.
- **A revoked device whose data can't be deleted** isn't retried until the next sync, and its sync status doesn't change. Option: treat it like any other failed save, with the retry timer.
- **Other gaps in merging duplicate links** (all older than plan 6):
  - A removal that partly fails in the device's store, followed by a restart, leaves the `kind` or `reason` without their link, and the server refuses them. Option: remove the link's creation last.
  - Which links were merged is only held in memory, so an edit still held for Undo on a merged link is refused after a restart. Options: store it on the device; or leave it.
  - If the store saves the merged copies but reports a failure, the next start may merge the same edits again, giving a duplicate history entry. Options: an atomic "replace pending" method on the store, which would also remove the half-finished state the replica tracks now; retry; or leave it.
- **An edit made while an Undo is failing** to reach the device's store may not name the held change it follows, so a flag can be wrong or missing. It needs a storage failure at that moment. Accepted; the alternative is to make edits wait for the Undo to finish.
- **Flags that stay silent:**
  - Two identical reschedules that both match a later completion's date aren't marked at all. Accepted (2026-12-28), with the rule that changes which all lost show only "Overridden" (see [Task history](features/tasks/task-history.md)).
  - Reopening an occurrence isn't possible in the app. If it's added, decide how it is flagged.
- **A partly refused subtask move** can name a neighbouring subtask in history: moving one may rewrite its neighbours' positions, and the server may refuse only the moved one's. Accepted (2026-12-28): it's rare and loses nothing. The alternative is to have the server accept or refuse a move's changes together, worth another look if something else needs that.
- **The list style dialog names the list's current colour and icon** as what it replaced, not those it opened with. List changes aren't shown in Task history, so nothing is visible yet. Settle it if lists get a history (plan 17's sharing activity, or later): name the ones the dialog opened with; or leave it.

## Follow-ups from plan 5 (Recurring tasks)

Deferred review findings and questions from plan 5 of the v1 build order.

- **Merge edge case, accepted:** if "clear the date" comes before a concurrent completion in the sync order, a one-off task can land on the next occurrence with no rule. Nothing breaks (a rule never exists without a schedule), and rewriting the rule on completion would undo another device's "Stop repeating". Cost if wrong: a task meant to be unscheduled shows up next week, visibly, and is easy to clear.
- **Typed repeats not understood yet:** "every weekdays", number words beyond a, an and one, "every monday for 1 hour", and "in 2 hours and 30 minutes" (compound lengths). More are under "Follow-ups from plan 11".
- **Typed repeats too forgiving:** the optional space in the "in N units" pattern accepts "in ah", "in am" and "in ad"; a rule with mixed "on" keys (a monthly `on` with both a day and a weekday) is accepted by `validateField`'s `monthlyOn` in `packages/domain/src/fields.ts`.
- **Repeat conflict banner only for editors:** the flag on a task that repeats with links shows only to users who can edit it; viewers see the links marked ignored, with no explanation.
- **"No date" on a recurring task:** clearing the schedule also stops the repeat, but the notice says the date changed, not that it stopped repeating.
- **Recurrence logic duplicated in the domain:** the time pattern is in both `fields.ts` and `repeat-picker.ts`; the yearly month and day check is in both `validMonthDay` and `fields.ts`; `startsRule` in `replica.ts` re-implements `recurrence.ts`'s private `slotAt`; `mod`, `wallDay` and `weekdayOf` exist in two or three places. Suggested fix: export an `isSlot(rule, value)` from `recurrence.ts`, and let `ruleOf` validate with `validateField('task', 'recurrence', …)`.
- **Repeat state in task detail twice:** `TaskDetailView.recurring` and `dates.recurring` (with `dates.recurrence`) both come from the task; keep one.
- **Date picker:** `DatePicker.vue`'s custom lines parse `summary.next` and pick the message key, which is borderline logic in a component; move it into a framework-independent module. A timed typed repeat in the create dialog may make one redundant `setTaskField` with an equal instant.
- **Notes in code:** a comment is missing on why a cadence comes before its anchor; the doc comments on `completeOccurrence` and `completeForever` omit "or already completed"; a few casts and a long line in plan 5's tests; fixture names in the links scenarios.

## Follow-ups from plan 4 (Subtasks and the Trash)

Deferred review findings and questions from plan 4 of the v1 build order.

- **Task grants in a deleted list:** a second grant in the same list resends trash marks the device already has (harmless), and a purged task leaves the list's old trash and restore ops on the grantee's device.
- **Check on a real phone (author):** dragging a subtask by long press: the title field in the row may select text instead of starting the drag (Move up and Move down are the alternative). Long press to select on the Trash page too ("Select items" in its ⋮ menu is the alternative).
- **Deleting the default list has no path in the app:** Inbox appears only as the Inbox preset, with no ⋮ menu, so "Cannot delete the default list" is covered by the server's refusal and a unit test. A future client (API and MCP, plan 24) must show the server's reason.
- **Server trusts the client clock for trash timing:** someone who may delete a task can send `trash` with a clock reading far in the future, so every later `restore` loses and the item is never purged. Content edits have trusted client clocks since the thin slice. Options: reject operations whose clock is too far ahead (a skew limit at push); clamp trash times to the server's clock; leave it.
- **Purge batching:** `purgeExpired` runs in one transaction holding the feed-write lock, so a large first run after long downtime blocks pushes until it ends. Batch it (a fixed number of items per transaction). The job's "one run at a time" guard has no test.
- **Undo notices overlap briefly:** when one Undo notice replaces another, the old one fades out while the new one is already drawn (`UndoController.edit` releases before it holds). `NoticeHost` should swap the notice in place.
- **Contrast:** Quasar's `negative` text colour is about 2.9:1 on the dark theme (e.g. Discard in "couldn't sync"). In the light theme, a dimmed Trash row's caption barely differs from a normal caption.
- **Trash for task grantees:** someone who sees a task only through a task grant sees it in their Trash when its list is deleted, with who deleted it, but the row names no list (they can't see its title), though the spec says each row shows its list; the Trash page takes days left from the list's mark while task detail prefers the task's own. Settle the wording and pick one source.
- **Converting a subtask:** picking a possible duplicate in the create dialog while converting opens that task without converting; a subtask deleted elsewhere while the dialog is open fails with a generic message.
- **Subtasks UI:** the drop highlight can flicker (`dragleave` on children); queued saves on the add line all fail if one throws; the read-only checklist and the "wasn't saved" message for a subtask have no browser test.
- **Trash page:** the error alert can't be dismissed; Empty Trash's confirmation says items others deleted stay, but tasks others deleted inside the user's own list go with it; the expand button is exactly 24 px; `ErrorNotices` now also holds plain notices (rename); the two row ⋮ menus and the single-item confirmation are duplicated between the page and task detail.
- **Time zone (from Task 1):** the settings cache ignores a device zone change while the account zone is unknown; a dismissed "out of date" notice stays dismissed across logging out and in.
- **Tidiness:** duplicate i18n keys (`task.moveUp` and `listMenu.moveUp`, `task.subtaskMenu` and `task.linkMenu`); `positionsForMove` accepts a non-integer index; plural forms of the list-deleted notice are untested for 0 and 1; a deep link opened on an empty preset never focuses its empty state.

## Follow-ups from plan 3 (Dates)

Minor review findings deferred from the Dates plan (plan 3 of the v1 build order), plus one question.

- **Answered 2026-12-24, built in plan 4:** a device that doesn't know the account's time zone uses its own and shows a notice ([Time zone](features/account/time-zone.md)); Today's Completed toggle adds tasks completed today, and Today doesn't offer the "scheduled later" toggle ([Filtering and sorting](features/views/filtering-and-sorting.md)). Built in plan 4, Task 1 (Time zone is Implemented again; Filtering and sorting stays Proposed until its other plans finish).
- **Dates domain:** a loop of one hard and one soft link drops the hard link for date passing (as `redundantLinkIds` and `nextUp` do); overdue and high priority use "at or before now"; `signUp` doesn't guard the result of setting the time zone, so a throw would reject sign-up after the account exists; `defaultPresetView('today')` returns a fresh object each call; `upcomingTasks` sorts `visibleTasks` in place; `storedDate` in a daylight-saving gap shifts forward silently, untested; `shortLabel` has no summer-time test; the "UTC" prefix and city names in zone labels aren't translated.
- **Date text:** a schedule crossing midnight shows its end time without the day; a duration shows only its largest unit; 24-hour output should use `hourCycle: 'h23'` to avoid "24:05" in some browsers; some tests pin ICU-dependent strings (commas, AM/PM spaces); `useClock` runs one timer and listener per caller; `dayLabel` gives "27 Fri" in en-US where the wireframe has "Fri 27".
- **Date pickers and detail:** the time-needs-date gate is still in `DatePicker.vue`; QDate shows the task's other dates as coloured dots where the wireframe outlines them; the "Implied: {when}, from" line can't be reordered by translations (use `<i18n-t>`); wide Dates rows stack the label above the value; "Duration…" opens the schedule picker; a held value masks a remote edit arriving while a picker is open; the popover is top-aligned to the window and weakly tied to its trigger; the create dialog duplicates its ⋯ menu for phone and desktop.
- **Styling:** `RowDates.vue`'s `.overdue` and `TreeRow.vue`'s circles use raw hex colours, and `TimeZoneBar` uses grey utility classes and hard pixel sizes (use Sass variables, or record the exception in [Visual style](design-decisions/visual-style.md));
- **Tests:** the polyfill e2e doesn't assert the polyfill chunk was requested; Upcoming lacks a zone-dependent day-boundary test; one acceptance test compares order by `createdAt` and could swap on a millisecond tie; `time-zone.test.ts` duplicates the bar helper; the 200 ms wall-clock assertion in the domain may flake on loaded CI; several acceptance tests were not seen failing first (process).
- **Performance and tidiness:** `zoneOptions` is rebuilt per keystroke; `TaskRow.deadline.asDeadline` is unused; `openFromInput` isn't gated to dialog mode; `temporal-polyfill` is only a domain dev dependency, so a non-client consumer on an old runtime gets no polyfill.
- **Upcoming rows under their own deadline show the effective deadline:** a task listed under its own deadline's day heading shows the effective (implied, earlier) deadline, which mismatches the heading. Ties to the unused `TaskRow.deadline.asDeadline`. Options:
  - **Show the own deadline** on rows listed under it, with the implied one as a note.
  - **List the task under the effective deadline** instead.
  - **Leave it.**
- **Time zone bar ignores a refused switch:** `TimeZoneBar.vue` calls `setAccountSetting('timeZone', …)` and ignores a `{ ok: false }` result, so a refused switch looks like it worked. Show the notice for a refusal as for a throw.
- **Slow Electron and e2e runs:** two long e2e tests are marked slow; a renderer crashed at seven Playwright workers (see [Test-driven development](design-decisions/test-driven-development.md)).

## Follow-ups from thin-slice plan 3

Findings from plan 3's reviews, deferred. Fix each when its area is next touched.

- **A change from the plan:** the per-address cap and the 5-second auth timeout close live-update sockets with 1013 (try again later), not the plan's 4403, so devices retry instead of losing live updates until restart.
- **Saving as the tab closes is best effort.** The task page saves typing when the tab is hidden, closed or reloaded, but the browser may end the page before the device's storage finishes writing.
- **Cold-start offline:** reloading the web app without a connection fails, because nothing caches its files. Once loaded, every page opens offline. Fixing it needs a service worker, which no spec asks for yet ([Platforms](features/app/platforms.md) rules out an installable web app).
- **Revisit the app icon.** The light bulb from #3 is used as it was: an opaque black square with a faint checkerboard baked in. Find or make a source with real transparency, at 1024 px or more, then rerun `pnpm icons` (see [App icon](design-decisions/app-icon.md)).
- **`logInAgain` can bring back a logged-out app.** It checks the state, then awaits `useToken`, `openStorage` and the key before `setState`, so a logout in between is undone. Check the state again after the awaits.
- **Reconnecting:** after being offline, the live-update socket's backoff reconnects within 30 s. There's no nudge from the browser's `online` event.
- **Gaps in the sharing UI**, which need server APIs the plan didn't include:
  - Collaborators show as "You" or "Someone else", because the device only knows user IDs. With two anonymous collaborators, "Remove" is ambiguous.
  - The sharing panel has no activity list, so the "alice sees that he left" step of [Sharing](features/app/sharing.md) has no UI.
  - The invitations count refreshes on navigation, not live, and is fetched on every navigation (twice on `/invitations`).
- **Error texts:** the UI shows `errors.unknown` for codes it has no text for, since the server passes Better Auth's codes through. The client's `apiErrorCodes` is a hand-kept list; export a typed union of codes instead.
- **Sync protocol:**
  - A 426 reply without a `TDL-Protocol` header shows as "server outdated". Consider `stuck` with `protocol-mismatch`.
  - Until older majors are supported, a server on the previous major that refuses the app also shows as "server outdated".
  - The "Unknown data is kept" acceptance test only checks that unknown entries are kept. Close it with an injected materializer at the first minor protocol bump.
  - Before the first minor protocol bump (after v1; until then the protocol changes freely), settle `reparseUnknown`'s order against forget entries, whether kept entries that re-parse to null stay, and how `MemoryStore` handles their IDs.
- **Server:**
  - `sync-push.ts` repeats the UUID regex; export `uuidSchema` from `@tdl/sync`.
  - The OpenAPI document shows push items as `{}`. It matters once API access is built.
  - A refinement failure in a pushed operation gives `field: ''`. The UI shows only the code.
  - The websocket's 30-minute recheck repeats the tombstone query; share one `isRevoked`.
  - The `/health` exclusion in the web app fallback is dead code. The fallback doesn't answer HEAD, dotted paths get a JSON 404, and no test checks its CSP header.
  - Hashed web app files are served without long cache headers.
- **Device storage:**
  - `putRejected` treats a duplicate differently in the SQLite store and `MemoryStore`. Define the behaviour in the `ReplicaStore` docs and the contract tests. (`putPending` now rejects a batch with a duplicate ID whole in both, checked by the contract tests.)
  - `forget` reads every confirmed operation.
  - Rows are ordered by the implicit `rowid`. Nothing runs `VACUUM`; add an explicit sequence column if anything ever does.
- **Replica and app core:**
  - Each edit while live syncs twice.
  - On the web, after the other-user guard, `logOut` signs out the cookie session, which is the other user's. Rare, since one tab holds the app. On token platforms the token is the app's own, so signing out with it is right.
  - Logging out gives no feedback if the store fails during the wipe (`MainLayout`). The app stays open but refuses every edit until logging out again works.
- **Task page:**
  - While Show changes is on, the open task's history is rebuilt on every change notification.
  - An invalid title (e.g. blank) is dropped without a word when leaving the page.
- **Couldn't-sync page:**
  - A too-long title is shown as copyable, and the copy then fails.
  - Copying a change with `completedAt` gives an incomplete task.
  - A task created offline and refused shows one row per operation, and its notes need a separate copy. The most visible of these.
  - "Remove" in the sharing panel has no busy guard, so a double click sends it twice.
- **Performance:** the list page works out the editable tasks in O(tasks × grants).
- **Tests and tooling:**
  - The mixed-push test doesn't check that the refused operation stored nothing, or that the third one applied.
  - No test checks that `discardRejected` and `wipe` notify listeners. The replica writes some fields twice, and notifies when nothing changed.
  - One app-core test passes only because of microtask order, and a negative `Replica` test waits an arbitrary time. Both risk flakiness.
  - The client's root config files aren't linted.
  - Better Auth logs a WARN in the end-to-end output, and the `no_lists` constraint logs noise in server tests.
  - A stale local `reports/playwright.json` satisfies `check:scenarios`. CI checks out fresh, so it's unaffected.
  - `startE2eServer` leaks the app if `listen` throws, and picking a free port can race.
- **For plan 4 (Android and Electron):**
  - `web-driver.test.ts` imports the store contract by relative path. Still deferred: the Capacitor and Electron drivers' tests use fakes, so a `./testing` export isn't needed yet.

## Follow-ups from thin-slice plan 4

Minor findings from plan 4's task reviews, deferred. Fix each when its area is next touched.

- `normaliseOrigin` lower-cases the whole value, so a path in `ORIGIN` would be lower-cased too, and `ORIGIN` is also Better Auth's `baseURL`. Reject a non-empty path in the config schema.
- The trusted-origin set (own origin plus `APP_ORIGINS`) is built in three places: CORS, the auth bridge and the websocket. Share one `trustedOrigins(config)` helper.
- Better Auth refuses an email sign-in or sign-up from a Node client that sends `sec-fetch-*` headers without an `Origin` (Node's `fetch` does). Production always did; tests now show it. Matters once [API access](features/app/api-access.md) is built.
- `nodeSqliteDriver` repeats its error wrapping in `exec` and `batch`; a small `toError` helper would remove it.
- An app-core test turns its test platform into a cookie platform with `Object.defineProperty`. A constructor option would be clearer.
- `check:scenarios` passes when a reported acceptance test failed: it only catches missing or skipped ones.
- "Open the desktop app twice" proves the window comes forward only through a counter, because focus can't be observed under xvfb. Wayland compositors may refuse to raise a window, so check it by hand on a Wayland desktop.
- The desktop test for blocked navigation waits a fixed 500 ms.
- On a desktop relaunch that asks to log in again (e.g. under `--password-store=basic`), the status shows "Synced" while the "Log in again" dialog is open. After an expiry, Android shows "Logged out" in the same place. Probably because no sync is tried without a token.
- The sync status shows the last sync's result, so while the server is down it keeps reading "Synced" until the app next tries to sync (a change, or a restart). A closed live-update socket starts no sync.
- The second-instance counter exists in release builds whenever `TDL_USER_DATA` is set. Harmless, but test-only.
- `quasar dev -m electron` writes its database to the developer's real user-data folder.
- A corrupt desktop database opens, then fails its first query with SQLite's own message. It still ends on the "couldn't start" page.
- `capacitor.settings.gradle` embeds pnpm store paths, so plugin upgrades show diffs there.
- The licence-check CLI (`tools/licence-check/src/cli.ts`) has no tests beyond finding the nested roots, and `install-apps.ts` and `roots.ts` serve more than the licence check, so they could move to a shared tool.
- The Android shell includes build tools 35.0.0 as well as 36.0.0, because the generated Gradle plugin needs 35. The guide could say why `aapt2` from 36.0.0 is the override.
- The headless recipes for `quasar dev -m electron` and `desktop` in [Building the apps](building-the-apps.md) haven't been run as written, and the `mktemp -d` one leaves a folder behind.
- **Memory-only desktop sessions are never ended.** Without a keyring (or when it refuses to save the token), the desktop app keeps its token in memory only, so each launch asks to log in again and makes a new server session. The previous one's token is gone, but its session stays valid until its 90-day idle expiry, so each launch leaves a stale desktop entry on the devices page. Options:
  - **Sign out on quit when the token was memory-only:** a best-effort bearer sign-out from the main process on `will-quit`. Fixes the devices page in the usual case; a crash or a quit while offline still leaves one behind.
  - **Document only:** the stale entries are harmless (nobody holds their tokens), and the user can revoke them from the devices page.
  - **A shorter expiry for such sessions:** the app tells the server at login that it can't keep the token, and the server gives the session a short idle expiry (e.g. a day). Needs a server change and a way to mark the session.
- **The web app's wiped data may stay in its database file.** The desktop and Android apps turn on `PRAGMA secure_delete`, so rows deleted on logout or revocation are overwritten. The web app's SQLite Wasm database (`db.worker.ts`, in the origin private file system) doesn't, so deleted rows stay in its free pages until they're reused. Options:
  - **Turn on `PRAGMA secure_delete` in the worker when it opens the database:** the same as the other platforms, one line, at a small cost on every delete.
  - **Delete the database file on wipe:** the `opfs-sahpool` VFS can unlink the file (or wipe its pool), and the next login makes a new one. Removes everything, free pages included, but the worker must close and reopen the database.
  - **Leave it:** the file sits in the browser's profile, which only the browser and the device's user can read, and a lost device's browser data is already readable to whoever has it unlocked.
- **The Android SDK may download again after garbage collection.** Nix doesn't keep a `nix-shell`'s packages from garbage collection, so `nix-collect-garbage` (or NixOS's automatic `nix.gc`) deletes the several-GB SDK from `nix-shell --arg android true`, and the next Android shell downloads it again. `shell.nix` also follows nixos-unstable without a pin, so the SDK downloads again whenever unstable updates its Android packages. Wait to see whether this is a problem in practice. Options:
  - **Leave it as it is.** Nothing to maintain. The SDK downloads again after each garbage collection and each Android package update on unstable.
  - **A GC root in the repository** (a link Nix treats as in use, so garbage collection skips what it points to): the Android shell builds the SDK with `nix-build -o .android/sdk` and sets `ANDROID_HOME` to that link, and `.android/` is git-ignored. It survives garbage collection, and deleting the link frees the space. It still downloads again when unstable's Android packages change.
  - **A GC root plus a pinned nixpkgs for the Android SDK** (a fixed commit and sha256): the SDK only changes when someone bumps the pin by hand, as `PINS.md` does for Playwright.
  - **Put the SDK in the developer's dotfiles** (system or Home Manager profile): the profile protects it from garbage collection. But it goes against "install nothing globally", ties the SDK's versions to the machine's nixpkgs rather than the repository's, and every other developer has to repeat the setup.

## Follow-ups from plan 2 (the dialogs)

Minor findings from plan 1b's task reviews, deferred. Fix each when its area is next touched. Items marked **(for the final review)** were left for the whole-branch review to judge, and may be fixed or settled there.

### To check on a phone

- **Typing in a title** was checked only with Google's keyboard, in the Android emulator. Still to check on a real phone: swipe typing, voice typing, and a keyboard other than Google's. If one of them fails in a way we can't fix, see the fallback in [Title box](design-decisions/title-box.md).
- **Android's back button** was checked in the emulator on 2026-12-23. It closed the ⋯ menu, the share dialog and the create dialog opened over task detail on their own; it went back one linked task, then closed task detail; it closed the create dialog and search; and it left the app from the list with nothing to go back to. Still to check on a real phone, along with a picker opened over task detail (none was reachable from the phone layout in the walk).
- The rest of plan 1b's emulator walk passed on 2026-12-23, headless: creating two tasks from the +, opening task detail, searching, Undo of a completion, and swiping the app away from Recents half a second after completing a task (on reopening, the completion was applied and synced).
- Dragging lists to reorder them probably does nothing on touch screens, since it uses the browser's native drag. Move up and Move down are the alternative. **(for the final review)**
- In the emulator, the create dialog's bottom sheet stays above the on-screen keyboard, but the "Added …" notice covers the sheet's row of chips (the list chip and ⋯) while it shows. Check on a real phone, and move the notice above the sheet if it's the same there.

### Undo and held changes

- After a revocation wipes the data, dropping a held group fails with `store-not-initialized`, which is reported as an error though nothing is wrong: the app drops the group (`AppController.wipe`) after the replica has wiped its store. After logging out, the replica is closed and this is ignored.
- The device store's interface says every write happens in call order, but forgetting, wiping and opening don't. Name the exceptions.
- The in-memory outbox can briefly list operations in a different order from the stored one, when an edit is still being stored while a held group is released. Harmless, since the newest edit wins either way.
- Change listeners run twice when an edit releases a held group while online.
- No test covers a newer edit from another device beating a held one.
- Any setting can be held for Undo; only the list order needs it. A guard would be cheap.
- The web driver's contract tests print an extra `SQLITE_CONSTRAINT_UNIQUE` line.

### Held sharing requests

- Retrying a removal of several people after a partial failure gets a 404 for the one already removed, and any failure other than "logged out" drops the rest. Any 404 now counts as removed.
- One corrupt entry in the stored request list discards the whole list.
- Undoing a held request that's identical to an older one still waiting removes the older one too.
- Two resumes at once could send a request twice. This race predates plan 1b.
- Going live waits for the resumed requests' network calls, so a slow server delays the start.
- The Undo controller's subscription to the replica's changes is never removed.
- "Invited, waiting to accept" shows only while the invitation is held, and disappears once it's sent. **(for the final review)**
- A held "leave" hides the list only in the sidebar and Browse; its task shares and All tasks still show. **(for the final review)**
- Inviting yourself says "No account with that username." **(for the final review)**
- The test for whether a request is held is written twice, in `ShareDialog.vue` and `useApp.ts`.

### Notices and errors

- Every reported error now shows as a notice that stays until dismissed, including a stuck sync and exceptions in listeners. No spec says so. **(for the final review)**
- On phones, the previous notice can still be fading below a new one, because releasing a held change clears it before the new notice replaces it. **(for the final review)**
- A notice can flash when a later write fails and the held part of the action is undone, both when completing and when a link is refused after creating a task.
- Error notices pile up: each reported error adds a notice that stays, with no check for an identical one, so a store that keeps failing adds the same notice on every background sync. Show identical messages once.
- The desktop app's "leave while a change is held" question is in English only: the main process reads `en-US.json` directly.

### Lists

- There's no way back to "no colour chosen" or the default icon once one is picked.
- The [Lists](features/organization/lists.md) spec says a new list gets a random colour; it's derived from the list's ID. Say so in the spec.
- A partly saved colour or icon can be held for Undo while the dialog shows an error.
- The style dialog goes blank if the list or tag disappears while it's open.
- The drop line flickers as the pointer crosses rows, and pressing ⋮ then moving starts a drag.
- A palette test's name promises a contrast check that it doesn't make.
- A long line to tidy: the `byTitle` line in `lists.ts`.

### Task detail

- `TaskDetailDialog.vue` is 624 lines. The owner and people logic could move to a display module, and the watcher for palette requests to a composable.
- Someone logged out who opens a `/tasks/:id` link lands on Home after logging in, not on the task. Remember where they were going.
- On desktop the dialog is centred vertically, so its top jumps when moving between tasks of different heights.
- On phones, "+ Add" shows disabled with no explanation when nothing can be added.
- The open task's own "Next up" tag isn't shown (the phone wireframe's second frame shows it).
- A redundant progress check and a 44 px magic offset in the dialog.
- No test for a failed save of a link's reason.
- The "complete it anyway?" warning is a snapshot; it goes stale if another device changes the prerequisites while it's open. No test covers "all open prerequisites are hidden, so no warning". Its tie-break repeats the one in `byText`.
- A flag that marks a completed row as leaving can stay set when completed tasks are shown, and focus could race with the dialog hiding.
- Notes: no unit tests for `clickEditsNotes` or `useNotesEditing`, and no unit check that every rendered link gets its `rel`. If a pointer-up is swallowed (by a right-click menu), the editor waits for the next one.

### Create dialog and linking

- The dialog's own "Keep open" control (from the wireframe) is the same setting as the one in Settings, and `q` does nothing where no task can be added. **(for the final review)**
- Settings' placeholder for task settings was removed; the other task settings planned for plan 6 have none. **(for the final review)**
- Captions on matches that can't be linked don't name both tasks (the heading names the one being linked). **(for the final review)**
- Departures from the wireframe: no "Before: ‹task› ✕" chip, the Link badge covers the whole row, and the reason is a second line on phones. **(for the final review)**
- A failed create from an earlier opening can write its error into the freshly reset box.
- The fix that keeps the possible duplicates up to date has no regression test.
- Only the matches shown are checked for whether they can be linked; fine until the list scrolls.
- The page behind the dialog barely dims on phones in the dark theme, and the phone's matches card is full width while the sheet is inset 8 px.
- The live region re-announces the match count on every keystroke.
- The test for "`q` opens it, unless typing" doesn't try another text field.
- When the dialog hides, the fallback assumes Quasar has already restored focus, and it leaves a `tabindex` on `<main>`.
- The server's acceptance test copies the client's create-and-link steps, which could drift. `'prerequisite' | 'postrequisite'` is spelled out in `notices.ts`, and the candidates' map type is repeated in `CreateMatches.vue` and `CreateTaskDialog.vue`.
- The end-to-end fixtures got slower, adding each task through the dialog; a fixture that adds several at once would help.

### Search and the command palette

- The shortcuts open their dialog over dialogs no shortcut opened: `q` opens the create dialog, and `/` and Ctrl+K open search, over share, list style, log out, and task detail's own dialogs (share, link reason, list picker). The layout's check only knows about search and the create dialog. Fix: act only when no dialog is open or the top one is task detail, reusing the back button's check of the top layer. Untested.
- "Include done" isn't kept on reload. **(for the final review)**
- There's no Administration command, and the new-list request isn't cleared when it's used (no administrators until plan 8). **(for the final review)**
- Escape is swallowed when search hands over to the create dialog, so it takes a second Escape.
- Several palette commands (New list, Move to list, Add prerequisite and postrequisite, Copy link, Switch theme, the page switch, the toggles) are tested only as units, and `useCommands` has no tests.
- `SearchDialog.vue` repeats "Add task ‹text›" instead of running the command with a title, and its task details logic lives in the component.
- On phones, the Search tab shows as selected only while the search box is empty.

### Tests and tooling

- Test output is noisy: Better Auth's warnings and errors, Vite's chunk-size warning, and "check constraint no_lists" from the server tests. All predate plan 1b.
- Search's build-time budgets in the tests are loose.

## Ideas for later

Ideas from earlier notes that aren't planned for v1, kept so they aren't lost. Each becomes a spec when it's picked up.

Sources: earlier notes (titles in brackets) and Todoist tasks (marked "Todoist").

- **Per-person completion on shared tasks**: a task that each person completes for themselves (e.g. "Read the house rules"), instead of once for everyone. Complicates next up, which would differ per person. [TDL App Shared Tasks]
- **Custom recurrence from data streams**: e.g. "every 6 months or 3,000 miles, whichever comes first", with the car or another device sending readings (IoT, CAN bus, IFTTT-style triggers, or external APIs). Recurrence rules are kept API-ready for this (see [Recurring tasks](features/scheduling/recurring-tasks.md)). [Backlog, Todoist: "Support custom task recurrence via external APIs", "Support tasks recurring based on multiple values", "Support car sending odometer values to TDL App"]
- **Calendar integration**: external events as fixed blocks for the [Auto-scheduler](features/scheduling/auto-scheduler.md). [Motion UI Case Study]
- **Links to documents** (e.g. Google Docs) on tasks. [2021-05-13 call notes]
- **Time tracking and billing**: logged time, minimum billable blocks, per-client invoicing, hour budgets with follow-up tasks. [2021-05-13 call notes]
- **Contacts and approvers** attached to tasks. [2021-05-13 call notes]
- **Barcode scan** to add to a grocery list. [Backlog]
- **Habits tab**: dailies with streaks (if streak stats need more than the recurring outcome field in history, consider an occurrence record per completion or skip), haptic and light feedback, and long-term completion tracking, plus a quest system. [Repeated Tasks, Backlog, Todoist: "Add daily dopamine functionality to TDL"]
- **Schedule tab**: an intelligent view of what to prioritize now. Partly covered by presets and sorts, and by [Focus](features/views/focus.md) in v2. [Todoist: "Schedule tab (intelligent view that shows you what to prioritize)"]
- **Random task roulette**: pick a next-up task for the user. [Backlog]
- **Overload heatmap** on the calendar. [Backlog]
- **Milestones, missions and visions** above tasks, with rewards for milestones. [Dimensionality]
- **Cost field** on tasks. [Features that Kurt wants]
- **Single placeholder for all of a shared task's private neighbours**, as a privacy option. [Features that Kurt wants]
- **List health and planning stats**: how interconnected a list is, estimate accuracy, time spent organizing. [Features that Kurt wants]
- **Prompt to break a task down** when its estimate is above the user's usual size or it overruns. [Work Breakdown Structure]
- **Weekly review**: a retro (went well, improve, stop, start) and the full GTD weekly review. [Deep Procrastination, GTD Weekly Review Process]
- **Text abbreviations** that expand while typing. [2021-05-12 call notes]
- **Informational tasks** that can't be completed (Todoist's `* title`). [Todoist features we like]
- **Deadline presets** in a quick menu. [Features that Kurt wants]
- **Sign-up extras**: OAuth sign-up (Google, Facebook), a setup wizard with default lists and tags, a given-name-first or family-name-first option. [Creating an Account UI Flow]
- **Gravatar, an About page, and Android back-button support.** [Backlog, Todoist features we like]
- **Community learning graphs**: shared public prerequisite graphs with articles and helpfulness scores. [Learner]
- **Email capture**: turn an email into a task with a link back, like Todoist's Gmail integration. [Todoist: "Gmail integration (ala todoist)"]
- **File over app**: tasks stored in an open file format other tools can read, beyond import and export. [Todoist: "Use a file format for tasks TDL App"]
- **Oldest overdue task** as a tracked metric. [Todoist: "Add metric tracking for Oldest Overdue Task"]
- **Recurrence that ends on its own**: an end date ("every Monday until 1 June") or a number of times ("10 times"). Not chosen for v1 on 2026-12-24, when "Complete forever" was. [Plan 5 brainstorm]
- **Future occurrences in Upcoming and the calendar**, as faint read-only entries. v1 shows only the current occurrence (2026-12-24). [Plan 5 brainstorm]
- **Recurring priority**: a recurring task's priority rises as its period ends. [Repeated Tasks]
- **Links between recurring tasks** that recur with them. Kept out of the graph for now; see [Recurring tasks](features/scheduling/recurring-tasks.md). [Features that Kurt wants]
- **Stale soft links**: offer to prune soft links between old tasks, or a mode that ignores soft links for a while. [Features that Kurt wants]
- **Free-form data field on tasks** for other apps, via the API. Integrations can key their own data by task ID until then. [Backlog]
- **Time-of-day constraints on next up**, e.g. "bank, weekdays 9 to 5". Recorded as an open question in [Auto-scheduler](features/scheduling/auto-scheduler.md). [Todoist: "Add time of day constraint for next actions"]
- **Energy levels**: mental and physical energy on tasks, to filter by "what fits how I feel". The time-available filter is in v1. [2021-12-15/16/19 TDL x GTD, TDL App Models]
- **Project records**: active, paused or completed, with success criteria, a reward, an estimate and sub-projects. v1 shows progress on a final task instead (see [Edit a task](features/tasks/edit-task.md)). [2021-12-22 TDL x GTD, TDL App Models, 2021-12-10 GTD]
- **Composite priority score**: weighing due dates, duration, a "needs breakdown" flag and age, beyond the separate sorts. [2024-09-21 TDL App Agenda View Breakdown]
- **Someday/maybe** with review reminders, for [Triage review](features/scheduling/triage-review.md), which has no someday state. A 2025 review log calls a someday list "a graveyard". [2025-05-23 GTD Weekly Review Log]
- **Start-to-start prerequisites**: a prerequisite that unblocks once started, not finished. Needs a started state, so it waits for [Statuses](features/organization/statuses.md). [2021-10-16 TDL Idea]
- **More priority inputs**: how much stress a task causes, consequences of not doing it, timeline expectations. [2021-12-15/16 TDL x GTD]
- **Triage review extras**: append an inbox item to an existing task (e.g. as a subtask), and keep your place with Next and Back when leaving halfway. [TDL App Flows, 2021-12-19 TDL x GTD]
- **"Review by" date on captured items**, with strong warnings once passed. Partly covered by [Prioritize date](features/scheduling/prioritize-date.md). [2021-12-18 TDL x GTD]
- **Daily review**: check tomorrow's calendar, then empty the inbox. [2021-12-28 GTD x TDL]
- **Calls context**: store a phone number on a task and call in one tap. [2021-12-22 TDL x GTD]
- **Agendas** for people and meetings, added and removed ad hoc. Partly covered by tags. [2021-12-22 TDL x GTD]

## Decisions to make with the stack

Technical choices the specs leave open, to settle while choosing the stack:

- **Payment provider** for web payments, decided before launch, behind our own payment interface built now. The apps don't sell anything (see [Billing](features/account/billing.md)); check app-store rules on linking out at launch. Options:
  - **Polar** (Apache-2.0): pay-what-you-want subscriptions with a minimum built in, and merchant of record (handles sales tax and VAT). About 4–5% plus 40–50¢ per payment.
  - **Stripe**: established, lowest fees, but its pay-what-you-want checkout doesn't do subscriptions, so it needs workarounds. Sales tax is ours to handle unless we use Stripe's merchant-of-record product.
  - **Paddle or Lemon Squeezy**: merchants of record, but no confirmed support for pay-what-you-want subscriptions.

## Decisions for v2

- **A converted subtask's new task ID** (`convertedTo`) is content that the server reads, to send it only to people who can see that task. Encrypted, it can't be read, so it has to become metadata before then (e.g. part of `removeSubtask`).
- **Statuses and the Trash**: should a task in the Trash count as using its status, which blocks deleting the status (see [Statuses](features/organization/statuses.md))? Options: no, and a restored task gets its list's default status for its category; or yes, so the status can't be deleted until those tasks leave the Trash.
- **Encryption and history:** after re-keying, older history is under older keys, so new collaborators and recovery through a collaborator need those keys too. Belongs with the cryptographic design below.
- **Federation and history:** permanent deletion, purges and forgetting must reach other servers' copies. And when an editor takes over a list, its history moves with it, possibly incomplete, since their server only has what its own users could see.
- **Cryptographic design**: the password protocol (e.g. OPAQUE or SRP), the key hierarchy and re-keying when someone is removed, the device-approval protocol, and deriving keys from passkeys (WebAuthn PRF, not yet on every platform). How a list invite link hands over keys (e.g. in the link's fragment) and how users can verify each other's keys.

- **Voice capture services** (see [Voice capture](features/tasks/voice-capture.md)): which speech-to-text and AI model, and where they run. Options: a service run for tdl.app's hosted users; the user's own API key with a provider they pick; a model running on the device; or a mix. Self-hosting must stay free and complete (see [Licence and pricing](design-decisions/licence-and-pricing.md)), and with end-to-end encryption the server can't read what's said. Also whether hosted use has limits, as Ramble's free plan does.

## Stack constraints

Requirements gathered so far that the stack must support:

- One shared implementation of domain logic (graph rules, filtering and sorting, sync) running on both device and server.
- Offline sync with IDs generated on the device.
- A sync protocol that serves both devices and other servers, with field-level change tracking, automatic merges, full change history, and later user-resolved conflicts and a text merge for notes (v2) (see [Offline use](features/app/offline.md) and [Federation](features/app/federation.md)).
- Server-to-server request signing (HTTP Message Signatures) and WebFinger lookup, for federation (v2).
- Web, Android, iOS and desktop.
- Good tooling for both unit and acceptance tests.
- Server-pushed live updates to open apps (e.g. websockets or server-sent events).
- Calendar dates and RFC 9557 zoned date-times, with the IANA time zone database (see [Floating dates, zoned times](design-decisions/floating-dates-zoned-times.md)).
- A public, versioned API documented with OpenAPI generated from tests, OAuth for third-party apps, an API client library that decrypts on the caller's side, and an MCP server that runs locally (in the desktop app and as a standalone program) on top of that library (see [API access](features/app/api-access.md) and [MCP server](features/app/mcp-server.md)).
- Scheduled local notifications on Android, iOS and desktop for reminders (the web app fires them only while open), and push notifications for everything else (see [Reminders](features/scheduling/reminders.md)).
- A payment provider for pay-what-you-want subscriptions on tdl.app, optional on self-hosted servers (see [Billing](features/account/billing.md)).
- Encrypted file storage for attachments, with per-file and per-account limits.
- Room for end-to-end encryption in v2 on every platform with well-reviewed libraries: per-user key pairs, per-list, task and tag keys shared with grants, a password protocol that never gives the server the key, and a client library for API users (see [End-to-end encryption](design-decisions/end-to-end-encryption.md)). Sync must separate content from routing metadata from v1.
- Passkeys (WebAuthn) for passwordless login and as a second factor, plus TOTP (see [Multi-factor authentication](features/account/multi-factor-authentication.md)).
- Deep links that open the installed app from a web address (universal links and app links), falling back to the web app (see [Deep links](features/app/deep-links.md)).
- Translation tooling that fails CI on missing or unused keys (see [Translations from day one](design-decisions/translations-from-day-one.md)).
- Simple self-hosting: the server plus Postgres, as two containers, with documented backup and restore (see [Self-hosting](design-decisions/self-hosting.md) and [Server backups](design-decisions/server-backups.md)).
- Every dependency compatible with AGPLv3, and free with every feature we use: no open-core or freemium libraries with paid tiers we'd need, no paid scaling, and no source-available licences (FSL, BSL, SSPL), so self-hosting stays free and complete (see [Licence and pricing](design-decisions/licence-and-pricing.md)).

See also [Lessons from previous attempts](lessons-from-previous-attempts.md).
