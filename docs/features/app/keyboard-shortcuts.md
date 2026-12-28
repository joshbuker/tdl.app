# Keyboard shortcuts

Status: Proposed
Release: v1
Related: [Search tasks](../tasks/search-tasks.md), [Undo](../tasks/undo.md), [Accessibility: WCAG 2.2 AA](../../design-decisions/accessibility-wcag-aa.md)

## Summary

Single-key shortcuts for common actions, and a command palette that finds and runs any action.

## Design intent

From #3: `q` to create a task and `/` to search. #1 to #3 had no command palette. The palette (Ctrl+K, or Cmd+K on macOS) gives one place to find every action without learning its shortcut, and teaches the shortcuts by showing them next to each command. It acts on what the user is looking at: "Add task" while viewing a list adds to that list. Search and the palette are one box, as in Todoist's "Search and commands": `/` and Ctrl+K open the same thing, so there is one place to look and one screen to design for phones and desktop. (#3 had a task search dialog on `/` and no palette.) On phones the box is the search button, and commands appear when what's typed matches one.

## Rules

- Shortcuts don't fire while typing in a text field.
- Shortcuts don't open a second dialog on top of one they opened.
- The user can change any shortcut. Shortcuts are stored on the account with other settings, and can be reset to the defaults (see [Personalization](personalization.md)).
- There is a shortcut to undo the most recent change to a task (see [Undo](../tasks/undo.md)).
- The default shortcuts: `/` opens search, Ctrl+K (Cmd+K on macOS) opens the command palette (the same box), `q` opens the create-task dialog, and Ctrl+Z (Cmd+Z) undoes the most recent change. Later plans add their own as they add the actions.
- Over task detail, which no shortcut opens, `/` and Ctrl+K open the palette with the open task's commands; `q` doesn't open the create dialog over it.
- A task chosen in the palette over task detail opens in its place, like following a linked task: closing it returns to the task that was open before.
- Ctrl+K (Cmd+K on macOS) opens the command palette from anywhere, including while typing in a text field. `/` opens the same palette when no text field is focused.
- The palette is also search (see [Search tasks](../tasks/search-tasks.md)). It lists matching tasks, lists and tags first, then commands (actions and pages), best match first within each. Matching tolerates typos, as search does (see [Search tasks](../tasks/search-tasks.md)).
- Opened empty, the palette shows recently used commands and recently opened tasks.
- Each command shows its shortcut, if it has one.
- Commands act on the current context: the open list, or the selected task.
- A command that doesn't apply in the current context isn't listed.

## Scenarios

### Open search

- Given no text field is focused
- When the user presses "/"
- Then search opens

### Typing is not a shortcut

- Given the user is typing in a task's notes
- When they type "q"
- Then "q" is typed and no dialog opens

### Change a shortcut

- Given the user changes the create-task shortcut from "q" to "n"
- When they press "n" with no text field focused
- Then the create-task dialog opens

### Open the command palette while typing

- Given the user is typing in a task's notes
- When they press Ctrl+K
- Then the command palette opens

### Run a command from the palette

- Given the user is viewing the list "Home"
- When they open the command palette, type "add task" and choose "Add task"
- Then the create-task dialog opens with the list set to "Home"

### The palette shows shortcuts

- When the user opens the command palette and types "search"
- Then "Search tasks" is listed with its shortcut "/"

### Jump to a task from the palette

- Given a task "Paint fence"
- When the user opens the command palette, types "pant fense" and chooses "Paint fence"
- Then "Paint fence" opens

### Recent items when empty

- Given the user recently opened "Paint fence"
- When they open the command palette without typing
- Then "Paint fence" is listed under recent items
