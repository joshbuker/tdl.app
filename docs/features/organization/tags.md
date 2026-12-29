# Tags

Status: Specified
Release: v1
Related: [Lists](lists.md), [Sharing](../app/sharing.md), [Filtering and sorting](../views/filtering-and-sorting.md)

## Summary

The user applies any number of colored tags to a task and filters by them.

## Design intent

Lists and tags both exist because they answer different questions. A list is where a task lives (exactly one). Tags are cross-cutting contexts (e.g. @Home, @Phone, Priority) that cut across lists. This was the #1 and #2 model. #3 dropped tags during the GTD rework and never brought them back.

Tags are shared the same way as lists and tasks (see [Container and item grants](../../design-decisions/container-and-item-grants.md)). A tag is often a personal context (e.g. @Waiting-Bob), so sharing a task never shares its tags without asking.

## Rules

Sharing tags is built with the rest of [Sharing](../app/sharing.md) (plan 17 of the [v1 build order](../../superpowers/specs/2026-12-15-v1-build-order-design.md), decided 2026-12-28). Until then, each user sees only their own tags, also on shared tasks.

- Tag titles follow the same rules as list titles: required, at most 500 characters, and spaces are allowed (decided 2026-12-28). They don't have to be unique. Typing a title that matches several tags offers a choice (see [IDs, not titles](../../design-decisions/ids-not-titles.md)).
- Each tag has one owner: the user who created it.
- Each tag on a task is a record of its own, so adding or removing one is its own change, recorded in the task's history. Two people tagging the same task at the same time both keep their tags. If both add the same tag, the task has it once. Someone who can't see a tag is never sent that the task has it, so they can't remove it by accident either (decided 2026-12-28; #1 and #2 stored tags this way too).
- When the owner deletes a tag, after confirming if any task has it, in the Trash included, the tag is removed from every task at once. There is no Trash for tags. The tasks' history still shows the tag being added and removed, under its last title (see [Current state and history](../../design-decisions/current-state-and-history.md)).
- A tag is shown on a task only to people who have access to both the task and the tag. Tags the user can't see are not shown, and don't count for their filters.
- The owner can share a tag with other users. They can then see it on tasks they have access to, add it to or remove it from tasks they can edit, and use it on their own tasks. Only the owner can rename, recolor or delete it.
- When the user shares a task or list whose tasks have tags, they are asked which of those tags to share too (see [Sharing](../app/sharing.md)).
- When the user adds a tag to a task that other people can see, they are asked whether to share the tag with them.
- The user's answer is remembered for each tag and person, so they aren't asked about the same tag and person again.
- A tag can be shared or unshared at any time from its menu (e.g. right-click or long-press), including after declining earlier.
- The tag picker lists each tag once. Tags with the same title all show, told apart by color and icon, and for a screen reader by number ("Errands, 1 of 2", in the user's order; decided 2026-12-29), and it offers to create a tag when no title matches what was typed, ignoring case (decided 2026-12-28). If a tag with that title has appeared by the time the choice is saved, that one is used, and none is created.
- Ticks in the picker are saved when it closes, as one change with one Undo, including a tag created there (decided 2026-12-28). If the task can't be changed any more, trashed or unshared elsewhere, the picker closes and says so.
- A task created from a tag's page starts with that tag (decided 2026-12-28).
- A tag's page matches by title, like a tag filter. Its count is of the next-up tasks there.
- Removing a tag that is already gone from a task, or has been deleted, does nothing and reports nothing (decided 2026-12-28).
- Tags have a color (random by default), an optional icon from the same set as lists, and an order. The icon means a tag doesn't rely on color alone (see [Lists](lists.md)).
- Filtering by tags can require all selected tags, any of them, or none of them.
- Tag filters match by title, ignoring case, so filtering by @Errands matches the user's own "Errands" tag and any "errands" tag shared with them alike.
- A "no tags" filter shows untagged tasks.

Plan 7 built tags for one person: their pages, and tagging tasks. Plan 8 built filtering by several tags and by "no tags". Everything about sharing a tag is still to come (plan 17), so this spec stays Specified until then.

## Scenarios

### Create a tag

- When the user creates a tag "Phone"
- Then "Phone" appears among their tags, with a color

### Tag a task

- Given a tag @Errands, and the task "Buy milk"
- When the user ticks @Errands in the picker on "Buy milk" and closes it
- Then "Buy milk" is tagged @Errands

### Create a tag while tagging a task

- Given no tag is called "garden"
- When the user types "garden" in the picker on "Mow lawn", chooses to create it and closes the picker
- Then there is a tag @garden, and "Mow lawn" is tagged with it

### A tag's page shows its tasks

- Given "Buy milk" in "Groceries" and "Post letter" in "Inbox" are tagged @Errands, and "Paint fence" is not
- When the user opens @Errands
- Then "Buy milk" and "Post letter" are shown, and "Paint fence" is not

### Reorder tags

- Given tags @Home then @Phone
- When the user moves @Phone above @Home
- Then @Phone is shown first

### Undo deleting an unused tag

- Given a tag @Someday that no task has
- When the user deletes it and chooses Undo
- Then @Someday is still among their tags

### Deleting a tag that tasks use asks first

- Given "Buy milk" and "Post letter" are tagged @Errands
- When the user deletes @Errands
- Then they are told 2 tasks have it, and asked to confirm
- And once they confirm, the tag is gone and neither task is tagged with it

### A deleted tag stays in history

- Given "Buy milk" was tagged @Errands, and the user then deleted @Errands
- When the user looks at the history of "Buy milk"
- Then it shows that "Errands" was added, and removed because the tag was deleted

### Others don't see your tags on a shared task

- Given "alice" shared "Paint fence" with "bob"
- When "alice" tags it with her tag @Waiting-Bob
- Then "bob" sees no tag on "Paint fence", and nothing about it in its history

### Tags added at the same time are all kept

- Given "alice" has two devices, both offline, and "Paint fence" has no tags
- When she tags it @House on one and @Weekend on the other, and both sync
- Then "Paint fence" is tagged @House and @Weekend

### Filter by any of several tags

- Given "A" is tagged @Home and "B" is tagged @Phone
- When the user filters by @Home or @Phone with "any"
- Then both "A" and "B" are shown

### Filter by all tags

- Given "A" is tagged @Home and @Phone, and "B" is tagged @Home
- When the user filters by @Home and @Phone with "all"
- Then only "A" is shown

### Filter by no tags

- Given "A" is tagged @Home and "B" has no tags
- When the user filters by "No tags"
- Then only "B" is shown

### Filter by tag across own and shared tags

- Given "Buy milk" in the user's own list is tagged @Errands, and "Buy paint" in a shared list is tagged with "alice"'s @errands, which she shared with the user
- When the user filters all lists by @Errands
- Then both tasks are shown

### Choose tags to share with a task

- Given "Paint fence" is tagged @House and @Waiting-Bob, both owned by "alice"
- When she shares "Paint fence" with "bob"
- Then she is asked which tags to share
- And if she shares only @House, "bob" sees "Paint fence" tagged @House and not @Waiting-Bob

### Asked when tagging a shared task

- Given "alice" shared "Paint fence" with "bob"
- When she tags it with her tag @Weekend
- Then she is asked whether to share @Weekend with "bob"

### Declining is remembered

- Given "alice" declined to share @Weekend with "bob"
- When she tags another task shared with "bob" with @Weekend
- Then she is not asked again

### Share a tag later

- Given "alice" declined to share @Weekend with "bob"
- When she shares @Weekend with "bob" from its menu
- Then "bob" sees @Weekend on tasks shared with him that have it

### Only the owner renames a shared tag

- Given "alice" shared @House with "bob"
- When "bob" tries to rename @House
- Then he can't
