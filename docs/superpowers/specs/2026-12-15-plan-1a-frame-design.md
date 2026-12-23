# Plan 1a: the frame

Date: 2026-12-15. Approved by the user on 2026-12-15.

## Intent

Plan 1a is the first plan after the thin slice ([v1 build order](2026-12-15-v1-build-order-design.md)). It replaces the slice's hamburger drawer with the whole app shell from the [screen map](2026-12-15-screen-map-design.md), so every later plan fills in a frame that already exists instead of rearranging it ([Build v1 feature by feature](../../design-decisions/build-v1-feature-by-feature.md)). It also adds the two pieces of plumbing that everything after it needs: settings that follow the user across devices, and other people's names.

The author switches from Todoist only once all of v1 is built, so 1a is judged by whether it is a sound frame to build on, not whether it is usable day to day. Many settings won't do anything visible until later plans; that's expected (decided 2026-12-15).

## Goals

- The shell from the screen map on every platform (web, Electron, Android): sidebar on wide screens, tab bar with Browse on narrow ones, the header with the page switcher and bell, and the floating + on phones.
- Every entry point from the screen map is present. Anything not built yet is a placeholder, declared in one place so it can be listed.
- The built-in presets work: Inbox, Shared with me, All tasks, and one per list. Each remembers its page. Today and Upcoming are placeholders until plan 2 builds dates, and until then the app opens on Inbox (decided 2026-12-15: always-empty presets would pretend to work).
- The page switcher works, with List as the only real page; Tree, Graph and Calendar are placeholders until plan 5.
- The Settings page with its categories, the Account | This device switch, and every setting in [Personalization](../../features/app/personalization.md) working: navigation (pages shown, what the app opens on, phone tabs, reset), theme, text size, 12- or 24-hour time (under Language and region, as in the screen map), background, notice duration and sounds. Time format and notice duration are stored and shown in 1a, but nothing uses them until times arrive in plan 2 and notices in plan 1b.
- What the app opens on: a preset, optionally fixed to a page, chosen like a phone tab (decided 2026-12-15, replacing a single default page; see Personalization). Hiding a page falls back to List, which can't be hidden.
- Settings sync across the user's devices, offline included; each device can override any setting.
- Other people are shown by name ("Alice Smith (@alice)", or "Alice Smith" where space is short) wherever the slice says "Someone else" (see [Sharing](../../features/app/sharing.md)).
- Empty states of two of the screen map's three kinds: nothing there, and filters hiding everything. The third moves to plan 5 (see Empty states below).

## Non-goals

- Anything in plan 1b: task detail as a dialog, the new create dialog, search and the command palette, Undo, and the slice leftovers (list colour, icon and order, link reasons, creating and linking in one step, completing with prerequisites). Their entry points are placeholders in 1a, or keep the slice's current behaviour where one exists.
- Quick filters, sorts, saved filters and "Changed · Reset" beyond what a remembered page needs (plan 4).
- Tags and tag presets (plan 4), dates (plan 2), notifications in the bell (plan 6).
- A visual style of TDL App's own: until the UX and features are settled, the look is Quasar's, lightly tuned toward the wireframes ([Visual style](../../design-decisions/visual-style.md)).

## Anti-goals

- A placeholder that looks broken, or that pretends to work. Each one says plainly that it isn't built yet.
- Placeholders scattered through components with no list of them.
- Settings logic in Vue components. Resolving a setting (device override, then account, then default) is framework-independent and unit tested.
- A screen that works on desktop and is squeezed onto phones.

## Constraints

- From the screen map: Vue and Quasar, WCAG 2.2 AA, translations from day one, offline first, business logic out of components.
- The protocol changes freely until v1 (build order): adding a record kind needs no version bump or migration, and development databases are reset.
- Navigation switches by width, not platform ([Navigation](../../design-decisions/navigation-tabs-and-sidebar.md)).
- Electron tests and demos never open windows on the user's screen (see [Building the apps](../../building-the-apps.md)).

## Approaches

**Splitting plan 1.** As one plan it was about twice a slice plan. Chosen by the user on 2026-12-15: two plans, 1a (this frame) then 1b (the dialogs). Considered: one plan, with fewer reviews but a long stretch before the next merge.

**Synced settings.** Chosen by the user on 2026-12-15: settings are a synced record attached to the user, one per account, with each setting a separate field, and device overrides kept on the device beside it. Considered:

- **A settings endpoint on the server, cached on the device:** simpler on the server, but changing a setting offline needs its own retry queue, and other devices see a change only when they next ask.

**Names.** Chosen by the user on 2026-12-15: an endpoint the device asks for names of user IDs it doesn't know, caching the answers for offline use. Considered:

- **Names through sync,** as a server-written "person" record: names would update live, but it adds another kind of record and rules for who receives it, for data that rarely changes and can't be changed until plan 8.

## Design

### Settings

- **A fifth record kind, `settings`,** beside list, task, link and grant. Each user has exactly one, whose ID is the user's own ID, so two devices never create two. There's no create operation: the first content operation on it brings it into being.
- **Each setting is one field,** set by an ordinary content operation, so two devices changing different settings never clash, and for the same setting the newest change wins, as with task fields.
- **Only its user** can read or change it: the server rejects operations on another user's settings record as `not-found`, and its audience is that user alone. Values are checked with shared field validators, as task fields are ([Strict validation](../../design-decisions/strict-validation.md)).
- **Device overrides** sit in the device's local key-value store, unsynced. They are lost on logout or reinstall, which fits "this device only".
- **Resolving a setting** on a device: its override if there is one, else the account's value, else the default. This lives in a framework-independent module with unit tests.
- **A change made outside Settings** (switching a preset's page, showing or hiding completed and blocked tasks) writes where the value comes from: this device's override if it has one for that field, else the account (a rule in Personalization). What Reset navigation does to this device's overrides is an open question in Personalization.
- **The Settings page** follows the screen map: categories (Account, Language and region, Appearance, Navigation, Notifications, Tasks, Keyboard shortcuts, Integrations, Import and export, Server; Administration only for admins). Rows from Personalization work; every other row is a placeholder, except those the slice already has (the Devices page moves under Account).
- **Background** (decided 2026-12-15): a few built-in colours, plus the author's own photo from #3 (`historical-versions/web.tdl.app/src/assets/background.jpg`, taken by the author, who holds full rights). Copy it into the app, resized for the screen and recompressed (the original is 3840×2880, 1.7 MB), with its metadata stripped. Uploading your own picture is not in v1 for now. Backgrounds show in the dark theme only, as in #3, whose content always sat on a dark card: in the light theme the page keeps its plain background, and the setting says it shows in the dark theme. Over the photo, the content gets a nearly opaque dark surface so text keeps WCAG AA contrast.
- **Sounds** (decided 2026-12-15): #3's `task_checked.wav` and `task_unchecked.wav` (`historical-versions/web.tdl.app/src/assets/`), recorded and edited by the author, who holds full rights. Copy them into the app, converted to a smaller format if that keeps them clear.
- **The Account | This device switch** opens on Account every time. In This device mode the page is clearly marked and names the device; each setting shows "Same as account" or its own value with the account's beneath and "Use account". Wireframe: [settings device switch](wireframes/2026-12-15-settings-device-switch.html) (the switch and indicators were agreed, not the look).

### Presets and pages

- **Presets** as in [Filtering and sorting](../../features/views/filtering-and-sorting.md): Inbox (the default list), Shared with me, All tasks, and one per list. The filter logic is domain code, shared by every page. Today and Upcoming are placeholders in the sidebar and the default phone tabs; plan 2 writes their date filters, replaces them, and makes Today the start again.
- **Each preset remembers its page** in the synced settings. Sorts and added filters join it in plan 4.
- **The page switcher** offers List, Calendar, Tree and Graph. List is the slice's list page in the new frame; the others are placeholder pages. As in the [navigation wireframe](wireframes/2026-12-14-navigation-v2.html), it's a row of joined buttons right after the preset's name, in a header that sits above the content only (the sidebar runs the full height); on phones it's "List ▾" opening a sheet. The header keeps to one line. As it runs short of room beside the sidebar, it gives way in steps: below Quasar's `md` breakpoint (1024 px), Share, Sort and the sync status show as icons with tooltips; below about 840 px, Share and Sort move into ⋯; below about 760 px, the switcher becomes "List ▾" opening a menu (decided 2026-12-22). A long name is cut short with an ellipsis. Below Quasar's `md` breakpoint (1024 px), Settings lists its categories before the one chosen, as on phones.
- **Phone tabs** can be any preset, optionally fixed to a page; Browse is always last.
- **Show or hide completed and blocked tasks** (from Filtering and sorting's rules) are built in 1a, per preset and remembered with it, so the "filters hide everything" empty state has something real to report. *Builder's call, 2026-12-15.*
- **The list chip** on tasks spanning several lists shows the list's name, with one default icon until list icons arrive in 1b. *Builder's call.*

### Names

- A server endpoint returns the username, given name and family name for a set of user IDs. It answers only for people the caller shares something with, or who appear in a grant the caller can see; anyone else is left out of the reply, revealing nothing.
- The device asks whenever a sync brings in a user ID it has no name for (e.g. a new grant), and caches the answers on the device, so names work offline.
- Display: full name with the username beside it where there's room, full name alone where there isn't.

### Placeholders

- One registry lists every placeholder: what it stands for, and which plan replaces it. A test can list them, and a v1 release has none left.
- A placeholder is visible where the real thing will be (quick filters, for example, are the wireframe's row of chips under the header of every preset's page, each opening the same placeholder). Used, it says it isn't built yet (e.g. Trash opens a "Not built yet" page; a placeholder setting row is shown disabled with that note).

### Empty states

Two of the three kinds from the screen map: nothing there (what belongs here, and the next step), and filters hiding everything (how many are hidden, with a reset). The third, nothing for the page to draw (a dismissible hint, remembered per device), moves to plan 5: no page in 1a draws a tree, graph or calendar, so building it now would leave code nothing uses (see [Lessons from previous attempts](../../lessons-from-previous-attempts.md)). Wireframe: [empty states](wireframes/2026-12-15-empty-states.html).

## Scenarios and specs

- Personalization's and Filtering and sorting's 1a scenarios get acceptance tests here, and join `scenario-scope.json`. Scenarios that need later features stay out of scope until those plans (e.g. "24-hour time" needs a scheduled time, plan 2; "Notification duration" needs the Undo notice, and "Errors stay until dismissed" needs notices, both plan 1b).
- Personalization moves to Specified now, and to Implemented once its last scenario passes. Filtering and sorting stays partly built until plan 4.

## Left to the builder

- The exact names of the settings fields and their value formats, and the endpoint's route and shape.
- Breakpoints, spacing and which Quasar components, within the screen map.
- The wording of placeholders and empty states.
- How the slice's existing screens (login, sign-up, couldn't sync, couldn't start, devices, invitations) fit into the new frame.
