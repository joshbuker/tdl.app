# Electron desktop app

## Context

The app ships on Windows, macOS and Linux as well as the web, Android and iOS (see [Platforms](../features/app/platforms.md)). The desktop app has to:

- store data in SQLite (see [Custom sync](custom-sync.md));
- schedule reminders as local notifications (see [Reminders](../features/scheduling/reminders.md));
- run the MCP server locally (see [MCP server](../features/app/mcp-server.md)).

The mobile apps are the web app wrapped with Capacitor through Quasar's Capacitor mode (see [Vue and Quasar](vue-and-quasar.md)). #2 and #3 wrapped the same codebase with Electron through Quasar, but never customized the desktop app.

The window runs the same client code as the web app, so anything it can reach is reachable by a script injected into it. The Node process must not hand that script the file system.

## Decision

The desktop app is the web app wrapped with **Electron**, built with **Quasar's Electron mode**. Native features on desktop (SQLite, the session token, and later local notifications and the MCP server) run in Electron's main process, and the app reaches them through a small, typed IPC layer of our own (messages between the window and the main process). Each native feature has one TypeScript interface, implemented by a Capacitor plugin on mobile and by the IPC layer on desktop.

- **A private app scheme.** The window loads the app from `tdl://app`, registered as a standard, secure scheme, so it has a real origin (`file://` pages have `null`). The server lists `tdl://app` in `APP_ORIGINS`. The scheme serves only the UI's own files (`index.html`, `favicon.ico`, `assets/`, `icons/`) from the built app: another host, the main process's files, and any path that decodes to `.`, `..` or empty segments, backslashes or NUL answer 404 without being read. Every response carries a strict Content Security Policy: only the app's own scripts and styles, and connections only to its server (`https` and `wss`, or `http` and `ws` for a local server).
- **A locked-down window.** Context isolation and Chromium's sandbox are on, and the window has no Node. It can't navigate away from `tdl://app` or open new windows; links to other sites open in the system browser. The IPC layer answers only the window's main frame while it shows `tdl://app` (and, in dev builds only, the dev server's origin), so an iframe or a page the window was steered to gets nothing.
- **SQLite through `node:sqlite`** in the main process, in `tdl-app.sqlite3` in Electron's user-data folder. SQL from the window passes a guard first: `ATTACH`, `DETACH`, `VACUUM` and every `PRAGMA` the store doesn't use are refused before they reach SQLite, wherever they appear outside strings and comments. Behind it, SQLite's defensive mode and an authorizer refuse `ATTACH` (and with it `VACUUM INTO`), `DETACH` and every `PRAGMA` again, but not a plain `VACUUM`, which only the guard refuses. Before the authorizer is installed, the main process turns on `PRAGMA secure_delete`, so data wiped on logout or revocation is overwritten rather than left in the file's free pages. A database that won't open leaves a stand-in that refuses every query, so the window shows the "couldn't start" page instead of the main process crashing.
- **The session token in `safeStorage`**, through its asynchronous methods only (the synchronous ones are deprecated in Electron 45 and removed in 46). Where the operating system protects nothing (no encryption, or Linux's `basic_text` or `unknown` backend), or it refuses to encrypt the token, the token is kept in memory only, so the app asks to log in again on every launch. See [Native session tokens](native-session-tokens.md).
- **One instance at a time.** A second launch brings the first window forward and quits.
- **Unpackaged from nixpkgs on NixOS.** The Electron that npm downloads doesn't run on NixOS, so the dev shell provides nixpkgs' Electron and npm's `electron` package runs it (`ELECTRON_OVERRIDE_DIST_PATH`). npm's `electron` is pinned to nixpkgs' version (see [Version pins](version-pins.md)). Locally the app runs from Quasar's unpackaged build; installers are built elsewhere.
- **`apps/client/src-electron` is its own install root**, because Quasar installs there: its own `pnpm-workspace.yaml` (with the root's dependency-safety settings) and lockfile, covered by the licence check and `pnpm audit` (see [Dependency safety](dependency-safety.md)).

## Alternatives considered

- **Capawesome's Capacitor Electron bridge** (MIT, released July 2026): desktop would reuse Capacitor plugins, but Quasar doesn't document or orchestrate it (three build steps by hand and a third package tree), and it was unconfirmed whether the plugins we need have Electron implementations.
- **Tauri 2**: smaller installers and lower memory use, because it uses the operating system's own browser engine. But it adds a Rust layer to a [TypeScript-only codebase](typescript-everywhere.md), the MCP server would be a separate Node binary (a sidecar), pages can render differently on each operating system, and its mobile support was still immature.
- **`@capacitor-community/electron`**: the older bridge, unmaintained since 2023.
- **Loading the app from `file://`**: its origin is `null`, which the server can't tell apart from any other local file, and every file on disk shares it.
- **SQLite in the window** (the web build's WebAssembly SQLite): the store would work, but the database would live in Chromium's origin storage instead of a file the main process owns, and the window would hold the native features' logic.
- **`better-sqlite3`** (MIT, Node-API prebuilds): the drop-in fallback if `node:sqlite` falls short. `node:sqlite` is built into Electron's Node, so there's no native module to build for each Electron version.
- **`@capgo/capacitor-fast-sql`** and **Capawesome's SQLite plugin**: Capacitor plugins, so on desktop they'd need a bridge (above). See [Android SQLite](android-sqlite.md).

## Consequences

- One build command per platform, all through Quasar's CLI.
- Larger installers and memory use than a native or Tauri app.
- Desktop-only implementations of native features to write and test, kept small behind shared interfaces. Each one's rules (paths, senders, SQL, tokens) sit in modules without Electron imports, so Vitest tests them; the Playwright tests in `apps/client/e2e-electron` drive the built app.
- `node:sqlite` is a release candidate in Node 24. If its API changes, or Electron drops it, switch to `better-sqlite3`.
- A new `PRAGMA` in the store must be added to the guard's allow-list, or desktop refuses it.
- On Linux without a keyring, and in the tests (`--password-store=basic`), the desktop app asks to log in on every launch.
- npm's `electron` pin moves with nixpkgs; `PINS.md` has the check.
