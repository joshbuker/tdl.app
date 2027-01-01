# Personalization

Status: Specified
Release: v1
Related: [Navigation: tabs on phones, a sidebar on wider screens](../../design-decisions/navigation-tabs-and-sidebar.md), [Pages and presets](../../design-decisions/pages-and-presets.md)

## Summary

Display preferences: which pages appear in navigation, which tabs the phone's tab bar shows, what the app opens on, theme, text size, time format, first day of the week, background, notification duration, and sounds.

## Design intent

From #3, where each of these was a setting. #3 also played a sound when checking or unchecking a task. Its notification durations were Fast, Med and Slow (1.5, 3 and 4.5 seconds), defaulting to Slow so there is time to tap Undo. #3 applied the duration to error notices too.

## Rules

- Settings are stored on the account, so they follow the user across devices. Any setting can be overridden on a single device (e.g. opening on a different preset on a phone), except the time zone, which all devices share so they agree on what "today" is (see [Time zone](../account/time-zone.md)).
- Each device also records in its user's settings what it is (e.g. Firefox on Linux), so the user's own [task history](../tasks/task-history.md) can name it. Only that user receives it, and it isn't a preference: Settings doesn't offer it, and it can't be overridden.
- Settings has an Account and a This device mode. Account mode, the default each time Settings opens, edits the account's values and notes any setting this device overrides. This device mode marks itself clearly, and shows for each setting whether it follows the account or its own value, with a way to go back to the account's.
- A change made outside Settings (switching a preset's page, changing its quick filters or sorts, showing or hiding completed or later tasks, or resetting it) changes the value where it comes from: this device's own value if it has one, otherwise the account's. Saved presets themselves (their names, order and what was saved) are always the account's.
- The user chooses what the app opens on: a preset, and optionally a fixed page for it. Without a fixed page, it opens on the page last used with that preset. The default is Today. Decided 2026-12-15, replacing a single default page, since each preset remembers its own page.
- Fixed pages, for what the app opens on and for phone tabs, are chosen from the pages shown in navigation.
- Hiding a page removes it from the page switcher. A preset, tab or start that used it falls back to List. List can't be hidden.
- Navigation can be reset to the default set of pages.
- On phones, the user chooses up to four tabs for the bottom tab bar from the presets (including lists, tags and saved filters) and Search. A preset tab can also fix the page it opens on (e.g. Upcoming on Calendar); otherwise it opens on the preset's remembered page. The default tabs are Today, Inbox, Upcoming and Search. The last tab is always Browse, which reaches everything else. The tabs can be reset to the defaults.
- The sidebar and the tab bar mark the open preset, on whichever of its pages it is. Of two tabs for one preset, the one for the open page is marked, or else the first.
- Keyboard shortcuts can be changed (see [Keyboard shortcuts](keyboard-shortcuts.md)).
- The user can choose a background: one of a few built-in colours, or a built-in photo (the author's own, from #3). Backgrounds show in the dark theme only; in the light theme the page keeps its plain background. Content sits on a nearly opaque panel so it stays readable, so the photo shows only as a faint tint around and through it, as in #3 (kept 2026-12-22).
- The theme is light, dark, or follows the device's setting. Following the device is the default.
- Text size follows the device's setting, and can be scaled further in the app.
- Times are shown in 12-hour or 24-hour format. The default comes from the user's language and region.
- Weeks start on the usual day for the user's language and region (e.g. Monday in most of Europe, Sunday in the US), in date pickers, Upcoming and the calendar. A "First day of the week" setting under Language and region changes it.
- The user can choose how long in-app notices stay on screen: Slow, Medium or Fast. The default is Slow.
- Error notices ignore the notification duration and stay on screen until the user dismisses them.
- "Show changes" decides whether a task's Activity shows its [history](../tasks/task-history.md). It is off by default, follows the user across devices like other settings, and is changed with the checkbox in Activity's heading, not on the Settings page.
- A sound plays when a task is checked or unchecked, offline too: the app loads its sounds as it starts. Sounds can be turned off.
- A task listed in several places in [Tree](../views/tree-view.md) expands in each separately, unless "Expand repeated tasks everywhere", under Tasks, is turned on. It is off by default.
- Recognizing dates, lists and tags typed in titles can be turned off (see [Natural-language entry](../tasks/natural-language-entry.md)). It is on by default.

## Scenarios

### Settings follow the user

- Given "alice" sets the app to open on her list "Home" on her laptop
- When she logs in on her phone
- Then the app opens on "Home"

### Override on one device

- Given "alice"'s app opens on her list "Home"
- When she sets it to open on Inbox on her phone only
- Then her phone opens on Inbox
- And her laptop still opens on "Home"

### Open on the last page used

- Given "alice"'s app opens on Upcoming, with no fixed page
- And she last used Upcoming on Calendar
- When she opens the app
- Then it shows Upcoming on Calendar

### Open on a fixed page

- Given "alice"'s app opens on Upcoming, fixed to List
- And she last used Upcoming on Calendar
- When she opens the app
- Then it shows Upcoming on List

### Fixed page must be shown

- Given Calendar is hidden in "alice"'s navigation
- When she chooses a fixed page for what the app opens on, or for a tab
- Then Calendar is not offered

### Hidden page falls back to List

- Given "alice"'s tab "Upcoming" is fixed to Calendar
- When she hides Calendar in navigation
- Then the tab opens Upcoming on List

### List can't be hidden

- When "alice" chooses which pages navigation shows
- Then List can't be hidden

### Reset navigation

- Given "alice" has hidden Graph from navigation
- When she resets navigation
- Then the default set of pages is shown, including Graph

### Notification duration

- Given "alice" set the notification duration to Fast
- When she completes a task
- Then the Undo notice stays on screen for the Fast duration

### Errors stay until dismissed

- Given "alice" set the notification duration to Fast
- When an error notice is shown
- Then it stays on screen until she dismisses it

### Theme follows the device

- Given "alice" hasn't chosen a theme, and her phone is set to dark mode
- Then the app is dark on her phone

### 24-hour time

- Given "alice" chose 24-hour time
- Then a task scheduled for 3pm shows 15:00

### Sounds play offline

- Given "alice" opened the app and hasn't completed a task since
- And she is offline
- When she completes a task
- Then its sound plays

### Turn off sounds

- Given "alice" turned sounds off
- When she completes a task
- Then no sound plays

### Choose a phone tab

- Given "alice" has a list "Home"
- When she replaces the Upcoming tab with "Home"
- Then her phone's tab bar shows "Home" where Upcoming was, and Upcoming is still reachable from Browse

### Tab with a fixed page

- Given "alice" set a tab to Upcoming on Calendar, and last used Upcoming on List
- When she taps that tab
- Then Upcoming opens on Calendar

### Browse is always there

- When "alice" chooses her phone's tabs
- Then she can't remove Browse

### First day of the week

- Given "alice"'s language and region is English (United States)
- Then her weeks start on Sunday
- When she sets the first day of the week to Monday
- Then date pickers show weeks starting on Monday

## Open questions

- What "Reset navigation" does to this device's own values. Today, in This device mode it writes the defaults as this device's own values, and in Account mode it resets the account and leaves this device's own values in place. Options:
  - In This device mode, Reset clears this device's own values instead, so the device follows the account again.
  - In Account mode, Reset also clears this device's own values of pages shown, what the app opens on and the tabs.
  - Keep it as it is.
