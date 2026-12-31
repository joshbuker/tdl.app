// Whether something on the page is being pressed, for what must not move under the finger or the
// mouse: a click only comes when it's let go on what it was pressed on.

export interface PressWatch {
  held: () => boolean;
  stop: () => void;
}

/**
 * Watches the presses anywhere on `page` (the window). `released` is told as each one ends: before
 * what was clicked hears of it, so that it finds the page as it then stays, or just after a press
 * that ended without a click.
 */
export function watchPresses(page: EventTarget, released: () => void): PressWatch {
  let held = false;
  let ending: ReturnType<typeof setTimeout> | undefined;

  const start = (): void => {
    clearTimeout(ending);
    held = true;
  };
  const end = (): void => {
    clearTimeout(ending);
    if (!held) return;
    held = false;
    released();
  };
  const endSoon = (): void => {
    clearTimeout(ending);
    // The click, if there is one, comes in the same turn.
    ending = setTimeout(end);
  };
  // The window's own: it also hears the blur of whatever on the page had the focus.
  const endOnLeaving = (event: Event): void => {
    if (event.target === page) end();
  };
  // A tap's mouse events, which take the focus, can come some time after its pointer events.
  const listeners: [string, (event: Event) => void][] = [
    ['pointerdown', start],
    ['mousedown', start],
    ['pointerup', endSoon],
    ['mouseup', endSoon],
    ['pointercancel', endSoon],
    ['click', end],
    // The page may never hear it let go: a menu opened, or another window came to the front.
    ['contextmenu', end],
    ['blur', endOnLeaving],
    // Nor may it have: then the first key typed says so.
    ['keydown', end],
  ];
  // While they go down the page, as what's pressed may keep them from coming back up.
  for (const [type, listener] of listeners) page.addEventListener(type, listener, true);

  return {
    held: () => held,
    stop() {
      clearTimeout(ending);
      held = false;
      for (const [type, listener] of listeners) page.removeEventListener(type, listener, true);
    },
  };
}
