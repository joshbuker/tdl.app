# Plan 7: Tags and soft dependencies

Date: 2026-12-28. Brainstormed and approved on 2026-12-28. A builder check read it before the author; calls the author didn't make are marked "builder's call".

## Intent

Plan 7 of the [v1 build order](2026-12-15-v1-build-order-design.md). Tags say in which context a task can be done (Phone, Errands, Weekend), across lists. Soft links say "I'd like to do this first" without blocking anything. Filters (plan 8), sorts (plan 9) and natural-language entry (plan 11) all work on them.

Soft links are mostly built: the model, next up, implied deadlines and the graph rules know both kinds. What's missing is choosing and showing them. Tags have no code yet.

The plan also starts with a fix the author asked for: an offline logout on the web is finished later.

## Goals

- **[Tags](../../features/organization/tags.md)** for one person: create, rename, recolour, give an icon, reorder, delete, put on tasks, and a preset per tag.
- **[Soft dependencies](../../features/dependencies/soft-dependencies.md)** in full, except dependency order (plan 9).
- **The approved layout:** [wireframe](wireframes/2026-12-28-tags-and-preferred-links.html), desktop and phone.
- **Room for sharing tags** (plan 17) without changing how they're stored.
- **An offline logout on the web is finished** before the account can open again.

## Non-goals

- **Sharing tags**, and being asked about it: plan 17.
- **Filtering by several tags** (all, any, none) and "no tags": plan 8, with the other quick filters (builder's call). The Tags spec isn't marked Implemented until plans 8 and 17 have built the rest.
- **Typing `@tag` in a title:** plan 11.
- **Dependency order:** plan 9. The Soft dependencies spec isn't marked Implemented until then.

## Anti-goals

- **Telling anyone that a hidden tag exists**, on a task, in its history or in a count.
- **Losing a tag** because two devices or people tagged a task at the same time.
- **A soft link that blocks**, anywhere.

## Constraints

- Offline first, WCAG 2.2 AA, translations from day one, business logic out of components.
- The protocol changes freely until v1: development databases are reset and nothing is migrated.
- No new dependencies are expected.

## Approaches

Chosen by the author on 2026-12-28:

1. **Where tags live:** synced records like lists and links (chosen), over the user's synced settings. Settings are less work now, but belong to one person, so plan 17 would have to move every tag out to share it.
2. **Tags on a task:** each its own record (chosen), over one field holding the set. With one field, someone who can't see a tag would drop it when saving, or have to be told it's there, and one of two simultaneous edits is lost.
3. **Switching a link:** in its ⋮ menu, with only soft links labelled (chosen), over a tappable label on every row.
4. **Offline logout:** finished on the next start (chosen), over leaving the cookie.

## Design

### Finishing an offline logout (`packages/app-core`)

- Once a logout is certain, and before it signs out or deletes anything, the device stores that a logout is owed. The note survives deleting the device's data, and holds no user data. It is cleared when the server has answered that the session is ended, or was already, and the data is deleted.
- **On start, an owed logout is finished before anything else:** the data is deleted if any is left, offline too, and the sign-out is made. Either way the app shows the login page, never the account.
- **On every platform** (builder's call, after the builder check). The cookie is only left behind on the web, but a crash or a failed deletion can leave the data anywhere, and logging in as the same user would then sync changes they chose to discard. The same note closes that gap, which [Open items](../../open-items.md) lists under "Logging out, what is left". On token platforms, the session token is deleted with the data, so only the deletion can be owed.
- Logging in or signing up while a logout is owed finishes it first. If the server still can't be reached, logging in fails with the usual connection message, as it would anyway.

### Tag records (`packages/domain`, `packages/sync`, `apps/server`)

Two new record types:

| Record | Metadata | Content |
| --- | --- | --- |
| Tag | owner (the creator) | `title`, `color`, `icon` |
| Tagging | `taskId`, `tagId` (fixed at creation) | none |

- **Operations:** `createTag`, `deleteTag`, `createTagging { taskId, tagId }` and `removeTagging`.
- **Validation** is the same as for lists: title, colour and icon, with a random colour when none is chosen.
- **Who may do what:** anyone creates tags; only the owner changes or deletes one. Adding or removing a tagging needs `edit` on the task and seeing the tag. A record the user can't see is `not-found`, as elsewhere.
- **Who receives what:** a tag goes to its owner. A tagging goes to those who can see both its task and its tag, so until plan 17 that is the tag's owner, while they can see the task. Losing access to a task forgets its taggings, and regaining it brings them back, as for subtasks.
- **The same tag added twice** by two devices makes two taggings (builder's call). The app shows the tag once, and removing it removes every tagging of that pair the device knows of. So nothing has to be refused or merged, as duplicate links do. If one device removes a tag while another, not knowing, adds it again, the tag stays.
- **Deleting a tag** removes it and all its taggings from current state, on the server and on devices. Their operations stay, so history can still name it. A change to a deleted tag, or tagging with it, is refused as `not-found` and shows under "couldn't sync", as for removed links. Removing a tagging that is already gone is dropped silently (builder's call), since the user got what they wanted.
- **Trash and permanent deletion:** a trashed task keeps its taggings, and restoring it shows them again. Permanently deleting a task purges its taggings, as it does its subtasks.
- **Order** is a synced setting, `tagOrder`, working as `listOrder` does.

**What the server can see.** Taggings are routed like links, so the server sees which task IDs share a tag ID, though never the tag's name, colour or icon. The [End-to-end encryption](../../design-decisions/end-to-end-encryption.md) record lists exactly what the server may see from v2, so this is added to it: "which tasks each tag is on". Hiding it would mean the server couldn't tell who may receive a tagging. This follows from storing each tag separately. Approved by the author on 2026-12-28.

### Navigation and the tag's page (`apps/client`)

- Tags replace their placeholder in the sidebar and Browse. They work like lists: + adds one in place, dragging or Move up and Move down reorders, and the ⋮ menu has Rename, Color and icon, and Delete. Each shows its count of next-up tasks. They show their icon, not an "@".
- **A preset per tag,** `tag-<id>`, usable with any page and remembering its page and toggles. It can be a phone tab, and the command palette and search offer it, as for lists.
- As the spec says of tag filters, it matches by title, ignoring case: two tags called "Errands" show the same tasks. Counts agree with the page.
- A task created from a tag's page starts with that tag (builder's call).
- **Deleting:** if any task has the tag, in the Trash included, a dialog says how many and asks first; it can't be undone. Otherwise it is held with Undo. On the tag's own page, the app goes to Today first. A phone tab or remembered address for a deleted tag behaves as for a deleted list.

### Tags on tasks (`apps/client`)

- **Task rows** show tags as chips, coloured with their icon and title, under the title after the dates, in the user's tag order. Phones show two and then "+N", which screen readers hear as the names. A tag's own page leaves that tag off its rows.
- **Task detail** has Tags under List, and a chip on phones. Someone who can't edit the task sees their tags but can't change them.
- **The picker** is a menu on wide screens and a sheet on phones: a search box, then the user's tags with checkboxes. "Create “garden”" shows when no title matches exactly, ignoring case. Two tags with the same title both show, told apart by colour and icon.
- **Ticks apply when the picker closes,** as one action with one Undo (builder's call), a tag created there included. Only one change is held at a time, so applying each tick would leave just the last one undoable.
- **The create dialog** has a Tags chip that opens the same picker, and a removable chip per chosen tag. The tags are part of the task's one held action.
- **Converting a subtask** prefills the original task's tags that the user can see.

### Soft links (`apps/client`)

- On screen, hard is "Required" and soft is "Preferred". The specs and code keep hard and soft.
- **The linked task's ⋮ menu** has "Make preferred" or "Make required", from either end, when the user may change the link. It is held with Undo. Only soft links carry a "Preferred" label.
- **Creating a linked task,** or linking an existing one from the dialog, offers Required or Preferred, starting at Required. The choice stays while the dialog is kept open for the next (builder's call). Task creation that isn't linking doesn't show it, and neither does converting a subtask, whose link is always Required (builder's call).
- **The hint** "Ideally after Buy paint +1" shows in rows, search results excepted (builder's call), and in task detail, on incomplete tasks. It counts the incomplete soft prerequisites the user can see, leaving out trashed tasks and ignored links, and names the first in the order task detail lists them.

### History (`packages/sync`, `apps/client`)

- A task's history gains "Added the tag “Phone”" and "Removed the tag “Phone”", only for people who can see the tag. Several changes made in one picker are one entry naming them all (builder's call).
- Deleting a tag adds "Removed the tag “Phone”: the tag was deleted" to each task that had it. A deleted tag goes by its last title.
- Taggings are never flagged, since adding and removing them can't lose anything.
- Switching a link shows as "Made “Buy paint” a preferred prerequisite", or required, or postrequisite.
- Changes to a tag itself (its name, colour) have no history to show in, as for lists.

## Testing

- An acceptance test per scenario in scope, named after it, and unit tests for the logic in `packages/*`.
- The conformance suite gains tags and taggings: two devices adding the same tag, adding while another removes, deleting a tag that an offline device uses, and gaining and losing access to a tagged task.
- A server test that a collaborator's feed never holds another person's tag or tagging, through sharing, moving and history.
- Offline logout: no answer, then a restart online, a restart still offline, and logging in as someone else. A failed deletion, then a restart: the data is gone, and nothing discarded syncs.
- Screens are compared with the wireframe, desktop and phone, dark and light.

## Docs to update

- [Tags](../../features/organization/tags.md) and [Soft dependencies](../../features/dependencies/soft-dependencies.md): to Specified, with new scenarios for creating, reordering and deleting a tag, tags on shared tasks before plan 17, and the create dialog's choice.
- [Login](../../features/account/login.md): finishing an offline logout, with scenarios. The two items it settles in [Open items](../../open-items.md) go.
- [Task history](../../features/tasks/task-history.md): the new entries.
- [End-to-end encryption](../../design-decisions/end-to-end-encryption.md): what the server sees of taggings (done).
- [Sync protocol](2026-11-11-sync-protocol-design.md): the two record types.

## Left to the builder

- File and function names, how the server indexes taggings, and exact wording and spacing within the wireframe.
- Splitting shared parts out of the list components where tags need the same thing.
