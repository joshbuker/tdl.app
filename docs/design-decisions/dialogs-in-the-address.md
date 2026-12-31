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
- On Android (Capacitor), the app handles the back button or gesture itself, through a `backButton` listener from `@capacitor/app` (already a dependency of the Capacitor app; `boot/back-button.ts`, with the decision in `shell/back-button.ts`). Quasar's own handling is turned off (`capacitor.backButton: false`), because it leaves the dialogs in the address open: they set `no-route-dismiss`. The menu of lists or tags that opens while a name is typed in a title ([Natural-language entry](../features/tasks/natural-language-entry.md)) closes first, and what was typed stays: it isn't one of Quasar's menus and doesn't have focus, so it names itself with `data-back-layer="name-menu"`, and Back sends it a `close-name-menu` event instead of Escape, which goes to the window, where the title wouldn't see it. Back closes a dialog or menu open over one of them (share, a picker, ⋯) on its own; otherwise, in task detail after moving to a linked task, it goes back one task, as the dialog's Back button does; otherwise it closes the dialog (task detail, the create dialog or search) as its Close button does. With no dialog open it goes back a page, and with no page to go back to it leaves the app (`minimizeApp`, as Android does by default, so a held change keeps its notice). The topmost dialog, menu or tooltip is the last one Quasar mounted that isn't closing. A dialog without a backdrop (`seamless`, such as the "session ended" bar) doesn't count, since Quasar doesn't give it Escape and Back would otherwise do nothing while it shows. The topmost one is closed by sending Escape, which Quasar gives to the topmost one, so a persistent dialog stays open, as before. What Back does in task detail was confirmed by the author on 2026-12-23.
- Copy link uses the server's address (which also serves the web app), not the app's own origin, which is `https://localhost` on Android and `tdl://app` on the desktop.
