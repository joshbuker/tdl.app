# Android SQLite

## Context

Every app keeps its data in SQLite through `@tdl/device-store`, which runs on any `SqlDriver` (see [Custom sync](custom-sync.md) and [Offline first](offline-first.md)). The web build uses SQLite compiled to WebAssembly, and desktop uses `node:sqlite` (see [Electron desktop app](electron-desktop.md)). The Android app, a Capacitor build of the same client, needs a native SQLite reachable from its WebView.

## Decision

The Android app uses **`@capacitor-community/sqlite`** (MIT) 8.x, the Capacitor 8 line, behind a `SqlDriver` in `apps/client/src/platform/capacitor/`. The database is `tdl-app`, in the app's private storage.

The driver:

- runs calls one at a time, in order, because the plugin's transaction belongs to the connection;
- wraps each batch in `beginTransaction` and `commitTransaction`, and on an error rolls back only if a transaction is still open, then rethrows the original error;
- calls `run` with `transaction: false`, so writes join the batch's transaction. On Android, a `run` that opens its own transaction while ours is open fails and rolls ours back, silently losing earlier writes (plugin issue #700, fixed by PR #705 but not in a release as of 8.1.1);
- reads rows as objects keyed by column name, so the store's contract fails any query with two result columns of the same name.

## Alternatives considered

- **`@capgo/capacitor-fast-sql`** (MPL-2.0): faster for large results, but a year old, from one vendor, and it moves data through a local HTTP server on the device. The fallback if the plugin's bridge is too slow.
- **Capawesome's SQLite plugin** (`@capawesome-team/capacitor-sqlite`): paid, so it fails the [licence rules](licence-and-pricing.md).
- **SQLite in WebAssembly in the WebView**, as on the web: one driver fewer, but the data would live in the WebView's origin storage, which Android may clear, rather than in a database file the app owns.

## Consequences

- `@capacitor-community/sqlite` depends on `jeep-sqlite`, its web fallback, which is unmaintained since 2024. Android builds don't use it. From `pnpm stats:packages` on 2026-11-28:

  | Package | Version | Licence | Downloads/week | Created | Released | Releases (1y) | Maintainers | Deps | Vulns (ever) | Stars | Contributors | Open issues | Last push | Warnings |
  | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
  | jeep-sqlite | 2.8.0 | MIT | 255,052 | 2021-07-28 | 2024-08-16 | 0 | 1 | 5 | 0 | 24 | 3 | 8 | 2024-08-16 | no release in a year |
  | @capacitor-community/sqlite | 8.1.1 | MIT | 260,152 | 2020-07-25 | 2026-08-06 | 9 | 52 | 1 | 0 | 668 | 52 | 18 | 2026-11-27 | none |

- The `transaction: false` workaround stays until a release includes PR #705. Then `run` can be left to its default, though `false` stays correct.
- The driver's tests use a fake connection; the plugin itself is checked on the emulator.
