// Whether something on the page is being pressed, for what must not move under the finger or the
// mouse: a click only comes when it's let go on what it was pressed on.

export interface PressWatch {
  held: () => boolean;
  /**
   * Runs `action` once the press is over, before what was clicked hears of it, or now if nothing is
   * being pressed. For what would move the page.
   */
  afterPress: (action: () => void) => void;
  stop: () => void;
}

/**
 * How long after a finger is let go its click may still come. On Android the tap's mouse events and
 * its click came 16 to 20 ms later. This is only for a touch that gets none, such as a swipe where
 * nothing scrolls.
 */
const TOUCH_CLICK_LIMIT_MS = 500;

/**
 * Watches the presses anywhere on `page` (the window). `released` is told as each one ends: before
 * what was clicked hears of it, so that it finds the page as it then stays, or just after a press
 * that ended without a click.
 */
export function watchPresses(
  page: EventTarget,
  released: () => void = () => undefined,
): PressWatch {
  let held = false;
  /** The last press was by a finger, whose mouse events say nothing of it. */
  let byTouch = false;
  let waiting: (() => void)[] = [];
  let ending: ReturnType<typeof setTimeout> | undefined;

  const start = (): void => {
    clearTimeout(ending);
    held = true;
  };
  const startPointer = (event: Event): void => {
    byTouch = (event as PointerEvent).pointerType === 'touch';
    start();
  };
  const end = (): void => {
    clearTimeout(ending);
    if (!held) return;
    held = false;
    released();
    const actions = waiting;
    waiting = [];
    for (const action of actions) action();
  };
  const endSoon = (): void => {
    clearTimeout(ending);
    // The click, if there is one, comes in the same turn.
    ending = setTimeout(end);
  };
  const letGo = (): void => {
    if (!byTouch) {
      endSoon();
      return;
    }
    // Buttons take the focus as the finger is let go, before the click. If the press ended then, the
    // page would move and the click would be on something else.
    clearTimeout(ending);
    ending = setTimeout(end, TOUCH_CLICK_LIMIT_MS);
  };
  // The window's own: it also hears the blur of whatever on the page had the focus.
  const endOnLeaving = (event: Event): void => {
    if (event.target === page) end();
  };
  const listeners: [string, (event: Event) => void][] = [
    ['pointerdown', startPointer],
    ['mousedown', start],
    ['pointerup', letGo],
    ['mouseup', letGo],
    // It became a scroll, which gets no click.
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
    afterPress(action) {
      if (held) waiting.push(action);
      else action();
    },
    stop() {
      clearTimeout(ending);
      held = false;
      waiting = [];
      for (const [type, listener] of listeners) page.removeEventListener(type, listener, true);
    },
  };
}
