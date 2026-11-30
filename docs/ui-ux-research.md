# UI and UX research

Notes for designing how TDL App looks and flows, gathered before the work that polishes the thin slice's plain Quasar UI. These are findings, not decisions: each candidate decision at the end is settled with the author and then recorded in `design-decisions/`. Feature behavior stays in `features/`.

**Material isn't the authority.** The author finds Google's design guidance often poor, so Material is one input among several, not a standard to follow. Weigh it against independent research (e.g. Nielsen Norman Group), Apple's Human Interface Guidelines, and what well-regarded task apps actually do.

**Status:** first pass on 2026-11-26, covering capture, navigation, offline status, undo, keyboard use and accessibility. Not yet researched is listed at the end. Many sources are vendor or practitioner blogs; the more authoritative ones are W3C, Google's Android and Open Health Stack guidelines, and web.dev (Google's being authoritative on Google's own conventions, not on good design).

## Findings

### Quick capture

- **One always-available way to add a task, with nothing to fill in first.** Every extra screen before typing makes people skip the app or forget the task. Details (list, dates, tags) are refined later or parsed from the text.
- **Todoist's redesigned Quick Add (June 2026)** opens empty and shows task actions only after typing starts, keeping natural-language parsing.
- **For TDL App:** the [Create a task](features/tasks/create-task.md) and [Natural-language entry](features/tasks/natural-language-entry.md) specs already point this way. The quick-add input should be reachable from every page, and by thumb on a phone.

Sources: [UX Planet: UX wishlist for to-do apps](https://uxplanet.org/my-ux-wishlist-for-to-do-list-apps-d43f737817bd), [Todoist: a cleaner, simpler Quick Add](https://www.todoist.com/fr/help/todoist/product-updates/a-cleaner-simpler-quick-add-june-29-PuIpiLmLh).

### Navigation and layout across screen sizes

Checked on 2026-11-30, separating Google's guidance from independent sources.

- **Independent sources and comparable apps agree:** a few tabs at the bottom on phones, often customizable, and a persistent full sidebar on wide screens. None of them uses a narrow rail on desktop.
  - **Nielsen Norman Group:** hiding navigation behind a hamburger menu hurts discoverability, a lot on desktop (tasks took 31 s with hidden navigation, 26 s visible, 23 s combined) and a little on mobile (26 s against 24 s). People also forget a hidden menu later in a session.
  - **Apple's Human Interface Guidelines:** a tab bar is for navigating, not for actions, with five tabs or fewer. For complex apps, "consider a sidebar or a tab bar that adapts to a sidebar".
  - **Todoist:** a customizable bottom bar on mobile (Inbox, Today, Upcoming, Browse by default, up to 5 tabs), and a sidebar on desktop and web. **Linear:** a customizable bottom toolbar on mobile (2026), and a sidebar on desktop. **TickTick:** an optional bottom tab bar that can be turned off. **Things 3** (not verified): a list-style home screen on iPhone, and a sidebar on iPad and Mac.
- **Google's Material guidance:**
  - There are five window size classes: compact (under 600dp), medium (600–839), expanded (840–1199), large (1200–1599) and extra-large (1600 and up, desktop).
  - Material 3 Expressive deprecates the navigation drawer in favour of an expandable rail. That note is in Material Components for Android, but Google's own Compose sample still shows a permanent drawer on expanded screens.
  - The "flexible" bottom bar is a restyled bottom bar (64dp tall instead of 80dp), which puts the label beside the icon on medium screens. It doesn't replace the bottom bar.
- **Thumb reach and parity:** an app that needs two hands gets opened less. Phone layouts should adapt features for touch, not remove them, which matches the "same features on every platform" rule in [Platforms](features/app/platforms.md).
- **For TDL App:**
  - Quasar's bottom bar is a `QFooter` with `QTabs`. There is no dedicated component; the docs show it as an "iOS-like" example.
  - A drawer's `mini` mode is icon-only, so labels need a custom slot, and it falls back to an overlay drawer below the drawer's breakpoint.
  - The thin slice uses a drawer everywhere.

Sources: [NN/g: hamburger menus](https://www.nngroup.com/articles/hamburger-menus/), [NN/g: mobile navigation patterns](https://www.nngroup.com/articles/mobile-navigation-patterns/), [Apple HIG: tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars), [Todoist: customize the navigation bar](https://www.todoist.com/help/articles/customize-the-todoist-navigation-bar-L4qpkI0xj), [Linear: customize your navigation on mobile](https://linear.app/changelog/2026-01-22-customize-your-navigation-in-linear-mobile), [TickTick: customize the tab bar](https://blog.ticktick.com/2018/10/08/ticktickcustomizetabbar/), [Android: window size classes](https://developer.android.com/develop/ui/compose/layouts/adaptive/use-window-size-classes), [Android: build adaptive navigation](https://developer.android.com/develop/adaptive-apps/guides/build-adaptive-navigation), [Material Components: navigation drawer](https://github.com/material-components/material-components-android/blob/master/docs/components/NavigationDrawer.md), [navigation rail](https://github.com/material-components/material-components-android/blob/master/docs/components/NavigationRail.md), [bottom navigation](https://github.com/material-components/material-components-android/blob/master/docs/components/BottomNavigation.md), [Quasar: drawer mini mode](https://quasar.dev/layout/drawer#mini-mode), [Quasar: header and footer](https://quasar.dev/layout/header-and-footer).

### Design system and Quasar

- **Quasar 2 has no Material 3 support, and none is coming soon.** The issue to adopt it (#11139) has been open since 2021. In May 2025 a maintainer said the team lacks the bandwidth and that Quasar v3 would be the easier route. In March 2026 the lead said v3 is being planned and that the project needs funding; there is no timeline. Releases continue (2.36.0 on 2026-11-26).
- **Material 3 on Quasar:**
  - Google's `@material/material-color-utilities` (Apache-2.0, about 815,000 downloads a week, pre-1.0 and quiet) builds an M3 colour scheme from one colour. Quasar's 8 brand colours can take it through `setCssVar`, but the other M3 roles (surfaces, containers) need our own CSS variables.
  - The only community theme, `@anoyomoose/q2-fresh-paint-md3e`, has one author and about 264 downloads a week, so it fails the adoption bar.
- **A neutral own look on Quasar:** easy at the CSS level. Quasar has about 650 Sass variables (radii, shadows, fonts, toolbar height; shadows can be turned off), and buttons have `flat`, `unelevated`, `outline`, `no-caps` and `:ripple="false"`.
  - Quasar can't set component props globally, so defaults like `flat no-caps` need wrapper components or CSS. Wrappers also hedge against Quasar stalling.
  - Layout behaviour, ripple and focus rings stay Quasar's.
- **No one system fits every platform:** Material, Apple's guidelines and Fluent are each native to one family. A neutral look avoids feeling out of place on desktop and iOS, and doesn't depend on a Material 3 port Quasar hasn't committed to.

Sources: [Quasar #11139: adopt Material Design 3](https://github.com/quasarframework/quasar/issues/11139), [Quasar discussion #18211](https://github.com/quasarframework/quasar/discussions/18211), [Quasar discussion #18269: Fresh Paint](https://github.com/quasarframework/quasar/discussions/18269), [Quasar: colour palette](https://quasar.dev/style/color-palette).

### Offline and sync status

- **Being offline isn't an error.** Don't style connectivity status like a failure. Show it calmly, in plain words rather than jargon such as "app offline".
- **Distinguish offline from failed:** if a sync fails because the device is offline, say offline; if it fails for another reason, say it failed.
- **Status where it matters:** an indicator on the key screens, not progress spinners everywhere. Per-record states (saved on this device, synced, couldn't sync) help when it matters which changes went up.
- **Act locally at once** (optimistic UI), syncing in the background, and never lose what the user wrote: show what couldn't sync instead of dropping it.
- **For TDL App:** the slice's sync status and "couldn't sync" page already follow most of this; review their wording and styling against these points.

Sources: [Google Open Health Stack: offline and sync design guidelines](https://developers.google.com/open-health-stack/design/offline-sync-guideline), [web.dev: offline UX design guidelines](https://web.dev/offline-ux-design-guidelines), [A List Apart: designing offline-first web apps](https://alistapart.com/article/offline-first/), [AppMaster: offline-first sync, conflicts and retries UX](https://appmaster.io/blog/offline-first-background-sync-conflict-retries-ux).

### Undo instead of confirmation

- **For reversible actions, act at once and offer undo** (a toast for about 5 to 7 seconds), rather than asking "Are you sure?". People click through confirmations by habit, so they don't protect much.
- **Keep confirmations for what can't be undone,** or has consequences people may not expect: deleting an account, revoking a device, discarding unsynced changes.
- **Optimistic changes need a way back:** if the server later refuses a change, the UI must show it rather than silently reverting.
- **For TDL App:** [Undo](features/tasks/undo.md) and [Delete a task](features/tasks/delete-task.md) cover the behavior. The logout dialog's "discard unsynced changes" is a correct use of a confirmation.

Sources: [Andy Matuschak: prefer undo to confirmation steps](https://notes.andymatuschak.org/zXH4ASvHNz488hCNgrBjQJK), [Smashing Magazine: managing dangerous actions](https://smashingmagazine.com/2024/09/how-manage-dangerous-actions-user-interfaces), [elementary HIG: always provide an undo](https://docs.elementary.io/hig/user-workflow/always-provide-an-undo).

### Keyboard use and the command palette

- **One shortcut opens a command palette from anywhere** (usually Ctrl or Cmd+K). When empty it shows recent items; it puts the best match first, acts on the current context (e.g. "Add task" on a list adds to that list), and shows each command's own shortcut so people learn them.
- **Mnemonic shortcuts** (Linear: S for status, P for priority; "G then …" to go somewhere) and a searchable cheat sheet on `?`.
- **For TDL App:** [Keyboard shortcuts](features/app/keyboard-shortcuts.md) is the spec to check these against.

Sources: [Superhuman: how to build a remarkable command palette](https://blog.superhuman.com/how-to-build-a-remarkable-command-palette/), [Retool: designing the command palette](https://retool.com/blog/designing-the-command-palette), [Knock: how to design great keyboard shortcuts](https://knock.app/blog/how-to-design-great-keyboard-shortcuts), [Linear: keyboard-first features](https://linear.app/features/level-up).

### Accessibility (WCAG 2.2)

WCAG 2.2 (a W3C Recommendation since October 2023) is the current web accessibility standard; level AA is the usual target. The criteria most relevant here:

- **Target size (2.5.8, AA):** pointer targets at least 24×24 CSS pixels, or spaced so they don't overlap; 44×44 (the AAA level) is better on touch screens.
- **Focus (2.4.7, 2.4.11):** a visible focus indicator, and a focused control never hidden entirely by sticky headers, footers or bars.
- **Dragging (2.5.7, AA):** anything done by dragging (reordering, the board and graph views, scheduling) also has a single-tap or button alternative.
- **Keyboard (2.1.1, 2.1.2):** every control reachable with Tab and Shift+Tab, with no traps.
- **For TDL App:** no spec or decision covers accessibility yet. Quasar's components handle much of it, but custom views (graph, board, calendar) and the mobile bottom bar need checking. Automated checks (e.g. axe in the Playwright tests) catch part of it.

Sources: [W3C: what's new in WCAG 2.2](https://w3.org/WAI/standards-guidelines/wcag/new-in-22/), [WebAIM: WCAG 2.2 checklist](https://webaim.org/standards/wcag/wcag22), [Deque: WCAG 2.2 for native mobile](https://www.deque.com/blog/what-wcag-2-2-means-for-native-mobile-accessibility/).

## Candidate decisions

Settled on 2026-11-30: [Accessibility: WCAG 2.2 AA](design-decisions/accessibility-wcag-aa.md), [Undo over confirmation](design-decisions/undo-over-confirmation.md), a command palette in v1 (in [Keyboard shortcuts](features/app/keyboard-shortcuts.md)), [Navigation: tabs on phones, a sidebar on wider screens](design-decisions/navigation-tabs-and-sidebar.md), and [Visual style](design-decisions/visual-style.md) (Quasar's default until the flows are settled, then an own style).

Still open: the default phone tabs, decided with the flows; and the visual direction (colour, type, density, shape), chosen by iterating on mock-ups once the UX and features are settled.

## Not yet researched

- How Things 3, TickTick, OmniFocus and current Todoist handle capture, lists and review (this pass found little on Things 3).
- Nielsen Norman Group's research on these topics, as a more authoritative source than vendor blogs.
- Visual design: typography, colour, dark mode, density, motion.
- Mobile gestures (swipe to complete or schedule), and how they meet the dragging criterion.
- Empty states and first use, onboarding.
- Graph and dependency views: how other tools show prerequisites and "next up".
- Notifications and reminders UX.
