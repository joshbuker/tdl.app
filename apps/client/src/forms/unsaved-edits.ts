/**
 * The open editors' typing that isn't saved yet, so logging out can save it before it counts what
 * hasn't synced. Editors register through `useSaveWhenHidden`.
 */
export class UnsavedEdits {
  private readonly saves = new Set<() => Promise<void>>();

  /** Registers an editor's save, which rejects if its text couldn't be saved. Returns a function that removes it. */
  add(save: () => Promise<void>): () => void {
    this.saves.add(save);
    return () => {
      this.saves.delete(save);
    };
  }

  /** Saves what's typed in every editor. Returns how many couldn't be saved. */
  async saveAll(): Promise<number> {
    const saved = await Promise.allSettled([...this.saves].map(async (save) => save()));
    return saved.filter((result) => result.status === 'rejected').length;
  }
}

/** The app's editors. */
export const unsavedEdits = new UnsavedEdits();
