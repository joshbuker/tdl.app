# Plan 1b: the dialogs

Date: 2026-12-23. Brainstormed on 2026-12-22 and 2026-12-23.

Approved by the user on 2026-12-23.

## Intent

Plan 1b is the second plan after the thin slice ([v1 build order](2026-12-15-v1-build-order-design.md)). Plan 1a built the frame; 1b fills it with the dialogs every later plan adds fields to: task detail, the create dialog, search with the command palette, and Undo with its notices. It also finishes the slice's half-built specs (list colour, icon and order; reasons on links; creating and linking in one step; completing a task with its prerequisites).

As with 1a, the author switches from Todoist only once all of v1 is built, so 1b is judged by whether it's a sound base for later plans, not whether it's usable day to day.

## Goals

- **Task detail as a dialog** over the page, full screen on phones, with linked tasks opened in place, Back along the path, and the address following the open task ([Edit a task](../../features/tasks/edit-task.md)). It replaces the slice's task page.
- **The new create dialog**, without natural language ([Create a task](../../features/tasks/create-task.md)), with possible duplicates listed as you type, and creating and linking in one step from task detail ([Link tasks](../../features/dependencies/link-tasks.md)).
- **Search and the command palette as one box** ([Search tasks](../../features/tasks/search-tasks.md), the palette rules of [Keyboard shortcuts](../../features/app/keyboard-shortcuts.md)), replacing the Search and + Add task placeholders.
- **Undo** for every task, list and sharing change that exists, holding each change until its notice is gone ([Undo](../../features/tasks/undo.md)).
- **Notices** timed by the notice-duration setting, with errors staying until dismissed ([Personalization](../../features/app/personalization.md)).
- **The slice leftovers:** list colour, icon and order ([Lists](../../features/organization/lists.md)); link reasons; completing a blocked task, with its prerequisites if chosen ([Complete a task](../../features/tasks/complete-task.md)).

## Non-goals

- **Dates** and everything that shows them: the Dates section of task detail and "Implied deadline is shown" wait for plan 2.
- **Natural-language entry** in the create dialog (plan 4). Chips are set by tapping only.
- **Deleting lists and tasks**, and Undo for them (plan 3, with the Trash).
- **Changing shortcuts**, and shortcuts beyond those listed below (plan 9).
- **Sharing in full** (plan 7). Undo wraps the sharing changes the slice already has.

## Anti-goals

- **An undone change that reaches the server**, another device or another person.
- **Undo logic in Vue components.** Holding, applying and cancelling live in framework-independent modules with unit tests, as does search ranking.
- **A dialog that works on desktop and is squeezed onto phones** (see the [screen map](2026-12-15-screen-map-design.md)).
- **Typing that lags** while search or duplicate matching runs.

## Constraints

- From the screen map: Vue and Quasar, WCAG 2.2 AA, translations from day one, offline first, business logic out of components.
- The protocol changes freely until v1: development databases are reset, and nothing is migrated.
- An edit is stored before it's shown, so nothing seen is lost on a reload (decided in plan 1a). Held changes follow the same rule.
- Push stays before pull in sync (see "Follow-ups from thin-slice plan 2" in `docs/open-items.md`).
- Electron tests and demos never open windows on the user's screen (see [Building the apps](../../building-the-apps.md)).
- Screens are checked against the wireframes with screenshots before they're called done.

## Approaches

**One plan or two.** Chosen by the author on 2026-12-22: **one plan**. Considered: splitting into 1b (Undo, task detail, leftovers) and 1c (create dialog and search, which share the matcher). That would mean two reviews and earlier merges, but the author preferred one.

**Holding changes for Undo.** Chosen by the author on 2026-12-23: **(A) a held group in the replica.** Considered:

- **(B) Hold commands above the replica:** app-core keeps the command and runs it once the notice goes. Screens would need a preview of the result, which means repeating what the replica computes and checking against a state the replica doesn't know. Actions that make several changes, such as completing a task with its prerequisites, get awkward.
- **Apply at once, undo with reverse changes:** ruled out by the Undo spec, because an undone change would reach the server and other people.

**Search library.** Chosen by the author on 2026-12-22: **MiniSearch**, with Fuse.js as the fallback. See [Client search](../../design-decisions/client-search.md), which has the full comparison.

**List icons.** Chosen by the author on 2026-12-22: **Material Design Icons**, through `@quasar/extras`. See [List icons](../../design-decisions/list-icons.md).

## Design

### Undo and held changes

- **A third group of operations in the replica: held.** Beside confirmed operations and the outbox, the replica keeps at most one held group: the operations of one user action, applied when its notice goes (the Undo controller keeps the timer). The device's state is computed from confirmed, outbox and held operations, so a held change shows everywhere at once. Checks (cycles, permissions) run against that state too, so a held link still blocks a cycle.
- **Sync never sends held operations.** Push sends the outbox only.
- **Applying** moves the group into the outbox, which then syncs as usual (offline, it waits there). This happens when the notice goes, when the user starts a new action (the new action's group replaces it, as the spec's "one held at a time" says), or when the app opens and finds a stored group.
- **Undo** drops the group and recomputes the state. Nothing is synced or written to history, and no reverse operations are needed.
- **Stored before shown.** The held group is written to the device store before the state shows it, like every edit today, and removed when applied or undone. A stored group is applied on the next start, before sync runs.
- **Deviation: no due time is stored** (recorded in the plan's Task 1). A held group stored when the app closed is applied on the next start whatever its due time, so the stored group carries none. The [Undo](../../features/tasks/undo.md) spec says "applied the next time the app opens"; a due time would only matter for resuming a notice after a quick reload, which the spec doesn't ask for.
- **One action, one group.** The replica's edit methods gain a way to collect several edits into one group: completing a task with its prerequisites, creating a task and linking it, or moving a list in the order.
- **Typing isn't held.** Notes typing goes straight to the outbox, as today, with no notice. Settings changes aren't held either.
- **A rename is one held change** (chosen by the author on 2026-12-23): a task's or list's title saves when the user presses Enter or leaves the box, and is held with an Undo notice. A crash mid-typing loses only the unfinished title. Considered: titles saving as typed with no Undo, rewriting the spec's three rename scenarios. The Undo and Edit a task specs are updated to match.
- **Any new edit applies the held group first,** typing included, as the spec's "a new action applies the held one" says. So typing into a task whose creation is still held applies the creation first, and the typed text never reaches the server ahead of the task. *Builder's call, from the builder check.*
- **Sharing changes are held in app-core,** since they're server calls, not synced operations: inviting someone, removing a collaborator or leaving. The Undo controller keeps the request, and makes it once the notice goes. Like a held group, the request is stored on the device before it's shown, and made on the next start, once logged in, if the app closed while it was held; if that session has ended, it's dropped with the rest of the device's data. *Builder's call: the spec keeps every held change across closing the app.* Meanwhile the share dialog and the lists show the change as if it were done. A request that fails when it's finally made shows an error notice, and the display goes back to how things are. Changing a role doesn't exist yet (plan 7).
- **The Undo controller** (app-core, framework-independent, unit tested) owns the single held action, whether replica group or server request, its timer from the notice-duration setting, and the notice's text. The UI shows the notice and calls Undo or lets it expire.
- **Closing with a held change** warns where the platform allows it (`beforeunload` in the browser, the window's close in Electron). On phones the group is simply stored, and applied on the next start.
- **Logging out** applies the held change first, so it joins the unsynced-changes count the slice already warns about. *Builder's call.*

### Notices

- **Quasar's Notify** at the bottom of the screen, above the phone tab bar and the floating +.
- **Undo notices** last for the notice duration: Slow 4.5 s, Medium 3 s, Fast 1.5 s, as #3 used (Personalization). **Error notices** stay until dismissed.
- **One notice at a time** for Undo: a new action's notice replaces the old one.
- **Undo shortcut:** Ctrl+Z (Cmd+Z on macOS) when no text field is focused, while an Undo notice shows. *Builder's call; plan 9 makes shortcuts changeable.*

### Task detail

- **A dialog over the current page,** following the B1 wireframes ([desktop](wireframes/2026-12-14-task-detail-b1-v4.html), [phone](wireframes/2026-12-14-task-detail-phone.html)). Desktop: title, notes, then Prerequisites and Postrequisites on the left; attributes on the right, which in 1b is only the list. Phone: full screen, attributes as chips with "+ Add", pickers in sheets.
- **The address follows the open task:** the page's address plus the task, so reloading or sharing the address opens the same task over the same page, and the browser's Back works. A task address with no page behind it (e.g. a copied link) opens over the default preset's page. *Builder's call on the exact route shape.* The slice's task page goes.
- **Back along the path** shows only after moving to a linked task, and Close always closes. On phones the back gesture works like Back, and closes the dialog from the first task.
- **Linked tasks** show under Prerequisites and Postrequisites, with done ones crossed out and listed. Each has a ⋮ with Open, Edit reason and Unlink, and its reason shows beneath it when there is one. "+ Add prerequisite" and "+ Add postrequisite" open the create dialog, already linked (below).
- **Progress:** a task with prerequisites shows how many of them, directly or through others, are done, and how many of the rest are next up, counting only tasks the user can see.
- **Header:** Share (the slice's share dialog), Copy link, ⋯. Show in graph is a placeholder until plan 5. Subtasks, comments and activity keep their place as headings, as placeholders until their plans. The slice's history list stays where it is until plan 3 builds Activity.
- **Completing from task detail** works like completing from a row (below).

### Completing a blocked task

- Completing a task with open hard prerequisites the user can see opens a warning listing its direct open hard prerequisites (not those further up the chain), *builder's call*, each with a checkbox, and these buttons: Cancel, Unlink them, Complete them too, and Complete "‹task›" (the task alone). The checkboxes limit "Unlink them" and "Complete them too" to the ticked prerequisites, with all ticked to start. *The per-prerequisite checkboxes are the builder's addition; the spec treats them all together.*
- Whatever is chosen is one action, so one Undo reverts all of it.
- The same warning shows from a row, from task detail and from the palette's Complete command.

### Create dialog

- **Follows the wireframes** ([desktop](wireframes/2026-12-14-create-dialog-v2.html), [phone](wireframes/2026-12-14-create-dialog-phone-v3.html)). One box: title in a larger font, a line, then notes. Enter adds; Tab or Shift+Enter moves to the notes. On phones, a sheet docked above the keyboard, with up to three matches floating above it.
- **Chips** in 1b: the list (defaulting to the preset's list, else the default list). The other chips the wireframes show (dates, tags, priority) come with their plans, not as placeholders. *Builder's call: a chip for a field that doesn't exist yet has nothing to set.*
- **Possible duplicates** as you type, from the search module over titles only: incomplete tasks first, then completed ones marked as completed. Choosing one opens it instead.
- **Keep the dialog open after adding** is a new setting in Settings › Tasks, on by default, replacing its placeholder row.
- **Opened from task detail** ("+ Add prerequisite", "+ Add postrequisite"): already set to that task's list (or the default list if the user can't add to it) and linked on creation. Matches are linkable candidates instead: choosing one links it, and tasks that can't be linked show disabled with the reason ([Link tasks](../../features/dependencies/link-tasks.md)). Creating and linking is one action, with one Undo. "+ Add subtask" waits for plan 3.
- **Opens from** + Add task in the sidebar, the phone's floating +, the `q` shortcut (from #3), "Add task …" in search, and the palette's Add task command.

### Search and the command palette

- **One box** following the [wireframe](wireframes/2026-12-14-search-and-commands.html): `/` (no text field focused) and Ctrl+K (anywhere) on desktop, a centred dialog; on phones the Search tab, full screen with the keyboard up. It replaces the Search placeholder.
- **Results:** tasks, then lists, then commands, then "Add task ‹text›" last. A notes match shows the part of the notes that matched. An "Include done" toggle. Opened empty: recently opened tasks, and on desktop recently used commands, kept on the device.
- **Choosing a task** opens task detail over the page; Back from there returns to the search.
- **Matching** through one search module over MiniSearch ([Client search](../../design-decisions/client-search.md)): fuzzy, typo tolerant, title above notes. The index follows the replica's state as it changes, and is built when the app is idle after starting. The same module serves duplicates and command matching.
- **Commands** in 1b (agreed 2026-12-22):
  - **Go to:** each preset and list, Settings and each category, Invitations, Devices.
  - **Create:** Add task, New list.
  - **The current page:** switch to List, Tree, Graph or Calendar; show or hide completed or blocked tasks.
  - **The open task,** only while task detail is open: Complete or mark incomplete, Move to list, Add prerequisite, Add postrequisite, Copy link.
  - **App:** Switch theme, Log out.
  - **Placeholders are fine** (the author, 2026-12-22): commands for things the frame already shows as placeholders (Today, Upcoming, Trash, saved filters, the other pages) are listed and open their placeholder. Commands for features with no placeholder come with their plans.
- Each command shows its shortcut where it has one. A command that doesn't apply in the current context isn't listed.

### Lists

- **Colour:** random by default; set from a palette or a hex code (`#abc` or `#aabbcc`). Text on the colour is black or white, whichever contrasts better.
- **Icon:** a curated set of about 40 Material Design Icons plus a default ([List icons](../../design-decisions/list-icons.md)). The list stores the icon's name. The sidebar, Browse and list chips show it, tinted with the list's colour.
- **A list's ⋮ menu** (sidebar and Browse): Rename, Colour and icon (a small dialog), Move up, Move down, Share. Delete is a placeholder until plan 3.
- **Order:** drag in the sidebar and Browse, or Move up and Move down. The order is per user, stored in the user's synced settings record, so moving a shared list changes no one else's order. *Builder's call: settings already sync per user and offline; a new record kind isn't needed.*
- **Default list:** Inbox stays the default, and can't be changed (decided by the author on 2026-12-23, deferring the choice; the options are an open question in [Lists](../../features/organization/lists.md)). As in 1a, the Inbox preset shows it.
- **Colour, icon and title** of a shared list are the same for everyone, and owners and editors can change them.
- All of these are held for Undo, except typing a new title.

### Scenarios and specs

- **Edit a task** and **Search tasks** move to Specified at the start of the plan.
- New acceptance tests, joining `scenario-scope.json`:
  - Edit a task: all but "Implied deadline is shown" (plan 2).
  - Create a task: "Create a task in the selected list", "Open a possible duplicate instead", "Rapid entry", "Close after creating", "Completed tasks are suggested too".
  - Search tasks: all four.
  - Undo: all thirteen. "Undone change never syncs" changes a schedule, which arrives in plan 2, so its example is now moving the task to another list (spec updated). *Builder's call.*
  - Keyboard shortcuts: "Open search", "Typing is not a shortcut", "Open the command palette while typing", "Run a command from the palette", "The palette shows shortcuts", "Jump to a task from the palette", "Recent items when empty". "Change a shortcut" waits for plan 9.
  - Personalization: "Notification duration", "Errors stay until dismissed".
  - Lists: all but deleting and restoring (plan 3) and "Pick between lists with the same title" (plan 4). Lists stays partly built: changing the default list is an open question.
  - Link tasks: "Give a link a reason", "Invalid candidates are shown disabled", "Create and link in one step", and "Private prerequisite on a shared task" if it isn't covered yet. Recurring tasks wait for plan 3.
  - Complete a task: all but "Completing cancels reminders" (plan 6) and "Soft prerequisites give no warning" (plan 4).
  - Next up: "Counts show next-up tasks", if 1a's counts don't already cover it.
- Specs whose every scenario passes are marked Implemented: Create a task, Search tasks, and Undo. Undo's later actions (deleting, tags, roles) come with their own plans' Undo scenarios.

## Left to the builder

- Route shapes, and the exact shape of the held group in the replica and the device store.
- Which Quasar components, spacing and breakpoints, within the wireframes and the screen map.
- The wording of notices, warnings and empty results.
- The curated list of icons and the colour palette.
- Whether the search index is built in a Web Worker or saved between starts, after measuring on the Android emulator.
