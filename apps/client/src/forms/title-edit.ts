import type { Id, Validated } from '@tdl/domain';
import { failureKey } from './account-forms.ts';
import { EditBase } from './edit-base.ts';
import type { TitleDraft, TitleDraftState } from './title-draft.ts';

/** Saves a title; `basedOn` is the operation whose title the typing started from. */
export type SaveTitle<Saved = unknown> = (
  title: string,
  basedOn: Id | null,
) => Promise<Validated<Saved>>;

/** How a save ended: the title as stored, or the translation key of why it was refused. */
export type TitleOutcome = { saved: string } | { refused: string };

/**
 * The box of a title that details can be typed in: a `TitleDraft`, read where the task is. What was
 * typed isn't the title that is stored, so its save returns something (`Saved`) that says what is.
 */
export interface TitleTyping<Saved> extends Pick<TitleDraft, 'text' | 'snapshot' | 'reset'> {
  /** Something in the text is a detail, so the title to save isn't the text. */
  readonly hasDetails: boolean;
  /** A name in it that several lists or tags have waits for the user to pick one, which they can. */
  readonly isWaiting: boolean;
  outcome: (result: Validated<Saved>) => TitleOutcome;
}

/** Why a title wasn't saved while `isWaiting`. */
export const CHOOSE_NAME_KEY = 'titleParts.chooseName';

/**
 * A task's or list's title being edited (TitleField). A rename is one change (Undo spec): what the
 * user types stays here until it's committed (Enter, leaving the field, or the page going away),
 * and is then saved once, held with an Undo notice. Unsaved typing isn't overwritten by changes
 * made elsewhere; without any, the field follows the title, e.g. back again after an Undo.
 *
 * In task detail, details can be typed in it (Natural-language entry spec). The typing is then in
 * its box's `TitleTyping`, and `changed` says when it changes. A title shown there is old text, which
 * nothing is recognized in, with nothing to undo.
 */
export class TitleEdit<Saved = unknown> {
  /** What the field shows. */
  typed: string;
  /** The translation key of the last save's error, or null. */
  error: string | null = null;
  /** The title as stored, as far as this edit knows. */
  private title: string;
  /** The user has typed since the field last matched the stored title. */
  private unsaved = false;
  /** What is being saved, so Enter then leaving the field saves it once. */
  private saving: TitleDraftState | null = null;
  /** The save of `saving`. */
  private running: Promise<void> = Promise.resolve();
  /** The last title `follow` gave while one was being saved, or null: a newer one may have been kept over it. */
  private followed: string | null = null;
  private readonly base = new EditBase();
  private readonly writer: () => Id | null;
  private readonly typing: TitleTyping<Saved> | null;
  /** The title is being shown in the box, which isn't the user typing. */
  private showing = false;

  /** `writer`: the operation behind the stored title now, or null (`Replica.writer`). */
  constructor(title: string, writer: () => Id | null, typing: TitleTyping<Saved> | null = null) {
    this.title = title;
    this.writer = writer;
    this.typing = typing;
    this.typed = title;
    this.show(title);
  }

  /** There is typing that isn't saved. */
  get dirty(): boolean {
    return this.unsaved;
  }

  type(value: string): void {
    this.base.typing(this.typed, this.title, this.writer);
    this.typed = value;
    this.unsaved = true;
  }

  /**
   * What is in the box changed: typed, or undone, dismissed or picked, which count as typing too.
   * Any error was about what was there before.
   */
  changed(): void {
    if (this.typing === null || this.showing) return;
    this.type(this.typing.text);
    this.error = null;
  }

  /** The stored title changed (here or elsewhere): shown unless there's unsaved typing. */
  follow(title: string): void {
    this.title = title;
    if (this.saving !== null) this.followed = title;
    if (this.unsaved) return;
    this.show(title);
    this.error = null;
  }

  /** Escape: drops the unsaved typing and its error, showing the stored title again. */
  cancel(): void {
    this.unsaved = false;
    this.show(this.title);
    this.error = null;
  }

  /**
   * Saves the typed title, if it's unsaved and differs from the stored one. A read-only field
   * can't be typed in, so typing there is from before it turned read-only (e.g. the task was
   * trashed elsewhere meanwhile): it's still saved, so a refusal shows rather than the typing
   * going silently.
   */
  async commit(save: SaveTitle<Saved>): Promise<void> {
    if (!this.unsaved) return;
    const typed = this.snapshot();
    if (this.saving !== null && isSame(typed, this.saving)) {
      await this.running;
      return;
    }
    // An old date deleted and typed again is new, though the text is the stored title.
    if (this.typed === this.title && this.typing?.hasDetails !== true) {
      this.unsaved = false;
      this.show(this.title);
      this.error = null;
      return;
    }
    this.saving = typed;
    this.followed = null;
    this.running = this.store(typed, save);
    await this.running;
  }

  /** Commits, and rejects with the error's key if the title was refused, so it's only in the field. */
  async commitOrFail(save: SaveTitle<Saved>): Promise<void> {
    await this.commit(save);
    if (this.error !== null) throw new Error(this.error);
  }

  private async store(typed: TitleDraftState, save: SaveTitle<Saved>): Promise<void> {
    try {
      const result = await save(typed.text, this.base.current);
      const outcome = this.typing?.outcome(result) ?? asTyped(result, typed.text);
      this.error = 'refused' in outcome ? outcome.refused : null;
      if ('refused' in outcome) return;
      this.title = this.followed ?? outcome.saved;
      // Typing on while it saved stays unsaved.
      if (!isSame(this.snapshot(), typed)) return;
      this.unsaved = false;
      this.show(this.title);
    } finally {
      this.saving = null;
    }
  }

  /**
   * Leaving the field commits it; with nothing unsaved, it shows the stored title. With a name still
   * to choose it saves nothing, as nothing is guessed, and says so.
   */
  async blur(save: SaveTitle<Saved>): Promise<void> {
    if (this.unsaved && this.typing?.isWaiting === true) {
      this.error = CHOOSE_NAME_KEY;
      return;
    }
    await this.commit(save);
    if (!this.unsaved && this.typed !== this.title) this.show(this.title);
  }

  /**
   * The field is going, with its dialog or for another task's: as `blur`, but returns the key of why
   * the typing wasn't saved, to say where it still shows, or null.
   */
  async close(save: SaveTitle<Saved>): Promise<string | null> {
    await this.blur(save);
    return this.unsaved ? this.error : null;
  }

  private show(title: string): void {
    this.typed = title;
    this.showing = true;
    this.typing?.reset(title, true);
    this.showing = false;
  }

  private snapshot(): TitleDraftState {
    return this.typing?.snapshot() ?? { text: this.typed, marks: [], picked: [] };
  }
}

/** How saving a plain text box ended: what is stored is what was typed. */
function asTyped(result: Validated<unknown>, typed: string): TitleOutcome {
  const why = failureKey(result);
  return why === null ? { saved: typed } : { refused: why };
}

/** Whether the same was typed: the text, what counts in it, and which of several a name is. */
const isSame = (a: TitleDraftState, b: TitleDraftState): boolean =>
  JSON.stringify(a) === JSON.stringify(b);
