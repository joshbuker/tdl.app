# Native session tokens

## Context

The web app's session is an `HttpOnly` cookie (see [Server-side sessions](server-side-sessions.md)). The Android and desktop apps can't use it: their origins (`https://localhost`, `tdl://app`) differ from the server's, and the server's CORS doesn't allow credentials. They hold a session token instead, sent as a bearer token and in the first message of the live-update socket (see [Live-update authentication](live-update-authentication.md)).

That token is as good as a password until it's revoked or expires, so it shouldn't sit in plain text where another app, a backup or a copied data folder can read it.

## Decision

Each native app keeps the token in the operating system's protected storage:

- **Android:** the Android Keystore, through `@aparajita/capacitor-secure-storage` (MIT). It encrypts with AES-GCM under a key the Keystore holds. Cloud backups and device-to-device transfers copy none of the app's data: `allowBackup="false"` turns both off up to Android 11 (`backup_rules.xml` excludes everything there too, in case it's ever turned on), and on Android 12 and later, where it only turns off cloud backup, `data_extraction_rules.xml` excludes every domain from both. A copied database would also carry the old phone's device ID, and two devices sharing a sync clock ID breaks convergence.
- **Desktop:** Electron's built-in `safeStorage` (asynchronous methods only), in the main process. The encrypted token is a file in the app's user-data folder. Where the operating system protects nothing (encryption unavailable, or Linux's `basic_text` or unknown backend, where Chromium uses a hard-coded key), or encrypting or writing the file fails (e.g. a locked keyring), the token is kept in memory only and the file is deleted.

On both, a token is saved only once `GET /api/me` has succeeded with it. If saving it fails (on Android, `SecureStorage` throws), the login fails and the app ends the session it just made, so it isn't left behind. A token that can't be read back (the Keystore key is gone, or `safeStorage` won't decrypt) counts as no token: the app shows the stored tasks and asks to log in again, as after an expired session, and never crashes at start.

## Alternatives considered

- **The device database**: simplest, but the token would be in plain text next to the data, readable by anything that can read the database file.
- **`capacitor-secure-storage-plugin`**: about as popular, but it encrypts with RSA and PKCS#1 v1.5 padding, and is still 0.x.
- **Capawesome Secure Preferences**: paid, so it fails the [licence rules](licence-and-pricing.md).
- **`keytar`**: archived.
- **`@napi-rs/keyring`**: a native module, where Electron's built-in `safeStorage` already does the job.

## Consequences

- A lost key (Keystore reset, a new keyring, a copied data folder) means logging in again. Unsynced changes stay on the device and sync after logging in.
- On Linux without a keyring, and in the desktop tests (`--password-store=basic`), the desktop app asks to log in on every launch.
- A memory-only desktop session is never ended: the token is gone when the app quits, but the session stays valid until its 90-day idle expiry. So without a keyring, each launch leaves a stale desktop entry on the devices page (an open item in `docs/open-items.md`).
- One person maintains `@aparajita/capacitor-secure-storage`. If it stalls, `capacitor-secure-storage-plugin` is the fallback.
- The Android plugin pulls in `@capacitor/ios`, `@capacitor/app` and `@capacitor/keyboard` as dependencies.
