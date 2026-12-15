# Undo over confirmation

## Context

People click through "Are you sure?" dialogs by habit, so confirmations protect little and slow every action. Mistaps on a phone are easy. Attempt #3 confirmed every task delete ("This cannot be undone! Are you sure?"). Findings are in [UI and UX research](../ui-ux-research.md).

## Decision

App-wide rule: **a reversible action shows at once and offers Undo; only an irreversible action asks for confirmation.**

A reversible change is held on the device while its Undo notice shows, and only applied and synced once the notice is gone, like Undo Send in email (decided 2026-12-15). Undo cancels it, so an undone change never reaches the server, other devices or other people.

- Reversible: completing, editing, moving, linking and unlinking tasks, deleting to the Trash, changing lists and tags, and sharing changes such as removing a collaborator. No confirmation; a notice offers Undo (see [Undo](../features/tasks/undo.md)).
- Irreversible, so confirmed: permanently deleting (from the Trash, emptying it), deleting a tag that tasks use, deleting an account, revoking a device, discarding unsynced changes on logout, and resetting an encrypted account.

A spec that adds a confirmation says what makes the action irreversible.

## Alternatives considered

- **Each spec decides for itself:** leads to inconsistent behavior across features, and to confirmations creeping back in.
- **Confirm destructive actions,** as #1 to #3 did: see Context.
- **Apply at once, and have Undo revert from history:** other people see a change sooner, but Undo must keep changes others made in the meantime, which needs concurrent edits detected, even offline. Removing a collaborator would briefly cut their access, and their device would drop its copy.
- **Confirm list, tag and sharing changes, and undo only task changes:** brings confirmations back for those.

## Consequences

- Other people and the user's other devices see a change only after the Undo notice's duration.
- Undo needs no history and no concurrent-edit detection; it works the same offline.
- Only one change is held at a time; a new action applies it. Typing isn't held and has no Undo notice. A held change survives the app closing and is applied on next open, with a warning on closing where the platform allows. Details in [Undo](../features/tasks/undo.md).
- Settings don't offer Undo.
