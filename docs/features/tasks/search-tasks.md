# Search tasks

Status: Implemented
Release: v1
Related: [Create a task](create-task.md)

## Summary

The user searches tasks by title, opens a result, or creates a new task from the search text.

## Design intent

Search was in every attempt and doubles as duplicate detection on create. #3 used fuzzy matching with an adaptive delay to stay responsive. #1 had to turn live search off because it was too slow on mobile. Search and the command palette are one box (see [Keyboard shortcuts](../app/keyboard-shortcuts.md)).

## Rules

- Matching is fuzzy: case-insensitive, tolerant of typos, and matches anywhere in the title or notes.
- Title matches rank above notes matches, and better matches rank higher.
- Results update as the user types without making typing lag.
- If nothing fits, the search text can become a new task.
- Completed tasks can be included or left out.
- Results are grouped: tasks, then lists, then tags, then commands. A match in a task's notes shows the part of the notes that matched.
- Choosing a task opens its detail dialog; Back from there returns to the search.
- Opened empty, it shows recently opened tasks (and on desktop, recent commands).
- On phones it fills the screen with the keyboard up, commands appear only when what's typed matches one, and shortcut keys aren't shown.

## Scenarios

### Find a task

- Given tasks "Buy milk" and "Paint fence"
- When the user searches for "MILK"
- Then "Buy milk" is shown and "Paint fence" is not

### Tolerate typos

- Given a task "Paint fence"
- When the user searches for "pant fense"
- Then "Paint fence" is shown

### Title matches rank first

- Given "Call plumber" and "Fix sink" with notes "ask the plumber"
- When the user searches for "plumber"
- Then "Call plumber" is shown above "Fix sink"

### Create from search

- When the user searches for "Call plumber" and nothing matches
- Then the user can create "Call plumber" from the search
