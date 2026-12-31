# Voice capture

Status: Proposed
Release: v2
Related: [Create a task](create-task.md), [Quick add from outside the app](quick-add.md), [Natural-language entry](natural-language-entry.md), [MCP server](../app/mcp-server.md), [Undo](undo.md)

## Summary

The user talks, and an AI assistant turns what they say into tasks, with lists, tags, dates and links, for them to check before adding.

## Design intent

Plain dictation only types words into one task's title, where the dates, lists and tags in them are recognized (see [Natural-language entry](natural-language-entry.md)). Voice capture should understand more, like Todoist's Ramble: the user rambles through what's on their mind ("I need to buy paint, then paint the fence on Saturday, and call the plumber tomorrow at 3"), and gets structured tasks. Ramble shows tasks in a preview as the user speaks, accepts corrections ("actually, I meant Sunday", "remove that"), and ends with "that's all" or a button. It works best with a list of tasks, not assistant-style requests, and needs an internet connection.

TDL App's version should also understand order ("then", "after that") as prerequisites, since the dependency graph is what sets it apart. That is a proposal, not yet agreed.

The phone keyboard's own dictation works in any text field in the meantime.

## Rules

- Voice capture starts from the create dialog and from quick add (see [Quick add from outside the app](quick-add.md)).
- Tasks appear in a preview as the user speaks, with any list, tags, dates and priority they mentioned.
- The user can correct or remove a suggested task by voice or by editing the preview.
- Nothing is saved until the user confirms. Then all the tasks are created together, and one undo removes them all (see [Undo](undo.md)).
- The assistant acts as the user, with exactly their access, and follows every rule the app does, as the [MCP server](../app/mcp-server.md) does.
- Which speech and AI services it uses, where they run, and what that means for self-hosting, privacy and cost are still open (see [Open items](../../open-items.md)).

## Scenarios

### Several tasks from one ramble

- Given the user has a list "Home"
- When the user says "buy paint for the fence, and call the plumber tomorrow at 3, both for Home"
- Then the preview shows "Buy paint for the fence" and "Call the plumber", in "Home", with the second scheduled tomorrow at 15:00
- And nothing is saved yet

### Correct a task by voice

- Given the preview shows "Paint fence" scheduled Saturday
- When the user says "actually, make that Sunday"
- Then the preview shows "Paint fence" scheduled Sunday

### Confirm the preview

- Given the preview shows two tasks
- When the user confirms
- Then both tasks are created
- And one undo removes both
