// Where focus goes when a dialog closes (WCAG 2.2: focus moves back when it closes): to what
// opened it, or, when that has left the page (say the empty state's + Add task, gone once the
// first task is added), to the first fallback still on the page.

/** The parts of an element this needs. */
export interface Focusable {
  isConnected: boolean;
  focus: () => void;
}

/** Focuses `opener` if it's on the page, otherwise the first of `fallbacks()` that is. */
export function returnFocus(
  opener: Focusable | null,
  fallbacks: () => readonly (Focusable | null)[],
): void {
  if (opener?.isConnected === true) {
    opener.focus();
    return;
  }
  fallbacks()
    .find((candidate) => candidate?.isConnected === true)
    ?.focus();
}
