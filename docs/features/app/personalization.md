# Personalization

Status: Proposed
Release: v1
Related: [Navigation: tabs on phones, a sidebar on wider screens](../../design-decisions/navigation-tabs-and-sidebar.md), [Pages and presets](../../design-decisions/pages-and-presets.md)

## Summary

Display preferences: which pages appear in navigation, which tabs the phone's tab bar shows, the default page, theme, text size, time format, background, notification duration, and sounds.

## Design intent

From #3, where each of these was a setting. #3 also played a sound when checking or unchecking a task. Its notification durations were Fast, Med and Slow (1.5, 3 and 4.5 seconds), defaulting to Slow so there is time to tap Undo. #3 applied the duration to error notices too.

## Rules

- Settings are stored on the account, so they follow the user across devices. Any setting can be overridden on a single device (e.g. a different default page on a phone).
- Settings has an Account and a This device mode. Account mode, the default each time Settings opens, edits the account's values and notes any setting this device overrides. This device mode marks itself clearly, and shows for each setting whether it follows the account or its own value, with a way to go back to the account's.
- The default page is chosen from the enabled pages.
- Navigation can be reset to the default set of pages.
- On phones, the user chooses up to four tabs for the bottom tab bar from the presets (including lists, tags and saved filters) and Search. A preset tab can also fix the page it opens on (e.g. Upcoming on Calendar); otherwise it opens on the preset's remembered page. The default tabs are Today, Inbox, Upcoming and Search. The last tab is always Browse, which reaches everything else. The tabs can be reset to the defaults.
- Keyboard shortcuts can be changed (see [Keyboard shortcuts](keyboard-shortcuts.md)).
- The user can choose a background: one of a few built-in colours, or a built-in photo (the author's own, from #3).
- The theme is light, dark, or follows the device's setting. Following the device is the default.
- Text size follows the device's setting, and can be scaled further in the app.
- Times are shown in 12-hour or 24-hour format. The default comes from the user's language and region.
- The user can choose how long in-app notices stay on screen: Slow, Medium or Fast. The default is Slow.
- Error notices ignore the notification duration and stay on screen until the user dismisses them.
- A sound plays when a task is checked or unchecked. Sounds can be turned off.

## Scenarios

### Settings follow the user

- Given "alice" sets her default page to Calendar on her laptop
- When she logs in on her phone
- Then the app opens on Calendar

### Override on one device

- Given "alice"'s default page is Calendar
- When she sets the default page to List on her phone only
- Then her phone opens on List
- And her laptop still opens on Calendar

### Default page must be enabled

- Given Calendar is not enabled in "alice"'s navigation
- When she chooses a default page
- Then Calendar is not offered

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
