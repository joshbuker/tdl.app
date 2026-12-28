import type { Id, Validated } from '@tdl/domain';
import { errorKey } from './account-forms.ts';
import { EditBase } from './edit-base.ts';

/** Saves a title; `basedOn` is the operation whose title the typing started from. */
export type SaveTitle = (title: string, basedOn: Id | null) => Promise<Validated<unknown>>;

/**
 * A task's or list's title being edited (TitleField). A rename is one change (Undo spec): what the
 * user types stays here until it's committed (Enter, leaving the field, or the page going away),
 * and is then saved once, held with an Undo notice. Unsaved typing isn't overwritten by changes
 * made elsewhere; without any, the field follows the title, e.g. back again after an Undo.
 */
export class TitleEdit {
  /** What the field shows. */
  typed: string;
  /** The translation key of the last save's error, or null. */
  error: string | null = null;
  /** The title as stored, as far as this edit knows. */
  private title: string;
  /** The user has typed since the field last matched the stored title. */
  private dirty = false;
  /** The title being saved, so Enter then leaving the field saves it once. */
  private saving: string | null = null;
  /** The save of `saving`. */
  private running: Promise<void> = Promise.resolve();
  /** The last title `follow` gave while one was being saved, or null: a newer one may have been kept over it. */
  private followed: string | null = null;
  private readonly base = new EditBase();
  private readonly writer: () => Id | null;

  /** `writer`: the operation behind the stored title now, or null (`Replica.writer`). */
  constructor(title: string, writer: () => Id | null) {
    this.title = title;
    this.writer = writer;
    this.typed = title;
  }

  type(value: string): void {
    this.base.typing(this.typed, this.title, this.writer);
    this.typed = value;
    this.dirty = true;
  }

  /** The stored title changed (here or elsewhere): shown unless there's unsaved typing. */
  follow(title: string): void {
    this.title = title;
    if (this.saving !== null) this.followed = title;
    if (this.dirty) return;
    this.typed = title;
    this.error = null;
  }

  /** Escape: drops the unsaved typing and its error, showing the stored title again. */
  cancel(): void {
    this.typed = this.title;
    this.dirty = false;
    this.error = null;
  }

  /**
   * Saves the typed title, if it's unsaved and differs from the stored one. A read-only field
   * can't be typed in, so typing there is from before it turned read-only (e.g. the task was
   * trashed elsewhere meanwhile): it's still saved, so a refusal shows rather than the typing
   * going silently.
   */
  async commit(save: SaveTitle): Promise<void> {
    const value = this.typed;
    if (!this.dirty) return;
    if (value === this.saving) {
      await this.running;
      return;
    }
    if (value === this.title) {
      this.dirty = false;
      this.error = null;
      return;
    }
    this.saving = value;
    this.followed = null;
    this.running = this.store(value, save);
    await this.running;
  }

  /** Commits, and rejects with the error's key if the title was refused, so it's only in the field. */
  async commitOrFail(save: SaveTitle): Promise<void> {
    await this.commit(save);
    if (this.error !== null) throw new Error(this.error);
  }

  private async store(value: string, save: SaveTitle): Promise<void> {
    try {
      const result = await save(value, this.base.current);
      this.error = result.ok ? null : errorKey(result.errors[0]?.code ?? 'unknown');
      if (!result.ok) return;
      this.title = this.followed ?? value;
      // Typing on while it saved stays unsaved.
      if (this.typed !== value) return;
      this.dirty = false;
      this.typed = this.title;
    } finally {
      this.saving = null;
    }
  }

  /** Leaving the field commits it; with nothing unsaved, it shows the stored title. */
  async blur(save: SaveTitle): Promise<void> {
    await this.commit(save);
    if (!this.dirty) this.typed = this.title;
  }
}
