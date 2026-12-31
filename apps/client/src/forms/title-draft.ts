import {
  nameAt as nameTypedAt,
  readTitle,
  type AmbiguousName,
  type Id,
  type PickedName,
  type TitleContext,
  type TitlePart,
  type TitlePartKind,
} from '@tdl/domain';

// What the user has typed in a title, which characters may count as details (Natural-language entry
// spec), and what undo goes back to. TitleBox.vue only draws this and passes the typing on.

/** How the text changed: letters typed one after another, or deleted one after another, undo together. */
export type TypingKind = 'insert' | 'delete' | 'compose' | 'other';

export type TitleReadContext = Omit<TitleContext, 'picked' | 'fresh' | 'old'>;

/** Each character's marks are bits of one number; a letter that was just typed has none. */
const TEXT_FOR: Record<TitlePartKind, number> = {
  schedule: 1,
  deadline: 2,
  prioritize: 4,
  list: 8,
  tag: 16,
};
/** Text for every kind: dismissed, or a space, as typing one isn't typing a date or a name. */
const TEXT = 31;
/** It was there before this edit, which isn't the same as dismissed (see `TitleContext.old`). */
const OLD = 32;
/** The menu was closed on this name, which still counts. */
const MENU_CLOSED = 64;

/** A draft without its undo list. None of it is ever changed in place, so it can be kept. */
export interface TitleDraftState {
  readonly text: string;
  /** What each character may count as. */
  readonly marks: readonly number[];
  readonly picked: readonly PickedName[];
}

/** What undo goes back to. Frozen, as Vue would otherwise watch every mark, and reading would be slow. */
interface Step extends TitleDraftState {
  readonly caret: number;
}

/** From `start`, the text up to `beforeEnd` became the text up to `afterEnd`. */
interface Change {
  start: number;
  beforeEnd: number;
  afterEnd: number;
}

/** Typing with a longer pause than this is another undo step. */
const PAUSE_MS = 1000;

/** What can follow a name: punctuation, then a space or the end, as `readTitle` has it. */
const AFTER_NAME = /^\p{P}*(?:\s|$)/u;

export class TitleDraft {
  // Not #private: Vue's reactive objects are proxies, which can't reach those.
  private current: Step = Object.freeze({ text: '', marks: [], picked: [], caret: 0 });
  private past: readonly Step[] = [];
  private future: readonly Step[] = [];
  /** The last typing, which more of its kind joins; null when the next typing is a new step. */
  private last: { kind: TypingKind; time: number } | null = null;
  private readonly clock: () => number;

  /** `now` (milliseconds) is for tests. */
  constructor(now: () => number = () => Date.now()) {
    this.clock = now;
  }

  get text(): string {
    return this.current.text;
  }

  /** Where the caret goes after `undo`, `redo`, `pick` and `dismiss`. */
  get caret(): number {
    return this.current.caret;
  }

  /** `old`: text from before (an existing title, a converted subtask's), where nothing counts. Empties the undo list. */
  reset(text: string, old: boolean): void {
    const line = oneLine(text);
    this.restore({ text: line, marks: marksOf(line, old ? OLD : 0), picked: [] });
  }

  /**
   * The box's new text, its line breaks made spaces. What changed is found by comparing both;
   * `caret` settles a repeated letter. Typed characters become fresh, except spaces, deleting
   * makes nothing fresh, and picked names a change touches are dropped.
   */
  type(text: string, caret: number | null, kind: TypingKind): void {
    const after = oneLine(text);
    if (after === this.text) return;
    const at = caret === null ? null : oneLine(text.slice(0, caret)).length;
    const change = changeBetween(this.text, after, at, kind);
    const typed = after.slice(change.start, change.afterEnd);
    const joins = this.joinsLast(kind, change, typed);
    this.step(
      { ...this.replaced(change, typed), caret: at ?? change.afterEnd },
      change.beforeEnd,
      joins,
    );
    this.last = { kind, time: this.clock() };
  }

  /**
   * The name being typed at the caret, for the menu. Null for one that was picked or dismissed, or
   * closed with `closeMenu`, or that has no fresh character.
   */
  nameAt(
    caret: number,
  ): { kind: 'list' | 'tag'; start: number; end: number; query: string } | null {
    const name = nameTypedAt(this.text, caret);
    if (name === null) return null;
    const { kind, start, query } = name;
    if (this.current.picked.some((picked) => picked.start <= start && start < picked.end))
      return null;
    // Inside a word, the rest of it belongs to the name; the punctuation after it doesn't.
    const rest = /^\S*/.exec(this.text.slice(caret))?.[0].replace(/\p{P}+$/u, '') ?? '';
    const end = /\s$/.test(query) ? caret : caret + rest.length;
    const text = TEXT_FOR[kind] | OLD | MENU_CLOSED;
    const isTyped = this.current.marks.slice(start, end).some((mark) => (mark & text) === 0);
    return isTyped ? { kind, start, end, query } : null;
  }

  /**
   * Escape or Back on a name that isn't shared: the menu stays closed until a character of that name
   * is typed. The name still counts.
   */
  closeMenu(caret: number): void {
    const name = this.nameAt(caret);
    if (name !== null) this.current = marked(this.current, MENU_CLOSED, name);
  }

  /** Opens it again on a name that waits for a choice, whatever closed it. Not an undo step. */
  openMenu(at: { start: number; end: number }): void {
    this.current = withMarks(this.current, at, (mark) => mark & ~MENU_CLOSED);
  }

  read(ctx: TitleReadContext): { parts: TitlePart[]; ambiguous: AmbiguousName[]; title: string } {
    const { text, marks, picked } = this.current;
    const has = (index: number, mark: number): boolean => ((marks[index] ?? 0) & mark) !== 0;
    return readTitle(text, {
      ...ctx,
      picked,
      fresh: (kind, index) => !has(index, TEXT_FOR[kind] | OLD),
      old: (index) => has(index, OLD),
    });
  }

  /** The next `'compose'` starts a new undo step. */
  endComposition(): void {
    if (this.last?.kind === 'compose') this.last = null;
  }

  /** The part, or the shared name, becomes text for every kind. */
  dismiss(part: { start: number; end: number }, caret: number | null): void {
    // A picked name stays picked, so that a longer name around it isn't read instead.
    const at = caret ?? part.end;
    this.step({ ...marked(this.current, TEXT, part), caret: at }, at);
  }

  /**
   * A chip picked this kind: all text so far becomes text for it, in the undo list too, so undoing
   * never brings back a value the chip replaced.
   */
  overrule(kind: 'schedule' | 'deadline' | 'prioritize' | 'list'): void {
    const overruled = (step: Step): Step =>
      marked(step, TEXT_FOR[kind], { start: 0, end: step.text.length });
    this.current = overruled(this.current);
    this.past = this.past.map(overruled);
    this.future = this.future.map(overruled);
  }

  /** Puts a name picked from the menu into the text, with a space after it unless one follows. */
  pick(
    at: { start: number; end: number; kind: 'list' | 'tag' },
    name: { id: Id; title: string } | { create: string },
  ): void {
    const { start, end, kind } = at;
    const title = `${kind === 'list' ? '#' : '@'}${'id' in name ? name.title : name.create}`;
    const rest = this.text.slice(end);
    const spaced = rest === '' || !AFTER_NAME.test(rest);
    const typed = spaced ? `${title} ` : title;
    const nameEnd = start + title.length;
    const next = this.replaced({ start, beforeEnd: end, afterEnd: start + typed.length }, typed);
    const picked: PickedName = {
      start,
      end: nameEnd,
      kind,
      name: 'id' in name ? { id: name.id } : name,
    };
    // Past the space, so that typing on isn't typing in the name.
    const caret = spaced || /^\s/.test(rest) ? nameEnd + 1 : nameEnd;
    this.step({ ...next, picked: [...next.picked, picked], caret }, end);
  }

  /** One step back or forward: text, caret, marks and picked names. False when there is none. */
  undo(): boolean {
    const step = this.past.at(-1);
    if (step === undefined) return false;
    this.past = this.past.slice(0, -1);
    this.future = [...this.future, this.current];
    this.current = step;
    this.last = null;
    return true;
  }

  redo(): boolean {
    const step = this.future.at(-1);
    if (step === undefined) return false;
    this.future = this.future.slice(0, -1);
    this.past = [...this.past, this.current];
    this.current = step;
    this.last = null;
    return true;
  }

  /** Text, marks and picked names, without the undo list. */
  snapshot(): TitleDraftState {
    const { text, marks, picked } = this.current;
    return Object.freeze({ text, marks, picked });
  }

  /** As it was at a `snapshot`, with the caret at the end and nothing to undo. */
  restore({ text, marks, picked }: TitleDraftState): void {
    this.current = Object.freeze({ text, marks, picked, caret: text.length });
    this.past = [];
    this.future = [];
    this.last = null;
  }

  /** Goes on to `next`; undoing it puts the caret at `caretBefore`. */
  private step(next: Step, caretBefore: number, joinsLast = false): void {
    if (!joinsLast) {
      this.past = [...this.past, Object.freeze({ ...this.current, caret: caretBefore })];
    }
    this.future = [];
    this.current = Object.freeze(next);
    this.last = null;
  }

  /** Whether a change goes on with the last one, so that both undo together. */
  private joinsLast(kind: TypingKind, { start, beforeEnd }: Change, typed: string): boolean {
    if (this.last?.kind !== kind || kind === 'other') return false;
    if (kind === 'compose') return true;
    if (this.clock() - this.last.time >= PAUSE_MS) return false;
    const { text, caret } = this.current;
    if (kind === 'delete') return start === caret || beforeEnd === caret;
    const startsWord = /\s\S/.test(text.slice(Math.max(0, start - 1), start) + typed);
    return start === caret && beforeEnd === start && !startsWord;
  }

  /** The state with a part of its text replaced by fresh text. */
  private replaced({ start, beforeEnd, afterEnd }: Change, typed: string): TitleDraftState {
    const { text, marks, picked } = this.current;
    const after = text.slice(0, start) + typed + text.slice(beforeEnd);
    const moved = picked.flatMap((name): PickedName[] => {
      if (name.end <= start) return [name];
      if (name.start < beforeEnd || name.start < start) return [];
      const by = afterEnd - beforeEnd;
      return [{ ...name, start: name.start + by, end: name.end + by }];
    });
    return {
      text: after,
      marks: [...marks.slice(0, start), ...marksOf(typed, 0), ...marks.slice(beforeEnd)],
      // Letters typed right after a name make it another.
      picked: moved.filter((name) => AFTER_NAME.test(after.slice(name.end))),
    };
  }
}

/** A title is one line, so line breaks (pasted, say) become spaces. */
export const oneLine = (text: string): string => text.replace(/\r\n|[\r\n\u2028\u2029]/g, ' ');

/** The marks of text that is new to the draft: `mark`, and for a space that it's text too. */
const marksOf = (text: string, mark: number): number[] =>
  text.split('').map((character) => (/\s/.test(character) ? mark | TEXT : mark));

/** The state with a mark added from `start` up to `end`. */
const marked = (state: Step, mark: number, at: { start: number; end: number }): Step =>
  withMarks(state, at, (before) => before | mark);

function withMarks(
  state: Step,
  { start, end }: { start: number; end: number },
  change: (mark: number) => number,
): Step {
  const marks = state.marks.map((mark, i) => (i >= start && i < end ? change(mark) : mark));
  return Object.freeze({ ...state, marks });
}

/**
 * The smallest change from one text to another. Among the same letters it can be in several places
 * ("aa" to "aaa"): then it's the one that ends at the caret.
 */
function changeBetween(
  before: string,
  after: string,
  caret: number | null,
  kind: TypingKind,
): Change {
  const shorter = Math.min(before.length, after.length);
  let head = 0;
  while (head < shorter && before[head] === after[head]) head++;
  let tail = 0;
  while (tail < shorter && before.at(-1 - tail) === after.at(-1 - tail)) tail++;
  const typed = Math.max(0, after.length - before.length);
  if (head + tail > shorter && caret !== null) {
    head = Math.min(Math.max(caret - typed, shorter - tail), head);
  }
  tail = Math.min(tail, shorter - head);
  const change = { start: head, beforeEnd: before.length - tail, afterEnd: after.length - tail };
  if (kind !== 'insert' || change.afterEnd > head || caret === null || caret === 0) return change;
  // A letter typed over a selection that has the same one at its start or end looks like
  // one that was there, but it was typed.
  const start = caret - 1;
  const beforeEnd = before.length - (after.length - caret);
  const isTyped = start <= head && head <= caret;
  return isTyped ? { start, beforeEnd, afterEnd: caret } : change;
}

/**
 * The part one press of Backspace (`back`) or Delete would take a letter from, which is dismissed
 * instead; null when the letter just goes.
 */
export function partToDismiss(
  parts: readonly TitlePart[],
  caret: number,
  back: boolean,
): TitlePart | null {
  // The letter that would go.
  const index = back ? caret - 1 : caret;
  return parts.find(({ start, end }) => start <= index && index < end) ?? null;
}
