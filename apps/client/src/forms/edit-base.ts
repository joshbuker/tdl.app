import type { DateField, Id } from '@tdl/domain';

// An edit names the operation whose value its author was looking at (`EditOptions.basedOn`), so
// Task history can tell whose change was overridden. An editor that keeps showing what the user is
// changing when someone else's edit arrives has to remember which one it started from. The replica
// follows the editor's own saves from there, so every save of one typing session passes the same.

/** What a text editor's typing started from. */
export class EditBase {
  private base: Id | null = null;

  /** Call before each change: `shown` is the text before it, `stored` the record's current value. */
  typing(shown: string, stored: string, writer: () => Id | null): void {
    if (shown === stored) this.base = writer();
  }

  /** The operation to pass as `basedOn`; null if nothing had set the field. */
  get current(): Id | null {
    return this.base;
  }
}

/** The fields a task's date pickers show and set. */
export type PickerField = DateField | 'recurrence' | 'occurrence';

/** The operation behind each field, to pass as `basedOn`. */
export type PickerBasis = Readonly<Partial<Record<PickerField, Id | null>>>;

/** What a pick in a task's date pickers started from. */
export class PickerBase {
  private readonly writer: (field: PickerField) => Id | null;
  /** The dates' operations, from when the picker last showed the task's own dates. */
  private dates: PickerBasis = {};
  /** The repeat's operation when the Custom repeat form opened; undefined while it's closed. */
  private customRule: Id | null | undefined;

  constructor(writer: (field: PickerField) => Id | null) {
    this.writer = writer;
  }

  /** The Custom repeat form opened or closed: it edits a copy of the repeat as it was then. */
  customRepeat(open: boolean): void {
    this.customRule = open ? this.writer('recurrence') : undefined;
  }

  /**
   * Call before each pick; returns what to pass as `basedOn`. `held`: the picker still shows the
   * value picked before, not the task's own (forms/date-picker.ts), so the pick starts from the
   * same dates as that one. The repeat isn't held: outside its form, the task's own always shows.
   */
  picking(held: boolean): PickerBasis {
    if (!held) {
      this.dates = {
        schedule: this.writer('schedule'),
        duration: this.writer('duration'),
        occurrence: this.writer('occurrence'),
        deadline: this.writer('deadline'),
        prioritizeDate: this.writer('prioritizeDate'),
      };
    }
    const recurrence = this.customRule === undefined ? this.writer('recurrence') : this.customRule;
    return { ...this.dates, recurrence };
  }
}
