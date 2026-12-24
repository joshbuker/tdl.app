import { validateTaskInput, type Validated } from '@tdl/domain';
import { errorKey } from './account-forms.ts';

/** How a submit ended: the task was created, the box was refused as typed, or creating failed. */
export type SubmitResult = 'created' | 'invalid' | 'failed';

/**
 * The create dialog's box: a title and notes, added as a new task (Create a task spec). A title
 * that can't be added (blank, or over 500 characters) stays with its error. Otherwise the box
 * empties at once, ready for the next task, and the tasks are created one after another, in the
 * order they were added, however quickly they're typed. If creating fails, the title and notes come
 * back with the error, unless something new has been typed.
 */
export class CreateEntry<T = void> {
  title = '';
  notes = '';
  /** The translation key of the error to show, or null. */
  error: string | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  /** `create` makes the task; `target` is what `submit` was given, e.g. the list chosen then. */
  constructor(
    private readonly create: (
      title: string,
      notes: string,
      target: T,
    ) => Promise<Validated<unknown>>,
  ) {}

  /**
   * The user typed a title: any error was about the one before. A title is one line, so line
   * breaks (pasted, say) become spaces.
   */
  type(title: string): void {
    this.title = title.replace(/\r\n|[\r\n]/g, ' ');
    this.error = null;
  }

  reset(): void {
    this.title = '';
    this.notes = '';
    this.error = null;
  }

  /** Adds what's in the box, with `target` passed on to `create`. */
  async submit(target: T): Promise<SubmitResult> {
    const { title, notes } = this;
    const valid = validateTaskInput({ title, notes });
    if (!valid.ok) {
      this.error = errorKey(valid.errors[0]?.code ?? 'unknown');
      return 'invalid';
    }
    this.reset();
    const created = this.queue.then(() => this.create(title, notes, target));
    this.queue = created.catch(() => undefined);
    let code: string | null;
    try {
      const result = await created;
      code = result.ok ? null : (result.errors[0]?.code ?? 'unknown');
    } catch (error) {
      console.error(error);
      code = 'unknown';
    }
    if (code === null) return 'created';
    if (this.title === '' && this.notes === '') {
      this.title = title;
      this.notes = notes;
    }
    this.error = errorKey(code);
    return 'failed';
  }
}
