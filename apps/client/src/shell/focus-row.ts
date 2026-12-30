/** What opened a dialog may have gone with the page it was on: focus then goes to the page's filters. */
export function focusRowIfLost(): void {
  const focused = document.activeElement;
  if (focused !== null && focused !== document.body) return;
  document.querySelector<HTMLElement>('.quick-filters button')?.focus();
}
