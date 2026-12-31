# Building the apps

The web, Android and desktop apps are builds of the same client in `apps/client`.

## The server address

`TDL_SERVER_URL` is the server the Android and desktop apps talk to. It is read when you build, and defaults to `https://tdl.app`. The web build ignores it: the web app is served by its server, so it uses its own origin.

```sh
TDL_SERVER_URL=http://localhost:3000 pnpm --filter @tdl/client build
```

## Android

Android work happens in `nix-shell --arg android true`. It adds JDK 21 and the Android SDK (platform 36, build tools 36.0.0 and 35.0.0, platform tools, the emulator and the `android-36` `google_apis` `x86_64` system image) to the usual tools, and sets `ANDROID_HOME`, `JAVA_HOME`, `ANDROID_AVD_HOME` (`.android/avd`, git-ignored) and the Gradle option that makes it use the SDK's own `aapt2` (the one Gradle downloads from Maven doesn't run on NixOS). The default shell stays small without it. The first start downloads several GB.

Nix can hang on a dead connection during that download, despite its 5-minute limit for stalled downloads. If nothing happens for several minutes, stop it with Ctrl+C and run the same command again: parts that finished are kept.

### The emulator

The emulator needs hardware virtualisation, so `/dev/kvm` must be readable and writable by you. On NixOS, add your user to the `kvm` group (`users.users.<name>.extraGroups = [ "kvm" ];`) and log in again.

Create the device once, then start it:

```sh
avdmanager create avd -n tdl -k "system-images;android-36;google_apis;x86_64"
emulator -avd tdl
```

`adb devices` lists `emulator-5554 device` once it has booted. Add `-no-window -no-audio` to run it without a screen.

If the window is slow, or the desktop keeps saying it isn't responding, the emulator may be drawing the screen on the processor (its log says "Switching to software rendering"). Start it on the graphics card, with more memory and cores:

```sh
emulator -avd tdl -gpu host -cores 6 -memory 4096
```

If the desktop still offers to quit it, choose to wait: the emulator's window doesn't answer GNOME's check even when it's running well.

### Building and installing

The emulator reaches your computer through `adb reverse`, so the app can use `localhost`. With the server running on port 3000:

```sh
adb reverse tcp:3000 tcp:3000
TDL_SERVER_URL=http://localhost:3000 pnpm --filter @tdl/client exec quasar build -m capacitor -T android --debug
adb install -r apps/client/src-capacitor/android/app/build/outputs/apk/debug/app-debug.apk
```

The debug build allows cleartext HTTP to `localhost` only (its own `network_security_config.xml`); release builds allow HTTPS only. The app's WebView origin is `https://localhost`, which the server accepts for sign-up and sign-in by default (`APP_ORIGINS`), so a server built from this repository works as is. Debug builds can be inspected from `chrome://inspect`, or over `adb forward tcp:9222 localabstract:webview_devtools_remote_<pid>` (the pid is `adb shell pidof app.tdl`).

The app keeps its database (`tdl-app`, native SQLite through `@capacitor-community/sqlite`) in its private storage and its session token in the Android Keystore (`@aparajita/capacitor-secure-storage`). A token that can't be read is treated as no token, and the app asks to log in again. Cloud backups and device-to-device transfers are off: `allowBackup="false"` covers Android 11 and older (and `res/xml/backup_rules.xml`, `android:fullBackupContent`, repeats it there), and `res/xml/data_extraction_rules.xml` (`android:dataExtractionRules`) excludes everything on Android 12 and later, where `allowBackup` no longer stops a device transfer. The database runs with `PRAGMA secure_delete = ON`, so wiped data doesn't linger in the file.

To simulate being offline, remove the tunnel; the app then can't reach the server. Connections that are already open survive the removal, so force-stop the app first (`adb shell am force-stop app.tdl`) and reopen it:

```sh
adb reverse --remove tcp:3000
```

Stopping the server instead (`docker compose stop server`) takes every device offline at once. The sync status keeps showing the last sync's result until the app next tries to sync, so it reads "Synced" until you make a change, then "Offline".

### Why `src-capacitor` is its own install root

Quasar's Capacitor mode keeps its own `package.json` in `apps/client/src-capacitor` and installs there, outside the root workspace. So it has its own `pnpm-workspace.yaml` (with the root's `minimumReleaseAge` and `storeDir`, plus any `allowBuilds` it needs, none today; see `docs/design-decisions/dependency-safety.md`) and its own committed lockfile. `pnpm install` at the root doesn't install it: run `pnpm install:apps`, which runs `pnpm install --frozen-lockfile` in each such root. `pnpm check:licences` and CI's `pnpm audit` cover these roots too.

## Desktop

The desktop app is Quasar's Electron mode, in `apps/client/src-electron`. The default `nix-shell` provides nixpkgs' Electron (`ELECTRON_OVERRIDE_DIST_PATH`), because the one npm downloads doesn't run on NixOS.

```sh
pnpm --filter @tdl/client exec quasar dev -m electron   # development, with hot reload
TDL_SERVER_URL=http://localhost:3000 pnpm --filter @tdl/client desktop   # build, then run the built app
```

`desktop` runs `quasar build -m electron --skip-pkg`, then starts the result with npm's `electron` launcher (which runs nixpkgs' binary). Packaging installers (`quasar build -m electron` without `--skip-pkg`) is for CI or other machines and isn't covered here: Quasar copies `src-electron/pnpm-workspace.yaml` into `dist/electron/UnPackaged`, where its relative `storeDir` points at `apps/client/.pnpm-store`, so packaging would need it adjusted.

### Testing the desktop app

```sh
pnpm test:electron
```

It builds the app for `http://127.0.0.1:3917`, starts the test server there (Postgres in Docker, as for `pnpm test:e2e`), and runs the Playwright tests in `apps/client/e2e-electron`, each launching the built app in Electron with a fresh data folder (`TDL_USER_DATA`). The Playwright part runs under `xvfb-run -a` (in the default `nix-shell`, and on CI's runners), so the windows open on a virtual display, not your screen. Electron 45 picks Wayland whenever `WAYLAND_DISPLAY` is set, or `XDG_SESSION_TYPE` is `wayland` (it then finds the session's socket, `$XDG_RUNTIME_DIR/wayland-0`, itself), even under `xvfb-run`; so the tests also drop those variables (and `NIXOS_OZONE_WL`, `ELECTRON_OZONE_PLATFORM_HINT`) from the app's environment and pass `--ozone-platform=x11`.

To run `quasar dev -m electron` or `desktop` headless (to check something without a window on your screen), do the same yourself. Either take every route to Wayland away:

```sh
env -u WAYLAND_DISPLAY -u XDG_SESSION_TYPE -u NIXOS_OZONE_WL -u ELECTRON_OZONE_PLATFORM_HINT \
  XDG_RUNTIME_DIR="$(mktemp -d)" xvfb-run -a pnpm --filter @tdl/client exec quasar dev -m electron
```

The empty `XDG_RUNTIME_DIR` leaves no Wayland socket to find, but it also hides the keyring's session services, so `safeStorage` falls back as if there were no keyring. To check something that needs the keyring, keep `XDG_RUNTIME_DIR`, unset the same variables, and start Electron with `--ozone-platform=x11` (e.g. `pnpm -C apps/client/src-electron exec electron ../dist/electron/UnPackaged --ozone-platform=x11` under `xvfb-run -a` after a build); `quasar dev` starts Electron itself, so it can't be given the flag. The tests always pass `--password-store=basic`, so they never touch your keyring, and keep Chromium's sandbox on. They replace `shell.openExternal` in the main process, so links never open your browser. Results go to `reports/playwright-electron.json`, which `pnpm check:scenarios` reads.

Under `--password-store=basic`, or with no keyring, `safeStorage` protects nothing, so the desktop app keeps its session token in memory only and asks to log in again on every launch. That's expected, not a lost session.

On CI they use npm's Electron. Ubuntu 24.04's AppArmor stops Electron's sandbox from starting, so CI first allows unprivileged user namespaces (`kernel.apparmor_restrict_unprivileged_userns=0`) rather than turning the sandbox off.

### Why `src-electron` is its own install root

Like `src-capacitor`, it has its own `package.json`, `pnpm-workspace.yaml` (the root's `minimumReleaseAge` and `storeDir`; no `allowBuilds`, since npm's `electron` has no install script and downloads its binary the first time it's required, unless `ELECTRON_OVERRIDE_DIST_PATH` points elsewhere) and committed lockfile. `electron` and `@electron/packager` are in `devDependencies`: anything in `dependencies` would become an external of the main bundle and be written into `UnPackaged/package.json`. `pnpm install:apps`, `pnpm check:licences` and CI's `pnpm audit` cover it; the blocking audit runs without `--prod` here, since everything in this root is a `devDependency` and `electron` ships.
