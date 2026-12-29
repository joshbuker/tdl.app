/** How long to wait for another page to let go of the database's files, and how often to look. */
const GIVE_UP_MS = 5000;
const RETRY_MS = 100;

/** SQLite Wasm's `installOpfsSAHPoolVfs`, with the options used here. */
export type InstallPool<T> = (options: {
  name: string;
  preserveOnInitFailure: boolean;
  forceReinitIfPreviouslyFailed: boolean;
}) => Promise<T>;

const realTime = {
  now: () => performance.now(),
  wait: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
};

/**
 * Opens the pool of files the database lives in. Only one page can have them open, and one that is
 * being closed or reloaded can let go of the tab lock before its worker lets go of the files, so
 * this tries again for a while. SQLite deletes the whole pool after a failed try unless told not
 * to, which would lose changes that haven't synced.
 */
export async function openPool<T>(
  install: InstallPool<T>,
  name: string,
  time: { now: () => number; wait: (ms: number) => Promise<void> } = realTime,
): Promise<T> {
  const start = time.now();
  for (;;) {
    try {
      return await install({
        name,
        preserveOnInitFailure: true,
        forceReinitIfPreviouslyFailed: true,
      });
    } catch (error) {
      const inUse = error instanceof DOMException && error.name === 'NoModificationAllowedError';
      if (!inUse || time.now() - start >= GIVE_UP_MS) throw error;
      await time.wait(RETRY_MS);
    }
  }
}
