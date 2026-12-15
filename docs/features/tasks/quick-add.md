# Quick add from outside the app

Status: Proposed
Release: v1
Related: [Create a task](create-task.md), [Natural-language entry](natural-language-entry.md), [Lists](../organization/lists.md), [Offline](../app/offline.md), [Platforms](../app/platforms.md), [Personalization](../app/personalization.md)

## Summary

The user captures a task into their Inbox from anywhere on their phone or computer, without opening the app first.

## Design intent

Capture has to be quicker than forgetting. Some capture is a very quick jot with minimal effort; the rest, such as breaking a task down or typing up a meeting, happens in the app. Both use the same create dialog, as in Todoist, so there is one thing to learn. Quick add brings that dialog to wherever the user is: a system-wide shortcut on the desktop, and an entry point outside the app on Android. None of the earlier attempts had this; earlier notes asked for quick add from the phone's home screen [2021-05-12 call notes].

The web app can't capture from outside the browser; inside it, the create shortcut covers this (see [Keyboard shortcuts](../app/keyboard-shortcuts.md)).

## Rules

- On the desktop, a system-wide shortcut opens a small capture window over whatever the user is doing, even when the app's main window is closed. The user can change the shortcut or turn it off (see [Personalization](../app/personalization.md)).
- On Android, quick add opens from:
  - a quick settings tile, in the panel swiped down from the top of the screen;
  - an "Add task" shortcut, shown when pressing and holding the app's icon;
  - a one-button home-screen widget;
  - sharing text or a link into TDL App from another app, which becomes the new task's title.
- Other launchers can use the "Add task" shortcut wherever they let the user pick an app's shortcut, as Todoist's quick add can. For example, the user sets Niagara Launcher's tap action to open it.
- The capture window is the create dialog, with natural-language entry and possible duplicates shown while typing (see [Create a task](create-task.md)).
- New tasks go to the default list (the Inbox to start with) unless a list is typed in the title.
- Saving a task closes the window and leaves the user where they were. Escape, or tapping outside it, closes it without saving.
- Quick add works offline: the task is saved on the device and synced later (see [Offline](../app/offline.md)).
- If the user isn't logged in, quick add opens the app's login instead.

## Scenarios

### Quick add from the desktop

- Given the desktop app is running with its main window closed
- When the user presses the quick add shortcut, types "Buy milk" and saves
- Then "Buy milk" is in their Inbox
- And the capture window closes

### Quick add into a list

- Given the user has a list "Home"
- When the user quick adds "Fix gate #Home"
- Then "Fix gate" is in "Home"

### Quick add while offline

- Given the device is offline
- When the user quick adds "Call plumber"
- Then "Call plumber" is in their Inbox on that device
- And it syncs when the device is back online

### Quick add from a shared link

- When the user shares a web page from their browser to TDL App and saves
- Then a task titled with the page's title and link is in their Inbox

### Dismiss quick add

- When the user opens quick add, types "Buy" and presses Escape
- Then no task is created
