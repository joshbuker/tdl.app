# Synced settings

## Context

[Personalization](../features/app/personalization.md) stores settings on the account, so they follow the user across devices, and lets any device override any setting for itself. Settings must work offline like everything else ([Offline first](offline-first.md)): a change made on a plane is kept and reaches the other devices later. Each preset also remembers its page in the settings, so they change often and from many places, not only from the Settings page.

## Decision

Settings are a fifth synced record kind, `settings`, beside lists, tasks, links and grants (see the [sync protocol design](../superpowers/specs/2026-11-11-sync-protocol-design.md)):

- **One record per user,** whose ID is the user's own ID, so two devices can't create two.
- **No create operation:** the first content operation on the record brings it into being.
- **Each setting is one content field** (e.g. `theme`, `tabs`, `preset.<preset>.page`), set by an ordinary content operation. Two devices changing different settings never clash, and for the same setting the newest change wins, as with task fields.
- **Only its user** can read or change it: the server rejects operations on another user's settings as `not-found`, and the record's audience is its user alone. Values are checked with `@tdl/domain`'s `validateSetting`, on the device and on the server ([Strict validation](strict-validation.md)).
- **Device overrides** sit in the device's own key-value store, beside the synced record, and are never synced. The time zone can't be overridden: all devices must agree on what "today" is ([Time zone](../features/account/time-zone.md)).
- **Devices describe themselves** in one field each, `device.<device ID>`, holding what the device is: the Android app, the desktop app and its system, or a browser and its system. It isn't a finished text, so it can be translated. The ID is the one in the clock value of the device's changes, so the user's own [task history](../features/tasks/task-history.md) can name the device ("You · Firefox on Linux"). A device writes its field after its first sync, and again only if what it is has changed; it waits while a change can still be undone, since writing a setting applies that change. The user didn't make this change, so it is left out of the unsynced changes they're told about, and if the server refuses it (one older than the app) it is dropped rather than listed under "couldn't sync", and tried again at the next start. Like the time zone, the field can't be overridden on a device, and it is no part of the resolved settings.
- **Resolving** a setting: this device's override, else the account's value, else the default. A stored value this build doesn't accept falls back to the default. This lives in `@tdl/domain` (`resolveSettings`), with unit tests.

Other people's names, which settle the same question for data the user reads but doesn't write, are not synced: a device asks `POST /api/people` for user IDs it has no name for, and caches the answers in its key-value store so names work offline. The server answers only for people the caller shares something with or sees in a grant.

## Alternatives considered

- **A settings endpoint on the server, cached on the device:** simpler on the server, but a change made offline needs its own retry queue, and other devices see it only when they next ask.
- **Names through sync,** as a server-written "person" record: names would update live, but it adds another record kind and rules for who receives it, for data that rarely changes and can't be changed until plan 8.

## Consequences

- Settings reuse sync's outbox, merging, live updates and "couldn't sync" view, with no settings-specific server code beyond authorization, validation and audience.
- Device overrides are lost on logout or reinstall, since the key-value store is cleared with the rest of the device's data. That fits "this device only", and means another user logging in on the same device never inherits them.
- Collaborators never receive a device's description, since settings go only to their user. They do receive the device ID inside a change's clock value, which is random and says nothing about the device.
- A device that logs out or is reinstalled gets a new ID, and its old description stays in the settings, so its past changes keep their name.
- Adding a setting is a field in `@tdl/domain`'s settings module, with no schema change on the server.
- A name changed after a device cached it stays stale on that device until names can be changed (plan 8) and a way to refresh them is built.
- The record's ID equals its user's ID, so lookups by ID must also match the record type (IDs can collide across types).
