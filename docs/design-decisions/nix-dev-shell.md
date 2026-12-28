# Nix development shell

## Context

The author develops on more than one machine, including NixOS, and doesn't want project tools (a specific Node version, pnpm, global packages) installed machine-wide. Attempt #4 needs Node 26, which a machine's default Node may not match.

## Decision

The repository has a `shell.nix` that provides everything needed to develop: Node 26, pnpm, Playwright's browsers and Electron, from the nixos-unstable channel (fetched from `channels.nixos.org`, so it doesn't depend on which nixpkgs a machine's system uses). While nixpkgs' pnpm has a known vulnerability, pnpm is npm's static build instead (see `PINS.md`). Running `nix-shell` in the repository gives the tools without installing them globally. In an interactive shell it switches to zsh. Use `nix-shell --run '<command>'` only from outside it: when `IN_NIX_SHELL` is set, the tools are already there, so run `pnpm …` directly. Starting another shell costs about 6 seconds each time.

- pnpm keeps its package store inside the repository (`storeDir` in `pnpm-workspace.yaml`, git-ignored; pnpm 11 and later don't read pnpm settings from `.npmrc`), so installs don't touch the rest of the machine.
- Nothing is installed globally. Tools the project needs are either in `shell.nix` or project dependencies run through pnpm.
- `nix-shell --arg android true` adds the Android toolchain: JDK 21 and an SDK composed with nixpkgs' `androidenv` (platform 36, build tools 36.0.0 and 35.0.0 (the generated project's Android Gradle plugin asks for 35), platform tools, the emulator and an `x86_64` `google_apis` system image), with `ANDROID_HOME`, `JAVA_HOME` and `ANDROID_AVD_HOME` (`.android/avd`, git-ignored) set. Gradle is told to use the SDK's own `aapt2`, because the one it downloads from Maven doesn't run on NixOS. The SDK is unfree, so `shell.nix` accepts its licence in the nixpkgs config. It is an opt-in argument so the default shell stays small. See `docs/building-the-apps.md`.
- Quasar's Capacitor and Electron modes install their own dependencies in `apps/client/src-capacitor` and `src-electron`. Each is a separate install root with its own `pnpm-workspace.yaml` (same `storeDir`, pointing back at the repository's `.pnpm-store`) and lockfile, so the store stays in the repository. `pnpm install:apps` installs them.
- Electron runs nixpkgs' build, because the binary npm's `electron` package downloads doesn't run on NixOS. `shell.nix` adds `pkgs.electron` and points `ELECTRON_OVERRIDE_DIST_PATH` at `${pkgs.electron}/bin`, whose `electron` is nixpkgs' wrapper script (it sets `GIO_EXTRA_MODULES`, `XDG_DATA_DIRS` and `CHROME_DEVEL_SANDBOX`). npm's `electron` package has no install script: it downloads its binary the first time it's required, unless that variable is set. So the variable alone keeps nixpkgs' Electron (without it, the first run downloads npm's, which doesn't run on NixOS), Quasar and the tests find nixpkgs' Electron through it, and `src-electron` pins npm's `electron` to nixpkgs' version (see `PINS.md`). CI downloads npm's Electron instead.
- CI uses the Node version from `.node-version`, which matches `shell.nix`.
- `shell.nix` also adds `xvfb-run`, so the desktop app's tests run on a virtual display (`pnpm test:electron` runs its Playwright part under `xvfb-run -a`) instead of opening windows on the developer's screen. The tests drop `WAYLAND_DISPLAY`, `XDG_SESSION_TYPE` and the other variables that steer Electron to Wayland from the app's environment, and pass `--ozone-platform=x11`, since Electron 45 would otherwise use Wayland and ignore the virtual X display.
- Playwright runs nixpkgs' browsers (`playwright-driver.browsers`, through `PLAYWRIGHT_BROWSERS_PATH`), because the browsers Playwright downloads don't run on NixOS. So `@playwright/test` is pinned to nixpkgs' `playwright-driver` version (see `PINS.md`). CI downloads Playwright's own browsers instead.

## Alternatives considered

- **A version manager** (nvm, fnm, mise): per-user, not per-repository, and they don't cover non-Node tools.
- **A pinned nixpkgs tarball** (a fixed commit and its sha256): every machine gets the exact same versions, but the pin has to be bumped by hand and lags behind unstable's package updates.
- **The system's `<nixpkgs>`**: no extra download, but it's whatever release the machine runs (e.g. 26.05), which can lag a long way behind (pnpm 11 there, 12 on unstable).
- **A Nix flake**: more reproducible with a lock file, but flakes are still marked experimental. Can be adopted later.
- **Dev containers**: full isolation, but heavier, and less pleasant for day-to-day editing.

## Consequences

- Contributors need Nix, or must install Node 26 and pnpm themselves.
- Nix re-fetches unstable after its cache expires (an hour by default), so tool versions move with unstable, and two machines can briefly differ. `.node-version` and `packageManager` in `package.json` hold the versions CI uses.
- Upgrading Node's major version means updating both `shell.nix` and `.node-version`.
