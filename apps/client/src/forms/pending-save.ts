/** A save that waits for typing to pause, and can be made at once (e.g. when leaving the page). */
export interface PendingSave<T> {
  /** Replaces the pending value, and restarts the wait. */
  schedule(value: T): void;
  /** Saves the pending value now, if there is one. If that fails, it rejects, and the value stays pending. */
  flush(): Promise<void>;
  /**
   * Whether a value (one that `match`es, if given) is waiting to be saved or being saved: while
   * it is, the field's own saves coming back through the state mustn't overwrite newer typing.
   */
  busy(match?: (value: T) => boolean): boolean;
}

/** Calls `save` with the last scheduled value, `delayMs` after the last `schedule`, or on `flush`. */
export function createPendingSave<T>(
  save: (value: T) => Promise<void>,
  delayMs: number,
): PendingSave<T> {
  let pending: { value: T } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const saving: { value: T }[] = [];

  const flush = async (): Promise<void> => {
    clearTimeout(timer);
    if (pending === null) return;
    const entry = pending;
    pending = null;
    saving.push(entry);
    try {
      await save(entry.value);
    } catch (error) {
      // Still unsaved: the next flush tries again, unless there's newer typing to save instead.
      pending ??= entry;
      throw error;
    } finally {
      saving.splice(saving.indexOf(entry), 1);
    }
  };

  return {
    schedule(value) {
      pending = { value };
      clearTimeout(timer);
      timer = setTimeout(() => {
        flush().catch((error: unknown) => {
          console.error(error);
        });
      }, delayMs);
    },
    flush,
    busy(match = () => true) {
      return (
        (pending !== null && match(pending.value)) || saving.some((entry) => match(entry.value))
      );
    },
  };
}
