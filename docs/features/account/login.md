# Login

Status: Proposed
Release: v1
Related: [Sign up](sign-up.md), [Multi-factor authentication](multi-factor-authentication.md), [Change password](change-password.md), [Choose a server](choose-server.md)

## Summary

The user logs in with a username and password, and can log out.

## Design intent

#2 and #3 used sessions stored on the server, so logging out (or revoking a lost device) actually ends the session rather than waiting for a token to expire. Repeated failed logins lock the account temporarily.

## Rules

- Login uses a username or email address with a password, or a passkey without a password (see [Multi-factor authentication](multi-factor-authentication.md)). Usernames and email addresses are both unique, so either one identifies the account.
- If the user has multi-factor authentication set up, a second step is required (see [Multi-factor authentication](multi-factor-authentication.md)).
- A user who forgot their password can reset it with a link sent to their email address. The link is single use and expires after an hour. Resetting the password logs out every session. From v2, recovery works as described in [End-to-end encryption](../app/end-to-end-encryption.md) instead.
- Wrong credentials are rejected without saying which one was wrong.
- Repeated failed attempts slow down further attempts, per account and per network address, with increasing delays. The account is never locked outright, so nobody can lock someone else out by guessing.
- Each device has its own session, which lasts until it logs out or is revoked, and expires after 90 days without syncing. Settings list every logged-in device with when it last synced, and the user can revoke any of them (see [Server-side sessions](../../design-decisions/server-side-sessions.md)).
- A revoked device deletes its local data, including changes that haven't synced, as soon as it next reaches the server, in case it was lost or stolen. A session that expires, or that ends for any other reason, keeps the device's data and unsynced changes, and asks the user to log in again.
- Logging out ends the session on the server. A logged-out session can't be reused.
- Logging out clears local data even if the server can't be reached. If there are changes that haven't synced yet, the app first tries to sync them, for at most 5 seconds, so a change made just before doesn't cause a warning. If any are left, the user is warned and chooses: log in again so they sync (or, if still logged in, stay so they sync), or discard them and log out. What the user has typed but not saved yet is saved first, so it counts; if it can't be saved, it counts as a change that would be lost.
- The app waits at most 5 seconds for the server to end the session, showing that it is logging out. If a sharing change is still held for Undo, it is sent first, with its own limit of 5 seconds. If the device's data can't be deleted, the app says so and the user can log out again. Logging in again instead finishes deleting it first, so changes the user chose to discard don't sync.
- A logout that couldn't finish, because the server didn't answer or the device's data couldn't be deleted, is finished the next time the app starts, before anything else. The login page shows meanwhile. Logging in first finishes it too, so if the server still can't be reached, logging in fails as it would anyway.
- Pages other than login require being logged in.
- A logged-in user who opens the login or sign-up page is taken to their tasks.
- When a session expires while the app is open, a login dialog appears over the current page instead of going to the login page. Changes made meanwhile keep being saved on the device, and sync once the user logs back in.
- The apps keep the session token in the operating system's protected storage. Where there is none (e.g. a Linux desktop without a keyring), the desktop app doesn't save it, so after a restart it shows the stored tasks and asks to log in again. The desktop app does the same when the protected storage is there but refuses to save the token (e.g. a locked keyring). If the token can't be saved on a phone, logging in fails, and the session it made is ended rather than left behind.

## Scenarios

### Log in

- Given a user "alice" with a known password
- When she logs in with those credentials
- Then she sees her tasks

### Log in with email

- Given "alice" has the email alice@example.com
- When she logs in with alice@example.com and her password
- Then she sees her tasks

### Wrong password

- When a user logs in with the wrong password
- Then login fails with a generic message

### Reset a forgotten password

- Given "alice" forgot her password
- When she asks for a reset link and sets a new password from the email
- Then she can log in with the new password, and her tasks are there
- And her other sessions are logged out

### Not logged in

- Given the user is not logged in
- When they open any page
- Then they are taken to the login page

### Already logged in

- Given "alice" is logged in
- When she opens the login page or the sign-up page
- Then she is taken to her tasks

### Session expires in place

- Given "alice" is editing "Paint fence" and her session expires
- When she logs in again through the dialog that appears
- Then she is still on "Paint fence", and her changes are kept and synced

### Revoke a lost device

- Given "alice" is logged in on her phone and laptop
- When she revokes her phone from her laptop's settings
- Then her phone is logged out and stops syncing
- And the next time the phone reaches the server, it deletes its local data, including changes that hadn't synced

### Log out

- Given a logged-in user
- When they log out
- Then they are on the login page and the old session no longer works

### Log out right after a change

- Given "alice" is logged in and online
- When she adds "Paint fence" and logs out at once
- Then she is logged out without a warning, and "Paint fence" is on her other device

### Log out with unsynced changes

- Given "alice"'s session has expired, and she edited "Paint fence" since it last synced
- When she logs out
- Then she is warned that the change to "Paint fence" hasn't synced, and offered to log in again or discard it

### Discard unsynced changes

- Given "alice" is warned about unsynced changes while logging out
- When she chooses to discard them
- Then she is logged out, and her device's data is deleted

### Log in again to keep unsynced changes

- Given "alice" is warned about unsynced changes while logging out, after her session expired
- When she chooses to log in again, and does
- Then her changes sync, and she is still logged in

### Logging out offline is finished later

- Given "alice" logs out in a browser while the server can't be reached
- When she opens the app again once the server answers
- Then the login page shows, and the session no longer works

### Discarded changes never come back

- Given "alice" chose "Discard and log out", and deleting the device's data failed
- When the app is restarted and she logs in again
- Then the discarded changes are gone, and never sync

### Desktop without protected storage

- Given the desktop app runs where the operating system has no protected storage
- And "alice" is logged in with a task "Paint fence"
- When she closes the app and opens it again
- Then she sees "Paint fence"
- And she is asked to log in again
