# Title box: our own editable element

## Context

While a task's title is typed, the dates, lists and tags recognized in it show as filled cells ([Natural-language entry](../features/tasks/natural-language-entry.md)). The author chose their look on 2026-12-30: real padding inside each cell and a gap between two, so they are easy to tell apart and to press ([wireframe](../superpowers/specs/wireframes/2026-12-30-recognized-words-cells.html)). Pressing a cell, or Backspace in it, turns it back into text, and typing in it again makes it count again.

An ordinary text box can't draw this. A colored copy of the text behind it can only color the letters where they already are, as padding would move them out of line with the real ones.

## Decision

The title is one element of our own with `contenteditable="plaintext-only"`, with no editor library. The create dialog and task detail use the same one.

- **It only ever holds plain text,** with the recognized words wrapped in `<mark>`. The browser refuses formatting, and we put in pasted and dropped text ourselves, as plain text on one line.
- **What each character counts as is kept beside the text** (`forms/title-draft.ts`): old, newly typed, or dismissed. That is what allows dismissing one part, and leaving an old title's words alone.
- **It has its own undo list,** as redrawing the cells breaks the browser's. Undo also brings back which words were cells.
- **While a phone keyboard or input method is composing a word, nothing is redrawn,** as that would interrupt it. The cell appears when the word is finished.
- `TitleBox.vue` only passes typing on and draws. Reading and drawing the element is in `shell/editable-text.ts`, and what the keys do is in `forms/title-keys.ts`.

A prototype was checked on 2026-12-30 on desktop and in the Android emulator (Android 16, in Chrome, with Google's keyboard, by tapping its keys). Typing, autocorrect, suggestions, the first Backspace dismissing without losing a letter, holding Backspace, tapping cells, copying and the long-press menu all worked. Google's keyboard selects a word before it replaces it, so Backspace only dismisses when nothing is selected.

## Alternatives considered

- **An ordinary text box with a colored copy behind it:** phone keyboards and undo work by themselves, but the cells can't have padding or a gap.
- **An editor library:** a new dependency for one line of text, and each has its own model of a document, where we need a plain string and places in it.

The libraries, compared on 2026-12-30:

| Library | Licence | Downloads/week | Notes |
| --- | --- | --- | --- |
| **CodeMirror 6** (`@codemirror/view`) | MIT | 25.8 million | **The fallback.** Works on a plain string and offsets, as we do. No advisories. Recent releases fixed marks around words being composed, and selecting by dragging on Android |
| ProseMirror (`prosemirror-view`) | MIT | 47.3 million | The next fallback. While a word is being composed on Android, it holds back styling near the cursor on purpose |
| Tiptap (`@tiptap/core`) | MIT | 42.7 million | ProseMirror inside, with 978 open issues |
| Lexical | MIT | 8.2 million | Still 0.x, with 260 releases in a year |
| Trix | not noted | 389,000 | 9 past advisories |
| Squire (`squire-rte`) | not noted | 82,000 | Far less used than the others |
| Quill | not noted | not noted | A known vulnerability, and no release in a year |
| CKEditor 5 | not MIT | not noted | Fails our [licence rules](licence-and-pricing.md) |
| `highlightable-input`, `vue-highlightable-input`, `@skyastrall/mentions-vue`, `slate-vue3` | not noted | barely used | Too few users to rely on |

## Consequences

- Nothing to install or update, and full control over the cells, dismissing and undo.
- The caret, undo, paste, drop and composing are ours to get right. `e2e/title-details.test.ts` covers them in Chromium. Safari and Firefox haven't been tried.
- Swipe typing, voice typing, keyboards other than Google's and a real phone are still to check ([Open items](../open-items.md)). If the box fails there in a way we can't fix, move to CodeMirror 6.
- Browser tests can't read a title with `toHaveValue`, as the element has no value. `expectTitle` in `e2e/fixtures.ts` does it.
