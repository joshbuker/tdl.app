# v1 build order

Date: 2026-12-15. Approved by the user on 2026-12-15.

## Intent

Build the rest of v1 after the thin slice, in an order that keeps the app working after every step, avoids rework, and settles each feature's open questions before its code. The author switches from Todoist once all of v1 is built, so the order isn't about being usable sooner. How: [Build v1 feature by feature, with placeholders](../../design-decisions/build-v1-feature-by-feature.md). What the screens look like: the [screen map](2026-12-15-screen-map-design.md).

## Goals

- Every `Release: v1` spec built, in 27 plans, each about the size of the Dates plan (four mid-sized specs). Renumbered into one sequence on 2026-12-24: the frame, the dialogs and Dates (once plans 1a, 1b and 2) are plans 1 to 3, and the old plans 3 to 10 were split into plans 4 to 27. Documents written before then use the old numbers.
- The app works, and can be demoed, after every plan.
- The whole shell visible from the first plan, with placeholders for what's not built yet.

## Non-goals

- Fixing each plan's contents now. Each plan starts with its own brainstorming, which may move features between plans.
- v2 features.

## Anti-goals

- A long stretch of infrastructure with nothing visible.
- A placeholder still in place at the v1 release.

## Approaches

Chosen by the user on 2026-12-15: **one group of features at a time, end to end** (each plan: spec, tests, domain, sync, screens), with placeholders. Considered and dropped: layer by layer (all the domain and sync, then all the screens), and screen by screen (screens share most features, so plans would overlap). See the decision record for details.

## Constraints

- **The protocol changes freely until v1** (decided 2026-12-15): it stays at one version, and development databases are reset when it changes. Plans 1 to 21 don't bump versions or migrate queued changes; plan 22 builds and tests the compatibility rules ([Protocol versions](../../design-decisions/protocol-versions.md)) before the release.
- **iOS is an open question** (below).

## Every plan

1. Settle the open questions in its specs (asked in batches), and move the specs to Specified.
2. Write a failing acceptance test per scenario, then build the domain logic, sync and screens.
3. Replace its placeholders, and mark its specs Implemented.
4. Review, and merge into `main`.

## The order

Each row is one plan. Why it sits where it does is in the last column. Partly built in the thin slice: [Lists](../../features/organization/lists.md), [Link tasks](../../features/dependencies/link-tasks.md), [Next up](../../features/dependencies/next-up.md) and [Complete a task](../../features/tasks/complete-task.md). Plan 2 (the dialogs) finished them (list colour, icon and order; link reasons and creating and linking in one step; completing with prerequisites), except deleting a list, which goes to the Trash and so comes in plan 4, and changing the default list, deferred as an open question in Lists (2026-12-23).

| # | Group | Plan | Specs | Why here |
| --- | --- | --- | --- | --- |
| 1 (was 1a) | Done | **The frame** | [Personalization](../../features/app/personalization.md) in full (navigation, tabs, what the app opens on, theme, text size, time format, background, notice duration, sounds, and synced settings with the Account / This device switch; decided 2026-12-15, so its settings have no placeholder rows), presets and the page switcher from [Filtering and sorting](../../features/views/filtering-and-sorting.md) (Inbox, Today, Upcoming, All tasks, Shared with me, lists), the names of people you share with on each device (full name, with the username where there's room, see [Sharing](../../features/app/sharing.md)), the "nothing there" and "filters hide everything" empty states, and placeholders for everything else | Everything else lands in it. Settings storage is needed by presets remembering their page. Names are needed from here on (who gains or loses access when moving a task, a shared list's owner, and later history, Trash and invitations); the slice only shows "You" or "Someone else". |
| 2 (was 1b) | Done | **The dialogs** | [Edit a task](../../features/tasks/edit-task.md) (task detail as a dialog), [Create a task](../../features/tasks/create-task.md) (the new dialog, without natural language), [Search tasks](../../features/tasks/search-tasks.md) and the command palette, [Undo](../../features/tasks/undo.md) for the task, list and sharing changes that exist, notices with their duration (Personalization's "Notification duration" and "Errors stay until dismissed"), and the rest of the slice specs (above) | Fills the frame with the dialogs every later plan adds fields to. Undo holds each change until its notice is gone (decided 2026-12-15), so it needs no concurrent-edit detection and covers list changes and the slice's removing a collaborator from the start. |
| 3 (was 2) | Done | **Dates** | [Time zone](../../features/account/time-zone.md), [Schedule](../../features/scheduling/schedule.md), [Deadlines](../../features/scheduling/deadlines.md) (with implied deadlines), [Prioritize date](../../features/scheduling/prioritize-date.md); [Priority](../../features/organization/priority.md) was benched to v2 on 2026-12-23 (see its open question) | Today and Upcoming need dates to mean anything; most later features show or filter on them. |
| 4 | Done | **Subtasks and the Trash** | [Subtasks](../../features/tasks/subtasks.md), [Delete a task](../../features/tasks/delete-task.md) (the Trash page in full, and deleting lists), Undo for both, and the three Dates answers of 2026-12-24 ([Time zone](../../features/account/time-zone.md), and Today's toggles in [Filtering and sorting](../../features/views/filtering-and-sorting.md)) | Recurring tasks uncheck subtasks; history covers both. |
| 5 | Done | **Recurring tasks** | [Recurring tasks](../../features/scheduling/recurring-tasks.md), with Undo, and typed dates in date fields from [Natural-language entry](../../features/tasks/natural-language-entry.md) (English; one-offs and recurrence, moved here on 2026-12-24) | Needs dates and subtasks. |
| 6 | Done | **Task history** | [Task history](../../features/tasks/task-history.md), with detecting concurrent edits for its flags | Needs the fields it covers. Detecting concurrent edits changes the operation format, so it gets a plan of its own. |
| 7 | Done | **Tags and soft dependencies** | [Tags](../../features/organization/tags.md), [Soft dependencies](../../features/dependencies/soft-dependencies.md); sharing tags comes with Sharing (plan 17), and filtering by several tags with Quick filters (plan 8) | Filters, sorts and natural language work on them. |
| 8 | Done, waiting for the author's review before merging | **Quick filters** | From [Filtering and sorting](../../features/views/filtering-and-sorting.md): the quick filters on any preset (list, tags with all, any, none and "no tags", deadline, next up), combining filters, and "fits in the time available" | Needs the fields from plans 3 to 7. The assignee and participant filters come with Assignment (plan 18); the status filter is v2. |
| 9 | Organising | **Sorts** | From [Filtering and sorting](../../features/views/filtering-and-sorting.md): field sorts, the computed sorts (blocks directly, blocks in total, effective deadline, high priority), tie-breaking, and dependency order | Dependency order needs soft dependencies (plan 7). |
| 10 | Organising | **Advanced filter and saved presets** | From [Filtering and sorting](../../features/views/filtering-and-sorting.md): the advanced filter with nested conditions, also for building a new preset (added 2026-12-29); saving, renaming, reordering and deleting presets, in the sidebar and Browse | Saves the filters and sorts from plans 8 and 9. |
| 11 | Organising | **Natural-language entry** | [Natural-language entry](../../features/tasks/natural-language-entry.md) in titles, reusing plan 5's date parser; except reminders | Needs dates, recurrence and tags to recognise. Reminder syntax comes with Reminders (plan 15). |
| 12 | Pages | **List and Tree** | [List view](../../features/views/list-view.md) in full, [Tree view](../../features/views/tree-view.md) | Every page shows dates, tags and filters, so pages come once those exist. |
| 13 | Pages | **Graph** | [Graph view](../../features/views/graph-view.md) | Picks the graph library. |
| 14 | Pages | **Calendar** | [Calendar view](../../features/views/calendar-view.md), and the "nothing for this page to draw" empty state (moved from plan 1) | Picks the calendar library. |
| 15 | Alerts and capture | **Reminders and notifications** | [Reminders](../../features/scheduling/reminders.md) (with their natural-language syntax and the default reminder setting), [Notifications](../../features/app/notifications.md) and the bell (reminders and invitations first) | Notifications are a framework later plans add kinds to. |
| 16 | Alerts and capture | **Quick add and deep links** | [Quick add](../../features/tasks/quick-add.md), [Deep links](../../features/app/deep-links.md) | Native work on Android and desktop, grouped. |
| 17 | Working together | **Sharing** | [Sharing](../../features/app/sharing.md) in full (share dialog, Invitations page, invite links, transfer), with its notifications, and sharing tags from [Tags](../../features/organization/tags.md) | Needs notifications, history and the pages to show shared tasks in. |
| 18 | Working together | **Comments and assignment** | [Comments](../../features/tasks/comments.md), [Assignment](../../features/organization/assignment.md) (with the assignee and participant filters), and their notifications | Need sharing, for someone to talk to or assign. |
| 19 | Working together | **Attachments** | [Attachments](../../features/tasks/attachments.md) | Needs file storage. |
| 20 | Accounts and server | **Signing in** | [Login](../../features/account/login.md) (password reset, devices), [Change password](../../features/account/change-password.md), [Multi-factor authentication](../../features/account/multi-factor-authentication.md) | Mostly independent of tasks. |
| 21 | Accounts and server | **Sign-up** | [Sign up](../../features/account/sign-up.md) (modes and invites), [Account details](../../features/account/user-validation.md) | Mostly independent of tasks. |
| 22 | Accounts and server | **Server and versions** | [Choose server](../../features/account/choose-server.md), [Language](../../features/account/language.md), [Version compatibility](../../features/app/version-compatibility.md) | Builds the protocol compatibility rules before the release. |
| 23 | Accounts and server | **Admin and billing** | [Admin](../../features/account/admin.md), [Billing](../../features/account/billing.md) (settles the payment provider) | Admin needs sharing to exist. |
| 24 | Integrations and data | **API and MCP** | [API access](../../features/app/api-access.md), [MCP server](../../features/app/mcp-server.md) | They cover every field, so they come once the fields are final. |
| 25 | Integrations and data | **Export and shortcuts** | [Import and export](../../features/app/import-export.md), [Delete account](../../features/account/delete-account.md), [Keyboard shortcuts](../../features/app/keyboard-shortcuts.md) in full | Delete account offers an export first. Shortcuts cover every command. |
| 26 | iOS and launch | **iOS** | [Platforms](../../features/app/platforms.md) (the iOS app), once the iOS question below is settled | The one platform the slice didn't build; it reuses the Capacitor work. |
| 27 | iOS and launch | **Launch** | [Offline](../../features/app/offline.md) checked across all four platforms, the deferred homelab check, the release | Last, so it checks every feature at once. |

## Open questions

- **iOS.** Building it needs macOS with Xcode and an Apple developer account (99 US dollars a year), and the user doesn't have them easily. Options:
  - **A cloud Mac or a macOS CI runner** for builds, plus the developer account, keeping native iOS in v1 (plan 26, or plan 16 alongside Android's native work).
  - **The web app on iOS in v1,** installed to the home screen, with the native iOS app in v2. Loses widgets, quick add from outside the app and dependable notifications on iOS.
  - **iOS out of v1 entirely,** recorded in [Launch scope](../../design-decisions/launch-scope.md).

## Left to the builder

- Moving a feature to a neighbouring plan when its brainstorming shows a better fit, saying why in that plan.
- Splitting a plan that turns out too big.
