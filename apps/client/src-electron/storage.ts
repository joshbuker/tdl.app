// The desktop's database, or, when it can't be opened, a stand-in that refuses every query. No
// Electron import, so Vitest tests it. The app still starts and its window shows the "couldn't
// start" page, as the Platforms spec says, rather than the main process crashing.
import type { SqlDriver } from '@tdl/device-store';

/**
 * Opens the database with `open`. If that throws, the returned driver rejects every call with
 * `storage-unavailable`, and `error` holds why (for the log).
 */
export function openStorage(open: () => SqlDriver & { close(): void }): {
  driver: SqlDriver;
  error: unknown;
  close(): void;
} {
  try {
    const driver = open();
    return { driver, error: undefined, close: () => driver.close() };
  } catch (error) {
    const unavailable = (): Promise<never> => Promise.reject(new Error('storage-unavailable'));
    return { driver: { exec: unavailable, batch: unavailable }, error, close: () => undefined };
  }
}
