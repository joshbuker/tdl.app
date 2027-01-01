# Screen map: every v1 screen and how you move between them

Date: 2026-12-15. Built up in brainstorming sessions from 2026-11-30 to 2026-12-15. Approved by the user on 2026-12-15.

## Intent

The thin slice proved sync, auth and sharing end to end with deliberately plain screens. Before more features are built, this document maps every v1 screen, what is on it and how you get from one to another. It covers desktop and tablet, and phones, side by side, so nothing is designed for one and forgotten on the other. It is the shared picture for building the UI. The behaviour itself stays in the specs in `docs/features/`, which this document links to rather than repeats.

It follows the user's day: **capture** (get a task in fast), **organise** (lists, tags, presets, sharing), **plan** (dates, dependencies, calendar, tree, graph), **do** (Today, completing, undo) and **review** (done tasks, history, notifications, Trash).

## Goals

- Every v1 screen and dialog named, with its main controls, on desktop and on phones (with the on-screen keyboard wherever there's typing).
- How you move between screens: navigation, links between dialogs, Back, and deep links.
- One consistent set of patterns: dialogs over the current page, sheets from the bottom on phones, the page switcher, quick filters, and Undo instead of confirmation.

## Non-goals

- **The visual style.** Until the UX and features are settled, the look is Quasar's, lightly tuned toward the wireframes ([Visual style](../../design-decisions/visual-style.md)). Wireframes show layout; screens follow it.
- **v2 screens:** Focus, Board, Triage review, Statuses, voice capture, outline sharing and the other v2 specs are left out.
- **Exact keyboard shortcuts:** settled with [Keyboard shortcuts](../../features/app/keyboard-shortcuts.md).
- **Build order.** This is a map to build towards, not a plan. Which features and screens come first is the next decision (see `docs/open-items.md`). Most screens rest on features the slice hasn't built (dates, tags, comments, notifications, Trash and more), and each comes with its own record types, sync operations and domain logic. Until a feature is built, its controls are left out of these screens.
- **Firming up specs.** Most v1 specs are still Proposed. As each feature is picked up, its spec is reviewed and moved to Specified before its acceptance tests are written, following the project's workflow.

## Anti-goals

- A phone layout that's the desktop squeezed down: phones get their own layout for each screen (tabs, full-screen dialogs, sheets in thumb reach).
- Navigation hidden behind a hamburger menu, as in the slice and #3 ([Navigation](../../design-decisions/navigation-tabs-and-sidebar.md)).
- Confirmation dialogs for everyday actions: they offer Undo instead, holding the change until the notice is gone ([Undo over confirmation](../../design-decisions/undo-over-confirmation.md)). That covers changes to lists, tags and sharing too, such as removing a collaborator. Irreversible actions, such as permanent deletion, ask first.
- Revealing anything about tasks a person can't see, anywhere in the UI ([Visibility-scoped graph](../../design-decisions/visibility-scoped-graph.md)).

## Constraints

- Vue and Quasar ([Vue and Quasar](../../design-decisions/vue-and-quasar.md)); the same UI runs in the browser, Electron and Capacitor.
- WCAG 2.2 AA ([Accessibility](../../design-decisions/accessibility-wcag-aa.md)): targets at least 24 px, a non-dragging way to do anything done by dragging, and the phone tab bar never hiding a focused control.
- Translations from day one ([Translations](../../design-decisions/translations-from-day-one.md)): no text baked into layouts.
- Offline first ([Offline first](../../design-decisions/offline-first.md)): every screen works on local data, and changes the server refuses go to "couldn't sync".
- Business logic stays in framework-independent modules, not in components ([Test-driven development](../../design-decisions/test-driven-development.md)).

## Approaches

Each screen's shape was chosen from two or three options. The main ones:

| Choice | Picked | Considered |
| --- | --- | --- |
| Navigation | Bottom tabs on phones, a sidebar on wider screens, switched by width | A drawer everywhere (slice, #3); Material's icon rail |
| What a page shows | Pages (how) and presets (which) independent, both first class ([Pages and presets](../../design-decisions/pages-and-presets.md)) | A page per purpose (#1's date columns, #3's Agenda) |
| Task detail | A dialog over the current page, Todoist-style layout (B1), full screen on phones | A separate page; a side panel |
| Creating a task | One create dialog for quick jots and detailed entry, as in Todoist | Separate quick and full forms |
| Search and commands | One box (`/`, Ctrl+K, the phone's Search tab) | Separate search page and command palette |
| Settings | Its own page with categories | A dialog over the page (Todoist); one long page (#3) |
| Device overrides | An Account / This device switch at the top of Settings | A marker and menu on each setting; a separate "This device" category |
| Server admin | An admin-only group inside Settings, for now | Its own Admin page |
| Sharing | A dialog, like Google Drive | A side panel |
| Invitations | Notifications in the bell, opening the Invitations page | Accept and Decline inside the bell only; a page only |

## The app shell

Wireframe: [navigation](wireframes/2026-12-14-navigation-v2.html).

**Desktop and tablet** (wider than the breakpoint, whatever the device):

- **Sidebar,** collapsible: + Add task and Search at the top; built-in presets (Inbox, Today, Upcoming, Shared with me, All tasks); saved filters with +; lists with +; tags; Invitations (with a count while any are pending), Trash and Settings at the bottom. Counts beside presets and lists. A dot marks a preset that differs from its defaults.
- **Header** of every page: the preset's name, the page switcher (List, Calendar, Tree, Graph), Sort, ⋯, and the notification bell with an unread count. Page-specific controls sit here too (the tree's Reverse, and the graph's Clusters | Steps toggle and drag mode). It keeps to one line: as the window narrows beside the sidebar, Share, Reverse and Sort move into ⋯, then the page switcher becomes "List ▾", and a long name is cut short.
- **Quick filters** under the header: list, deadline, priority and next up in one tap, "+ Filter" for the rest, and "Changed · Reset" whenever the preset differs from its defaults.

**Phones** (narrower than the breakpoint):

- **Tab bar:** Today, Inbox, Upcoming, Search, Browse by default. All but Browse can be swapped in Settings for any preset, optionally with a fixed page (e.g. Upcoming on Calendar). A floating + above the tab bar opens the create dialog.
- **Header:** the preset's name, "List ▾" opening the page switcher as a sheet from the bottom, ⋯, and the bell.
- **Quick filters** scroll sideways under the header; once one is on, Reset comes first in the row and the tab shows a dot.
- **Browse** is the sidebar as a page: presets not already tabs, saved filters, lists, tags, Invitations, Trash, Settings and Edit tabs.

**Home** is Today on the List page. Today hides blocked tasks, so it shows what's next up.

**Dialogs** open over the page you're on and return you to it as it was. On phones they fill the screen, and pickers open as sheets from the bottom. The phone's back gesture works like Back or Close.

**Notices** (Undo and errors) appear at the bottom for the notification duration; errors stay until dismissed ([Personalization](../../features/app/personalization.md)).

## Capture

- **Create dialog** ([Create a task](../../features/tasks/create-task.md)). Wireframes: [desktop](wireframes/2026-12-14-create-dialog-v2.html), [phone](wireframes/2026-12-14-create-dialog-phone-v3.html). Opens from + Add task, the phone's +, its shortcut, "Add task …" in search, and "+ Add subtask / prerequisite / postrequisite" in task detail (already linked). One box: the title in a larger font, a line, then the description. Chips for list, dates, tags and more appear once you type, with words recognised by natural-language entry coloured. Possible duplicates show as a list of matches. Enter adds; the dialog stays open for the next task by default.
  - Phone: a sheet docked above the keyboard; a ⋯ menu, the main fields scrolling sideways, and an up-arrow save; at most three matches float in the dimmed space above.
- **Quick add from outside the app** ([Quick add](../../features/tasks/quick-add.md)): the same create dialog, alone in a small window. Desktop: a system-wide shortcut (to check under Wayland). Android: a quick settings tile, an "Add task" app-icon shortcut, a one-button widget, and Share to TDL App. Saves to the Inbox and returns you where you were.

## Organise

- **Lists and tags** each have a built-in preset, reached from the sidebar or Browse. Creating, renaming, colouring and deleting lists, and managing tags, happen from + beside their heading and each one's ⋮ menu ([Lists](../../features/organization/lists.md), [Tags](../../features/organization/tags.md)).
- **Presets and saved filters** ([Filtering and sorting](../../features/views/filtering-and-sorting.md)): each preset remembers its page, sorts, added filters and graph layout. Any changed preset can be saved as a named filter.
- **Share dialog** ([Sharing](../../features/app/sharing.md)). Wireframe: [share dialog](wireframes/2026-12-15-share-dialog.html). Opens from Share in a list's header and in task detail's header, and from their ⋮ menus. Full screen on phones. Two tabs:
  - **People:** a username box (suggesting people you already share with) with a role and Invite; everyone with access, each with a role menu (Editor, Commenter, Viewer, "Make owner…" for lists, Remove); pending invitations marked "Invited, waiting to accept"; on lists, the invite link with its role, Copy link and Turn off, and the "Editors can share single tasks" switch. On a single task, people with access through its list are listed read-only, with a link to the list's sharing, and inviting someone who can't see an open prerequisite offers to share it too. Sharing also asks which tags to share.
  - **Activity:** who was invited, joined, left, was removed or changed role, and when.
  - Collaborators see it read-only, with Leave at the bottom. An unknown username says "No account with that username".
- **Shared with me** is a built-in preset, always shown.
- **Invitations page:** each pending invitation says who sent it, the list or task, and the role, with Accept and Decline. Opening an invitation's notification goes here, with that invitation highlighted. With none pending, it says so: "No invitations. When someone shares a list or task with you, it shows up here."

## Plan

- **Task detail** ([Edit a task](../../features/tasks/edit-task.md)). Wireframes: [desktop](wireframes/2026-12-14-task-detail-b1-v4.html), [phone](wireframes/2026-12-14-task-detail-phone.html). A dialog over the page. On the left: title, notes, subtasks, Prerequisites and Postrequisites, then comments and activity. On the right: attributes (list, dates, priority, tags, assignee). Header: Share, Copy link, Show in graph, ⋯ (Delete and the rest). Choosing a linked task opens it in place, and Back returns along the path. Each linked task has a ⋮ with Open and Unlink. A blocked task shows "1 open prerequisite".
  - Phone: full screen; attributes as wrapping chips with "+ Add"; pickers in sheets; the comment box pinned to the bottom.
- **Calendar** ([Calendar view](../../features/views/calendar-view.md)): Day, Week, Month and a rolling Schedule (dates from today forward, overdue tasks under "Earlier"), like Google Calendar adapted for tasks. Untimed tasks go in the all-day row, or first under each date. Checkboxes complete tasks; dragging onto a time schedules them, with a non-dragging alternative. The layout decides the dates; the preset decides everything else.
- **Tree** ([Tree view](../../features/views/tree-view.md)). Wireframes: [tree](wireframes/2026-12-14-tree-quasar.html), [rows](wireframes/2026-12-31-tree-and-list-rows.html). Quasar's tree: fold arrow, small checkbox, title, dates, elbow lines, sideways scrolling. Reverse, in the header (⋯ on phones), starts from the final goals. Tasks outside the preset that connect matching ones are dimmed. Repeated tasks say where else they appear. Rows have the same menu as on List.
- **Graph** ([Graph view](../../features/views/graph-view.md)). Wireframe: [graph layouts](wireframes/2026-12-14-graph-layouts.html). Clusters | Steps toggle and a drag mode (Add postrequisite by default, Add prerequisite, and Move on phones) in the header. On desktop, dragging a node's body moves it and dragging its handle or Shift-dragging links it. On phones a plain drag pans and a long press starts what the mode says.

## Do

- **List page** ([List view](../../features/views/list-view.md)): rows with a checkbox, title, notes marker, list and tags, schedule and deadline, and how many tasks it blocks. Completing works from the row, and its menu (⋮, or a long press on phones) opens, skips or deletes the task.
- **Completing and Undo** ([Complete a task](../../features/tasks/complete-task.md), [Undo](../../features/tasks/undo.md)): every change to a task shows a notice with Undo.
- **Search and commands** ([Search tasks](../../features/tasks/search-tasks.md), [Keyboard shortcuts](../../features/app/keyboard-shortcuts.md)). Wireframe: [search and commands](wireframes/2026-12-14-search-and-commands.html). `/` or Ctrl+K on desktop, a centred box: recent tasks and commands until you type, then tasks, lists, commands, and "Add task …" last. On phones the Search tab, full screen with the keyboard up; commands only when they match.

## Review

- **Completed tasks:** shown or hidden per page (and the "Include done" box in search).
- **History:** a task's activity in task detail ([Task history](../../features/tasks/task-history.md)).
- **Notifications** ([Notifications](../../features/app/notifications.md)): the bell opens the list, newest first, with "Mark all read"; full screen on phones. Opening one opens its task or invitation and marks it read.
- **Trash** ([Delete a task](../../features/tasks/delete-task.md)). Wireframe: [Trash](wireframes/2026-12-15-trash.html). Newest first, grouped Today, This week, Earlier. Each row: title, list, who trashed it, days left (amber in the last week), Restore, and ⋮ (Open, Delete permanently). A trashed list is one expandable row; its tasks say restoring one brings the list back. Items you can see but not restore are dimmed. Select several (checkboxes; long press on phones) to restore or delete them together. Empty Trash in the header (⋮ on phones) confirms how many of your own items it removes. Opening a trashed task shows it read-only with "In the Trash · N days left · Restore".

## Settings

Wireframe: [Account / This device switch](wireframes/2026-12-15-settings-device-switch.html) (the switch and indicators were agreed; not the look).

- **A page** from the sidebar and Browse. Desktop: categories on the left, the chosen one on the right. Phone: the category list, then tap into one. Changes save as you make them.
- **Account | This device** switch at the top, opening on Account each time. Account edits what every device follows, and notes any setting this device overrides. This device marks itself clearly (naming the device), and each setting shows "Same as account" or its own value with the account's beneath and "Use account".
- **Categories:**
  - **Account:** username, email, password, two-step login, logged-in devices (from the slice's Devices page), delete account.
  - **Language and region:** language, time zone, 12- or 24-hour time.
  - **Appearance:** theme, text size, background, how long notices stay, sounds.
  - **Navigation:** pages shown, what the app opens on, phone tabs.
  - **Notifications:** each kind, for push and the in-app list.
  - **Tasks:** keep the create dialog open, default reminder, expanding repeated tasks in Tree.
  - **Keyboard shortcuts.**
  - **Integrations:** API tokens, the MCP server.
  - **Import and export.**
  - **Server:** which server you're on, and a link to billing on its website.
  - **Administration** (admins only): accounts, sign-up and invites, billing and trials, limits and push, admin log ([Admin](../../features/account/admin.md)).

## Empty states

Every page says when it's empty, so empty never looks broken. Wireframe: [empty states](wireframes/2026-12-15-empty-states.html). Three kinds:

- **Nothing there:** says what belongs here and offers the next step (e.g. "Your Inbox is empty. New tasks land here until you sort them into lists", with + Add task; Trash: "Nothing in the Trash. Deleted items stay here for 30 days").
- **Filters hide everything:** says how many tasks are hidden, with Reset filters.
- **Nothing for this page to draw:** a dismissible hint over the page while its tasks are there but it has nothing to show, e.g. on Tree when no tasks are linked ("Link tasks in a task's detail, and they branch here"), on Graph likewise ("Drag from a task's handle onto another", or long-press on phones), and on Calendar when nothing is scheduled in the range shown. It goes once there's something to show, or when dismissed (remembered per device).

## Moving between screens

| From | To | How |
| --- | --- | --- |
| Anywhere | Any preset | Sidebar, phone tab, Browse, or search |
| Any page | Another page, same preset | Page switcher in the header |
| Any page or search result | Task detail | Click or tap a task |
| Task detail | A linked task | Choose it; Back returns along the path |
| Task detail | Graph | Show in graph |
| Task detail, list | Share dialog | Share button or ⋮ |
| Anywhere | Create dialog | + Add task, phone +, shortcut, "Add task …" in search |
| Bell | Task detail or Invitations page | Open a notification |
| A copied link | The task, opened over its default page | Deep links ([Deep links](../../features/app/deep-links.md)) |

## Left to the builder

- Exact breakpoints, spacing and Quasar components, within the constraints above.
- The wording of each page's empty states, within the three kinds above.
- How the slice's existing screens (login, sign-up, couldn't sync, couldn't start, devices, invitations) are restyled into this shell.
