/** How long an action waits for a save. One that takes longer is given up on, so no button is stuck. */
export const SAVE_WAIT_LIMIT_MS = 2000;

/**
 * The saves of a task's title in task detail. Leaving the title saves it, with the dates, tags and
 * list typed in it, and the press that left it may be on something that goes by those: completing a
 * task that now repeats, or its tags. A change shows in the task only once it's stored, so such an
 * action waits here for it. If the save is refused or fails, the action goes by the task as it is.
 */
export class TitleSaves {
  private readonly running = new Set<Promise<void>>();
  /** The actions that are waiting, by name. */
  private readonly waiting = new Set<string>();

  /** Notes a save that has begun, and returns it. */
  track(save: Promise<void>): Promise<void> {
    const ended = save
      .catch(() => undefined) // Whoever saves is told.
      .then(() => {
        this.running.delete(ended);
      });
    this.running.add(ended);
    return save;
  }

  /**
   * Runs `action` once no save is running: at once if none is. While it waits, another with the same
   * `name` is dropped, as it's a second press on the same thing.
   */
  async whenSaved(name: string, action: () => void | Promise<void>): Promise<void> {
    if (this.running.size > 0) {
      if (this.waiting.has(name)) return;
      this.waiting.add(name);
      await this.ended();
      this.waiting.delete(name);
    }
    await action();
  }

  /** Once the saves running now have ended, or the limit has passed. */
  private async ended(): Promise<void> {
    const saves = [...this.running];
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, SAVE_WAIT_LIMIT_MS);
    });
    await Promise.race([Promise.all(saves), limit]);
    clearTimeout(timer);
    for (const save of saves) this.running.delete(save);
  }
}
