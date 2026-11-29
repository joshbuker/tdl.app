# Building the apps

The web, Android and desktop apps are builds of the same client in `apps/client`.

## The server address

`TDL_SERVER_URL` is the server the Android and desktop apps talk to. It is read when you build, and defaults to `https://tdl.app`. The web build ignores it: the web app is served by its server, so it uses its own origin.

```sh
TDL_SERVER_URL=http://localhost:3000 pnpm --filter @tdl/client build
```

## Android

Android work happens in `nix-shell --arg android true`. It adds JDK 21 and the Android SDK (platform 36, build tools 36.0.0 and 35.0.0, platform tools, the emulator and the `android-36` `google_apis` `x86_64` system image) to the usual tools, and sets `ANDROID_HOME`, `JAVA_HOME`, `ANDROID_AVD_HOME` (`.android/avd`, git-ignored) and the Gradle option that makes it use the SDK's own `aapt2` (the one Gradle downloads from Maven doesn't run on NixOS). The default shell stays small without it. The first start downloads several GB.

### The emulator

The emulator needs hardware virtualisation, so `/dev/kvm` must be readable and writable by you. On NixOS, add your user to the `kvm` group (`users.users.<name>.extraGroups = [ "kvm" ];`) and log in again.

Create the device once, then start it:

```sh
avdmanager create avd -n tdl -k "system-images;android-36;google_apis;x86_64"
emulator -avd tdl
```

`adb devices` lists `emulator-5554 device` once it has booted. Add `-no-window -no-audio` to run it without a screen.

### Building and installing

The emulator reaches your computer through `adb reverse`, so the app can use `localhost`. With the server running on port 3000:

```sh
adb reverse tcp:3000 tcp:3000
TDL_SERVER_URL=http://localhost:3000 pnpm --filter @tdl/client exec quasar build -m capacitor -T android --debug
adb install -r apps/client/src-capacitor/android/app/build/outputs/apk/debug/app-debug.apk
```

The debug build allows cleartext HTTP to `localhost` only (its own `network_security_config.xml`); release builds allow HTTPS only. The app's WebView origin is `https://localhost`, which the server accepts for sign-up and sign-in by default (`APP_ORIGINS`), so a server built from this repository works as is. Debug builds can be inspected from `chrome://inspect`, or over `adb forward tcp:9222 localabstract:webview_devtools_remote_<pid>` (the pid is `adb shell pidof app.tdl`).

The app keeps its database (`tdl-app`, native SQLite through `@capacitor-community/sqlite`) in its private storage and its session token in the Android Keystore (`@aparajita/capacitor-secure-storage`). A token that can't be read is treated as no token, and the app asks to log in again. Backups are off (`allowBackup="false"`).

To simulate being offline, remove the tunnel; the app then can't reach the server. Connections that are already open survive the removal, so force-stop the app first (`adb shell am force-stop app.tdl`) and reopen it:

```sh
adb reverse --remove tcp:3000
```

### Why `src-capacitor` is its own install root

Quasar's Capacitor mode keeps its own `package.json` in `apps/client/src-capacitor` and installs there, outside the root workspace. So it has its own `pnpm-workspace.yaml` (with the root's `minimumReleaseAge` and `storeDir`, plus any `allowBuilds` it needs, none today; see `docs/design-decisions/dependency-safety.md`) and its own committed lockfile. `pnpm install` at the root doesn't install it: run `pnpm install:apps`, which runs `pnpm install --frozen-lockfile` in each such root. `pnpm check:licences` and CI's `pnpm audit` cover these roots too.
