// The app's idea of "now" and "today": it moves on at each minute boundary, when the app becomes
// visible again (timers stop while a device sleeps), and today follows the account's time zone as
// it changes. No Vue and no DOM: the app wires in the timers and the page's visibility.
import { todayIn } from '@tdl/domain';

export interface MinuteClock {
  /** The current minute, as an instant. */
  now(): Temporal.Instant;
  /** Today's date in the account's time zone, read when asked, so a zone change shows at once. */
  today(): Temporal.PlainDate;
  /** Reads the time again, and calls `changed` when the minute has moved on. */
  refresh(): void;
  stop(): void;
}

export interface MinuteClockOptions {
  /** The account's time zone. */
  zone: () => string;
  /** The real time: `Temporal.Now.instant` in the app. */
  now: () => Temporal.Instant;
  timers: { set(fn: () => void, ms: number): unknown; clear(handle: unknown): void };
  /** Calls the listener when the page becomes visible; returns the way to stop listening. */
  onVisible: (listener: () => void) => () => void;
  /** Called when `now()` moves on. */
  changed: () => void;
}

const MINUTE_MS = 60_000;

function minuteOf(instant: Temporal.Instant): Temporal.Instant {
  return Temporal.Instant.fromEpochMilliseconds(
    Math.floor(instant.epochMilliseconds / MINUTE_MS) * MINUTE_MS,
  );
}

export function createMinuteClock(options: MinuteClockOptions): MinuteClock {
  let current = minuteOf(options.now());
  let handle: unknown = null;

  const schedule = (): void => {
    if (handle !== null) options.timers.clear(handle);
    const wait = MINUTE_MS - (options.now().epochMilliseconds % MINUTE_MS);
    handle = options.timers.set(refresh, wait);
  };

  function refresh(): void {
    const next = minuteOf(options.now());
    const moved = !next.equals(current);
    current = next;
    schedule();
    if (moved) options.changed();
  }

  const stopListening = options.onVisible(refresh);
  schedule();

  return {
    now: () => current,
    today: () => todayIn(options.zone(), current),
    refresh,
    stop: () => {
      if (handle !== null) options.timers.clear(handle);
      handle = null;
      stopListening();
    },
  };
}
