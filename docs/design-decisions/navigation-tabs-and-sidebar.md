# Navigation: tabs on phones, a sidebar on wider screens

## Context

Navigation reaches the pages (List, Tree, Graph, Calendar) and presets (Inbox, Today, each list, saved filters) described in [Pages and presets](pages-and-presets.md), plus settings. The thin slice, like #3, uses a hamburger drawer at every size. Nielsen Norman Group found that hidden navigation slows people down a lot on desktop and a little on phones, and that people forget a hidden menu later in a session. Todoist, Linear and Apple's guidelines all use bottom tabs on phones and a sidebar on wider screens. Google's Material 3 alone pushes a narrow icon rail. Findings are in [UI and UX research](../ui-ux-research.md).

## Decision

- **Phones:** a bottom tab bar with at most five tabs, the last being a "Browse" tab that reaches everything else (all presets, saved filters, lists, tags, Trash and settings). The defaults are Today, Inbox, Upcoming, Search and Browse. Adding a task is a floating + button above the tab bar, not a tab, since tabs are for going places.
- **Sidebar order:** Add task and Search; the built-in presets; saved filters; lists; tags; Invitations, Trash and Settings at the bottom. Invitations is always there, with a count while any are pending.
- **Shared with me** is a built-in preset, listed after Inbox in the sidebar and Browse only once something has been shared with the user directly.
- **Notifications:** a bell with an unread count in the header, on phones and wider screens, opens the in-app notification list. Invitations arrive there as notifications, and opening one goes to that invitation on the Invitations page, where it's accepted or declined. The Invitations page is always listed in the sidebar and Browse, so it's never missing when someone says they've sent an invitation.
- **Tablets and desktops:** a persistent sidebar with labels, listing pages, presets and lists. The user can collapse it.
- **The tabs are customizable:** the user can swap them for any preset (e.g. a list), optionally with a fixed page (e.g. Upcoming on Calendar); a page needs a preset to know which tasks to show. They're stored with the other settings (see [Personalization](../features/app/personalization.md)).
- The switch between the two happens at a width breakpoint, not by platform, so a narrow desktop window gets tabs and a tablet gets the sidebar.

## Alternatives considered

- **Material's adaptive rail** (a bottom bar on phones, a narrow icon rail, expandable, on wider screens): Google's own guidance, but no comparable task app uses a rail on desktop, and Quasar's drawer `mini` mode is icon-only without a custom slot.
- **A drawer everywhere,** as in the slice and #3: the least work, but it hides navigation.

## Consequences

- The slice's drawer layout is replaced when the UI is next reworked. Its Invitations page stays.
- Quasar has no bottom-bar component: it's a `QFooter` with `QTabs`, and the tab bar must stay clear of the phone's gesture area and never hide a focused control (see [Accessibility: WCAG 2.2 AA](accessibility-wcag-aa.md)).
- Tab customization adds settings and scenarios to Personalization.
