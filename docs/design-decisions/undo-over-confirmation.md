# Undo over confirmation

## Context

People click through "Are you sure?" dialogs by habit, so confirmations protect little and slow every action. Mistaps on a phone are easy. Attempt #3 confirmed every task delete ("This cannot be undone! Are you sure?"). Sync keeps every change in history (see [Current state and history](current-state-and-history.md)), so most changes can be reverted. Findings are in [UI and UX research](../ui-ux-research.md).

## Decision

App-wide rule: **a reversible action happens at once and offers Undo; only an irreversible action asks for confirmation.**

- Reversible: completing, editing, moving, linking and unlinking tasks, deleting to the Trash, and so on. No confirmation; a notice offers Undo (see [Undo](../features/tasks/undo.md)).
- Irreversible, so confirmed: permanently deleting (from the Trash, emptying it), deleting a tag that tasks use, deleting an account, revoking a device, discarding unsynced changes on logout, and resetting an encrypted account.

A spec that adds a confirmation says what makes the action irreversible.

## Alternatives considered

- **Each spec decides for itself:** leads to inconsistent behavior across features, and to confirmations creeping back in.
- **Confirm destructive actions,** as #1 to #3 did: see Context.

## Consequences

- Every new reversible action needs an undo path, which usually comes from history.
- Non-task actions on lists, tags and sharing must either be confirmed first or be undoable; which, or a delayed action applied once its Undo notice is gone, is still open (see [Undo](../features/tasks/undo.md)). Settings don't offer Undo.
