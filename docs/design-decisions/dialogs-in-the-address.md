# Dialogs in the address

## Context

Task detail opens as a dialog over whatever page the user was on, and search will too ([Edit a task](../features/tasks/edit-task.md), [Search tasks](../features/tasks/search-tasks.md)). The spec asks for the address to follow the open task, so reloading or sharing it opens the same task over the same page, the browser's Back works, and Back inside the dialog walks back along the linked tasks the user chose. Closing must return to the page as it was, scrolled where it was. The slice had a separate task page at `/tasks/:id`, which lost the page behind it.

## Decision

- **The dialog is a query on any page's address:** `?task=<id>` or `?search=<text>` (`apps/client/src/shell/dialogs.ts`). The page's own path stays, so the page renders behind the dialog, and an address with a dialog can be reloaded or shared.
- **Each move in the dialog is a history entry** whose history state carries `dialogDepth` (0 for the first task, one more per linked task chosen) and `dialogOverPage` (whether the entry before the first task is the page it opened over). The dialog's Back is the browser's back, and shows when `dialogDepth > 0`.
- **Close goes back past the dialog's entries** (`dialogDepth + 1`) to the page entry, so the page is exactly as it was. When the dialog came with the address (a pasted link, a typed address), there is no page entry behind it: Close goes back to its first task, then replaces the address with the same one without the dialog.
- **`/tasks/:id` stays as a task's link**, and redirects to the page the app starts on with `?task=<id>`. Copy link gives that form.
- **Opening or closing a dialog doesn't scroll the page:** the router keeps the scroll position when only the query changes.

## Alternatives considered

- **A route per dialog** (`/presets/inbox/list/tasks/:id`, nested): every page's route would need a child for every dialog, and a search dialog over any page would double them again.
- **Dialog state only in memory:** reloading or sharing loses the task, and the browser's Back leaves the page instead of the dialog.
- **Close as `router.replace` without the dialog:** leaves the dialog's entries in the history, so the browser's Back would reopen them.

## Consequences

- Any page link must keep the query it doesn't own: `withDialog` keeps the page's other query values.
- Quasar dialogs bound to the address need `no-route-dismiss`, or the route change that opens a linked task would close them.
- On Android (Capacitor), Quasar's own back-button handling closes any open dialog. While task detail is open, a `backButton` listener from `@capacitor/app` (already a dependency of the Capacitor app) takes over and goes back one entry instead, so the hardware back button walks back along the linked tasks and closes the dialog from the first one, as the spec says (author, 2026-12-23). Quasar's handling stays for other dialogs.
- Copy link uses the server's address (which also serves the web app), not the app's own origin, which is `https://localhost` on Android and `tdl://app` on the desktop.
