# v1 build order

Date: 2026-12-15. Approved by the user on 2026-12-15.

## Intent

Build the rest of v1 after the thin slice, in an order that keeps the app working after every step, avoids rework, and settles each feature's open questions before its code. The author switches from Todoist once all of v1 is built, so the order isn't about being usable sooner. How: [Build v1 feature by feature, with placeholders](../../design-decisions/build-v1-feature-by-feature.md). What the screens look like: the [screen map](2026-12-15-screen-map-design.md).

## Goals

- Every `Release: v1` spec built, in about eleven plans (plan 1 was split in two on 2026-12-15), each the size of a slice plan.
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

- **The protocol changes freely until v1** (decided 2026-12-15): it stays at one version, and development databases are reset when it changes. Plans 1 to 7 don't bump versions or migrate queued changes; plan 8 builds and tests the compatibility rules ([Protocol versions](../../design-decisions/protocol-versions.md)) before the release.
- **iOS is an open question** (below).

## Every plan

1. Settle the open questions in its specs (asked in batches), and move the specs to Specified.
2. Write a failing acceptance test per scenario, then build the domain logic, sync and screens.
3. Replace its placeholders, and mark its specs Implemented.
4. Review, and merge into `main`.

## The order

Each item is about one plan. Why it sits where it does is in the last column. Partly built in the thin slice: [Lists](../../features/organization/lists.md), [Link tasks](../../features/dependencies/link-tasks.md), [Next up](../../features/dependencies/next-up.md) and [Complete a task](../../features/tasks/complete-task.md). Plan 1b finishes them (list colour, icon and order; link reasons and creating and linking in one step; completing with prerequisites), except deleting a list, which goes to the Trash and so comes in plan 3, and changing the default list, deferred as an open question in Lists (2026-12-23).

| # | Plan | Specs | Why here |
| --- | --- | --- | --- |
| 1a | **The frame** | [Personalization](../../features/app/personalization.md) in full (navigation, tabs, what the app opens on, theme, text size, time format, background, notice duration, sounds, and synced settings with the Account / This device switch; decided 2026-12-15, so its settings have no placeholder rows), presets and the page switcher from [Filtering and sorting](../../features/views/filtering-and-sorting.md) (Inbox, Today, Upcoming, All tasks, Shared with me, lists), the names of people you share with on each device (full name, with the username where there's room, see [Sharing](../../features/app/sharing.md)), the "nothing there" and "filters hide everything" empty states, and placeholders for everything else | Everything else lands in it. Settings storage is needed by presets remembering their page. Names are needed from here on (who gains or loses access when moving a task, a shared list's owner, and later history, Trash and invitations); the slice only shows "You" or "Someone else". |
| 1b | **The dialogs** | [Edit a task](../../features/tasks/edit-task.md) (task detail as a dialog), [Create a task](../../features/tasks/create-task.md) (the new dialog, without natural language), [Search tasks](../../features/tasks/search-tasks.md) and the command palette, [Undo](../../features/tasks/undo.md) for the task, list and sharing changes that exist, notices with their duration (Personalization's "Notification duration" and "Errors stay until dismissed"), and the rest of the slice specs (above) | Fills the frame with the dialogs every later plan adds fields to. Undo holds each change until its notice is gone (decided 2026-12-15), so it needs no concurrent-edit detection and covers list changes and the slice's removing a collaborator from the start. |
| 2 | **Dates** | [Time zone](../../features/account/time-zone.md), [Schedule](../../features/scheduling/schedule.md), [Deadlines](../../features/scheduling/deadlines.md) (with implied deadlines), [Prioritize date](../../features/scheduling/prioritize-date.md); [Priority](../../features/organization/priority.md) was benched to v2 on 2026-12-23 (see its open question) | Today and Upcoming need dates to mean anything; most later features show or filter on them. |
| 3 | **Task contents** | [Subtasks](../../features/tasks/subtasks.md), [Recurring tasks](../../features/scheduling/recurring-tasks.md), [Task history](../../features/tasks/task-history.md) (with detecting concurrent edits, for its flags), [Delete a task](../../features/tasks/delete-task.md) (the Trash page in full, and deleting lists), the rest of [Undo](../../features/tasks/undo.md) | Recurring needs dates and subtasks; history and Undo need the fields they cover. |
| 4 | **Organising** | [Tags](../../features/organization/tags.md), [Soft dependencies](../../features/dependencies/soft-dependencies.md), the rest of [Filtering and sorting](../../features/views/filtering-and-sorting.md) (quick filters, sorts, dependency order, saved filters), [Natural-language entry](../../features/tasks/natural-language-entry.md), except reminders | Filters and natural language need the fields from plans 2 and 3 to work on. Reminder syntax comes with Reminders in plan 6. |
| 5 | **Pages** | [List view](../../features/views/list-view.md) in full, [Tree view](../../features/views/tree-view.md), [Graph view](../../features/views/graph-view.md), [Calendar view](../../features/views/calendar-view.md), and the "nothing for this page to draw" empty state (moved from plan 1a, which draws no tree, graph or calendar) | Every page shows dates, tags and filters, so they come once those exist. Picks the graph and calendar libraries. |
| 6 | **Alerts and capture** | [Reminders](../../features/scheduling/reminders.md) (with their natural-language syntax and the default reminder setting), [Notifications](../../features/app/notifications.md) and the bell (reminders and invitations first), [Quick add](../../features/tasks/quick-add.md), [Deep links](../../features/app/deep-links.md) | Native work on Android and desktop, grouped. Notifications are a framework the next plan adds kinds to. |
| 7 | **Working together** | [Sharing](../../features/app/sharing.md) in full (share dialog, Invitations page, invite links, transfer), [Comments](../../features/tasks/comments.md), [Attachments](../../features/tasks/attachments.md), [Assignment](../../features/organization/assignment.md), and their notifications | Needs notifications, history and the pages to show shared tasks in. Attachments need file storage. |
| 8 | **Accounts and server** | [Login](../../features/account/login.md) (password reset, devices), [Change password](../../features/account/change-password.md), [Multi-factor authentication](../../features/account/multi-factor-authentication.md), [Sign up](../../features/account/sign-up.md) (modes and invites), [Account details](../../features/account/user-validation.md), [Choose server](../../features/account/choose-server.md), [Language](../../features/account/language.md), [Admin](../../features/account/admin.md), [Billing](../../features/account/billing.md), [Version compatibility](../../features/app/version-compatibility.md) | Mostly independent of tasks; admin needs sharing to exist. |
| 9 | **Integrations and data** | [Delete account](../../features/account/delete-account.md), [API access](../../features/app/api-access.md), [MCP server](../../features/app/mcp-server.md), [Import and export](../../features/app/import-export.md), [Keyboard shortcuts](../../features/app/keyboard-shortcuts.md) in full | The API and export cover every field, so they come once the fields are final. Shortcuts cover every command. Delete account offers an export first, so it comes with export. |
| 10 | **iOS and launch** | [Platforms](../../features/app/platforms.md) (the iOS app), [Offline](../../features/app/offline.md) checked across all four platforms, the deferred homelab check, the release | iOS is the one platform the slice didn't build; it reuses the Capacitor work. Last, so it gets every feature at once. |

## Open questions

- **iOS.** Building it needs macOS with Xcode and an Apple developer account (99 US dollars a year), and the user doesn't have them easily. Options:
  - **A cloud Mac or a macOS CI runner** for builds, plus the developer account, keeping native iOS in v1 (plan 10, or plan 6 alongside Android's native work).
  - **The web app on iOS in v1,** installed to the home screen, with the native iOS app in v2. Loses widgets, quick add from outside the app and dependable notifications on iOS.
  - **iOS out of v1 entirely,** recorded in [Launch scope](../../design-decisions/launch-scope.md).

## Left to the builder

- Moving a feature to a neighbouring plan when its brainstorming shows a better fit, saying why in that plan.
- Splitting a plan that turns out too big.
