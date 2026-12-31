// Details typed in a task's title: dates, deadlines, lists and tags, and the title without them
// (docs/features/tasks/natural-language-entry.md). Dates are found by handing runs of whole words to
// the date fields' own parser, longest first, so a title and a date field can't disagree.
import type { Id } from './model.ts';
import { titleKey } from './tags.ts';
import { isTimeAlone, parseDateInput, type DateInputContext, type DateInputField, type ParsedDateInput } from './typed-dates.ts';

export type TitlePartKind = 'schedule' | 'deadline' | 'prioritize' | 'list' | 'tag';
export type TitleDate = Extract<ParsedDateInput, { kind: 'date' | 'recurrence' }>;
/** `start` and `end` are string indexes, as a text box's selection is. */
export type TitlePart = { start: number; end: number } & (
  | { kind: 'schedule'; date: TitleDate }
  | { kind: 'deadline' | 'prioritize'; value: string }
  | { kind: 'list' | 'tag'; name: { id: Id } | { create: string } }
);

/** Something with a title: a list the task may go to, or a tag. */
export interface Named {
  id: Id;
  title: string;
}

/** A name picked from the menu, at its place in the text ("#" included). */
export interface PickedName {
  start: number;
  end: number;
  kind: 'list' | 'tag';
  name: { id: Id } | { create: string };
}

export interface TitleContext {
  lists: readonly Named[];
  tags: readonly Named[];
  picked: readonly PickedName[];
  /** Whether the character at an index may count for a kind: false for old and dismissed text. */
  fresh: (kind: TitlePartKind, index: number) => boolean;
  /** Whether the character at an index was in the title before this edit; dismissed text isn't old. */
  old: (index: number) => boolean;
  /** Its `schedule` is the one "every week" takes its day and time from, as in the date field. */
  dates: DateInputContext;
  /** False where a repeat can't be set: a repeat phrase is then text, and none of its words is read as a one-off. */
  repeats: boolean;
}

/** A name typed in full that several lists or tags share: fresh, and not picked. Saving waits for a choice. */
export interface AmbiguousName {
  start: number;
  end: number;
  kind: 'list' | 'tag';
}

/** Longer text isn't read at all, as a title takes 500 characters. */
const MAX_READ_LENGTH = 2000;
/** The most words a date is made of: "every 2 weeks on monday and friday at 9am starting jan 11". */
const MAX_DATE_WORDS = 12;

/** The parts that count, in the order of the text; the shared names still to choose between; and the title without the parts. */
export function readTitle(text: string, ctx: TitleContext): { parts: TitlePart[]; ambiguous: AmbiguousName[]; title: string } {
  if (text.length > MAX_READ_LENGTH) return { parts: [], ambiguous: [], title: text };
  const reader = new TitleReader(text, ctx);
  const { parts, ambiguous } = reader.read();
  return { parts, ambiguous, title: withoutParts(text, parts) };
}

/** The "#…" or "@…" being typed at the caret, for the menu; null when there is none. */
export function nameAt(text: string, caret: number): { kind: 'list' | 'tag'; start: number; query: string } | null {
  for (let start = caret - 1; start >= 0; start--) {
    const kind = symbolAt(text, start);
    const query = text.slice(start + 1, caret);
    if (kind !== null && !/^\s/.test(query)) return { kind, start, query };
  }
  return null;
}

// ---- Words.

/** What a "#" or "@" at an index starts, when it's at the start of a word. */
function symbolAt(text: string, index: number): 'list' | 'tag' | null {
  const symbol = text[index];
  if ((symbol !== '#' && symbol !== '@') || (index > 0 && !/\s/.test(text[index - 1] as string))) return null;
  return symbol === '#' ? 'list' : 'tag';
}

const words = (list: string): ReadonlySet<string> => new Set(list.split(/\s+/));

const NAMED_DAYS =
  'monday mon tuesday tues tue wednesday wed thursday thurs thur thu friday fri saturday sat sunday sun weekday workday weekend ' +
  'today tonight tomorrow tmr tmrw overmorrow yesterday';
const DAY_WORDS = `${NAMED_DAYS} now noon midday midnight morning afternoon evening night`;
const MONTHS =
  'january jan february feb march mar april apr may june jun july jul august aug september sept sep october oct november nov december dec';
const UNITS =
  'seconds? secs? s minutes? mins? m hours? hrs? h days? d weeks? w months? mos? mon quarters? qtrs? years? yrs? y';
const NUMBERS = 'one two three four five six seven eight nine ten eleven twelve';
const AMOUNTS = `${NUMBERS} a an the few several half couple`;
const ORDINALS =
  'first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth ' +
  'sixteenth seventeenth eighteenth nineteenth twentieth twenty thirtieth thirty';

/** "days?" as "day" and "days". */
const unitWords = UNITS.split(' ').flatMap((unit) => (unit.endsWith('?') ? [unit.slice(0, -2), unit.slice(0, -1)] : [unit]));
const DAYS = DAY_WORDS.split(' ');

/** Words that make a run worth reading: without one of these, or a digit, it can't be a date. */
const TELLING = new Set([...DAYS, ...DAYS.map((day) => `${day}s`), ...MONTHS.split(' '), ...unitWords]);
/** Every word that a date or a repeat can hold, beside those with a digit. A run ends before any other. */
const KNOWN = new Set([
  ...TELLING,
  ...words(`${AMOUNTS} ${ORDINALS} every other this last past next end on in at of to until till through from for and after before`),
  ...words("ago earlier later out forward henceforth about around roughly approximately just within am pm a p o'clock o clock"),
  ...words('start starting beginning i finish complete it completion completing'),
]);
/** The words a one-off date can start with, beside those with a digit. "From", "for" and "about" can't. */
const STARTING = new Set([...DAYS, ...MONTHS.split(' '), ...words(`${AMOUNTS} ${ORDINALS} this last past next end on in`)]);
/** What a repeat that doesn't start with "every" holds: "2 weeks after I finish it", "the 1st of every month". */
const OTHER_REPEAT = /\bafter\s+(?:i\s+finish|i\s+complete|completi)|\bof\s+every\s+month/i;

/** Text up to a space on both sides. */
interface Word {
  start: number;
  /** Without the punctuation after it, which a date leaves out: "tomorrow." */
  end: number;
  /** As typed, in lower case. */
  text: string;
  /** How many brackets and quotes it starts with. */
  quote: number;
  /** Its parts between punctuation are all words that dates hold ("mon-fri"). */
  known: boolean;
  telling: boolean;
  /** The first of those parts, to tell what the word can start; empty after other punctuation ("#12"). */
  first: string;
}

function wordsOf(text: string): Word[] {
  return [...text.matchAll(/\S+/g)].map((match) => {
    const [typed] = match;
    const start = match.index;
    const lower = typed.toLowerCase();
    // The dots of "p.m." belong to it.
    const bare = /[ap]\.m\.(?=\p{P}*$)/iu.exec(typed);
    const length = bare === null ? typed.replace(/\p{P}+$/u, '').length : bare.index + 'p.m.'.length;
    const quote = /^["'\p{Ps}\p{Pi}]*/u.exec(typed)?.[0].length ?? 0;
    const pieces = lower.match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu) ?? [];
    const digit = (piece: string) => /\d/.test(piece);
    return {
      start,
      end: start + length,
      text: lower,
      quote,
      known: pieces.every((piece) => digit(piece) || KNOWN.has(piece)),
      telling: pieces.some((piece) => digit(piece) || TELLING.has(piece)),
      first: /^[\p{L}\p{N}]/u.test(typed.slice(quote)) ? (pieces[0] ?? '') : '',
    };
  });
}

// ---- Dates that are no dates in a title.

const AMOUNT = `(?:\\d+(?:\\.\\d+)?|${NUMBERS.replaceAll(' ', '|')}|(?:an? )?few|several|half(?: an?)?|(?:a )?couple(?: of)?|an?|the)`;
const TIME = `${AMOUNT} ?(?:${UNITS.replaceAll(' ', '|')})\\b`;
/** A length of time, with the words before it that change nothing. */
const LENGTH = `(?:(?:for|at|about|around|roughly|approximately|just|this|last|past|next) )*${TIME}(?:,? (?:and )?${TIME})*`;
const CLOCK = '(?:at |noon|midday|midnight|\\d{1,2}(?: ?[ap]\\.?m|[:.]\\d{2}))';
/** It makes a date only with "ago", "later" or "from now", or counted from a day ("2 days after friday"), not from a time of day. */
const STARTS_WITH_LENGTH = new RegExp(`^${LENGTH}(?!,? (?:and )?${TIME}| (?:ago|later|from now)\\b| (?:before|after|from) (?!${CLOCK})\\S)`);
/** After something else it's a date only with "in" ("5pm in 2 weeks"); the "of" is for "end of the month". */
const ENDS_WITH_LENGTH = new RegExp(` (in |of )?${LENGTH}$`);
/** The length a schedule can have, as the date parser reads it. */
const FOR_LENGTH = / for (?:\d{1,4}|an?|one) ?(?:minutes?|mins?|m|hours?|hrs?|h|days?|d)$/;
const FRACTION = /^(?:at )?\d{1,2}\/\d{1,2}$/;
/** What "on the", "at the" and "over the" go with: a weekend, the end of something, or a day of a month. */
const AFTER_THE = new RegExp(
  `^(?:weekend\\b|end of |last day of |(?:\\d{1,2}(?:st|nd|rd|th)?|(?:(?:twenty|thirty) )?[a-z-]+(?:st|nd|rd|th)) (?:of )?(?:${MONTHS.replaceAll(' ', '|')})\\b)`,
);

/** Whether a run is a length of time, whatever else is with it but what makes it a date. */
function isLength(run: string): boolean {
  if (STARTS_WITH_LENGTH.test(run)) return true;
  const end = ENDS_WITH_LENGTH.exec(run);
  return end !== null && end[1] === undefined && !run.startsWith('in ');
}

/** What a day can start with: "tomorrow", "on friday", "next week", "in 2 weeks", "2027-01-05", "5 may". Not a part of one. */
const DAY_START =
  `(?:${NAMED_DAYS.replaceAll(' ', '|')}|on|over|before|after|at the|the|this|next|last|past|end of|in(?! the)|day (?:after|before))(?![\\p{L}\\p{N}])` +
  `|\\d{4}-\\d|\\d{1,2}/\\d{1,2}/\\d|\\d{1,2}(?:st|nd|rd|th)? (?:of )?(?:${MONTHS.replaceAll(' ', '|')})\\b`;
/**
 * "12 tomorrow", a time in a date field, and "night friday at 8", which is read as today: in "Finish
 * chapter 12 tomorrow" and "Movie night friday at 8" the first word is the title's.
 */
const WORD_THEN_DAY = new RegExp(`^(?:\\d{1,2}|(?:morning|afternoon|evening|night)s?)(?: ?\\p{P}+)* (?:${DAY_START})`, 'u');
const PART_OF_DAY = /[\p{P}\s]*(?:(?:in|at|during) (?:the )?)?\b(?:morning|afternoon|evening|night)s?\b/u;
/** What can be between a day and a time that it can't take, beside punctuation. */
const BEFORE_TIME = /^(?:to|until|till|through|and|or|from|in|the|at|around|about|before|after|(?:morning|afternoon|evening|night)s?|\d{1,2}|[\p{P}\p{S}]*)$/u;

/** A run as the rules above read it: in lower case, with single spaces. */
const plain = (run: string): string => run.trim().toLowerCase().replace(/\s+/g, ' ');

// ---- Reading.

/** The words that say which date the one after them is. */
const DATE_NAMES: ReadonlyMap<string, DateInputField> = new Map([
  ['by', 'deadline'],
  ['due', 'deadline'],
  ['deadline', 'deadline'],
  ['prioritize', 'prioritize'],
  ['prioritise', 'prioritize'],
  ['start', 'schedule'],
  ['starting', 'schedule'],
]);

/** Something found from one word up to, not including, another. */
interface Run<T> {
  from: number;
  to: number;
  value: T;
}

const longer = <T>(a: Run<T> | null, b: Run<T> | null): Run<T> | null => (a === null || (b !== null && b.to > a.to) ? b : a);

/** Reads one title. Each kind of part takes its text, whether it will count or not, so no other is read in it. */
class TitleReader {
  readonly #text: string;
  readonly #ctx: TitleContext;
  readonly #words: Word[];
  /** By index: the character is in something already read. */
  readonly #taken: boolean[];
  readonly #found: TitlePart[] = [];

  constructor(text: string, ctx: TitleContext) {
    this.#text = text;
    this.#ctx = ctx;
    this.#words = wordsOf(text);
    this.#taken = Array.from({ length: text.length }, () => false);
  }

  read(): { parts: TitlePart[]; ambiguous: AmbiguousName[] } {
    for (const { start, end, kind, name } of this.#ctx.picked) this.#add({ start, end, kind, name });
    this.#readBraces();
    const shared = this.#readNames().filter((name) => this.#isFresh(name));
    const lists = this.#lastOf('list');
    const tags = this.#found.filter((part) => part.kind === 'tag' && this.#isFresh(part));
    const names = [...lists, ...tags];

    const repeats = this.#readRepeats();
    this.#readNamedDates(repeats, names);
    this.#readSchedules(names);
    const dates = [...this.#lastOf('schedule'), ...this.#lastOf('deadline'), ...this.#lastOf('prioritize')];

    // Of several lists the last counts, so there is nothing to choose for a shared name before it.
    const sharedLists = shared.filter(({ kind, start }) => kind === 'list' && start > (lists[0]?.start ?? -1));
    const ambiguous = [...sharedLists.slice(-1), ...shared.filter(({ kind }) => kind === 'tag')];
    const inOrder = (a: { start: number }, b: { start: number }): number => a.start - b.start;
    return { parts: [...names, ...dates].sort(inOrder), ambiguous: ambiguous.sort(inOrder) };
  }

  // ---- What counts.

  #isFresh({ start, end, kind }: { start: number; end: number; kind: TitlePartKind }): boolean {
    for (let i = start; i < end; i++) if (this.#ctx.fresh(kind, i)) return true;
    return false;
  }

  #lastOf(kind: TitlePartKind): TitlePart[] {
    return this.#found
      .filter((part) => part.kind === kind && this.#isFresh(part))
      .sort((a, b) => a.start - b.start)
      .slice(-1);
  }

  #add(part: TitlePart): void {
    this.#found.push(part);
    this.#take(part.start, part.end);
  }

  #take(start: number, end: number): void {
    this.#taken.fill(true, start, end);
  }

  #isFree(start: number, end: number): boolean {
    return !this.#taken.slice(start, end).includes(true);
  }

  // ---- Braces and names.

  #readBraces(): void {
    for (const match of this.#text.matchAll(/\{([^{}]*)\}/g)) {
      const start = match.index;
      const end = start + match[0].length;
      if (!this.#isFree(start, end)) continue;
      const date = this.#oneOff(match[1] as string, 'deadline', true);
      if (date?.kind === 'date') this.#add({ start, end, kind: 'deadline', value: date.value });
      else this.#take(start, end);
    }
  }

  /** Lists and tags; returns the names that several share. */
  #readNames(): AmbiguousName[] {
    const shared: AmbiguousName[] = [];
    const named = { list: byTitle(this.#ctx.lists), tag: byTitle(this.#ctx.tags) };
    for (let start = 0; start < this.#text.length; start++) {
      const kind = this.#taken[start] === true ? null : symbolAt(this.#text, start);
      const found = kind === null ? null : this.#nameFrom(start, named[kind]);
      if (kind === null || found === null) continue;
      const { end, ids } = found;
      if (ids.length === 1) this.#add({ start, end, kind, name: { id: ids[0] as Id } });
      else {
        shared.push({ start, end, kind });
        this.#take(start, end);
      }
      start = end - 1;
    }
    return shared;
  }

  /** The longest name after the "#" or "@" at `start`, and what has it. */
  #nameFrom(start: number, named: { byKey: ReadonlyMap<string, Id[]>; longest: number }): { end: number; ids: Id[] } | null {
    let last = start + 1;
    while (last < this.#text.length && last - start <= named.longest && this.#taken[last] !== true) last++;
    for (let end = last; end > start + 1; end--) {
      if (!/^\p{P}*(?:\s|$)/u.test(this.#text.slice(end))) continue;
      const ids = named.byKey.get(titleKey(this.#text.slice(start + 1, end)));
      if (ids !== undefined) return { end, ids };
    }
    return null;
  }

  // ---- Dates.

  /** Repeats, by the word they start at. */
  #readRepeats(): Map<number, Run<TitleDate>> {
    const repeats = new Map<number, Run<TitleDate>>();
    const others = OTHER_REPEAT.test(this.#text);
    for (let i = 0; i < this.#words.length; i++) {
      const word = this.#words[i] as Word;
      if (word.first !== 'every' && !(others && (word.telling || STARTING.has(word.first)))) continue;
      const run = this.#longest(i, (text) => {
        const parsed = parseDateInput(text, 'schedule', this.#ctx.dates);
        return parsed.kind !== 'recurrence' || this.#losesPart(text, parsed, 'schedule') ? null : parsed;
      });
      if (run === null) continue;
      repeats.set(i, run);
      // What comes before "of every month" says which day, so without it the repeat would be on another.
      const isText = word.quote > 0 || this.#words[i - 1]?.text === 'of';
      if (this.#ctx.repeats && !isText) this.#addDate(run, 'schedule');
      else this.#takeRun(run);
      i = this.#takeTimesAfter(run) - 1;
    }
    return repeats;
  }

  /** Deadlines and prioritize dates, by the words before them. "(by friday)" is text as a whole, as "(friday)" is. */
  #readNamedDates(repeats: ReadonlyMap<number, Run<TitleDate>>, names: readonly TitlePart[]): void {
    for (let i = 0; i < this.#words.length; i++) {
      const name = this.#dateNameAt(i);
      const kind = DATE_NAMES.get(name ?? '') ?? 'schedule';
      if (kind === 'schedule') continue;
      const always = name === 'by' || name === 'due';
      const starts = this.#datesStartAt(i);
      const repeat = starts.map((at) => repeats.get(at)).find((run) => run !== undefined);
      if (repeat !== undefined) {
        // "By every friday" sets nothing; "deadline" and "prioritize" are ordinary words there.
        if (always) this.#dropRepeat({ ...repeat, from: i });
        continue;
      }
      if (!always && (!this.#isTyped(i) || (kind === 'prioritize' && this.#isTaskItself(i, names)))) continue;
      const run = this.#oneOffAfter(starts, kind, always);
      if (run === null) continue;
      const named = { ...run, from: i };
      const isText = (this.#words[i] as Word).quote > 0;
      if (isText) this.#takeRun(named);
      else this.#addDate(named, kind);
      i = (isText ? run.to : this.#takeTimesAfter(run)) - 1;
    }
  }

  /** One-off dates that nothing above has taken. */
  #readSchedules(names: readonly TitlePart[]): void {
    for (let i = 0; i < this.#words.length; i++) {
      const name = this.#dateNameAt(i);
      const joins = name === 'starting' || (name === 'start' && !this.#isTaskItself(i, names));
      const started = joins && this.#isTyped(i) ? this.#oneOffAfter(this.#datesStartAt(i), 'schedule', false) : null;
      const run = started === null ? this.#scheduleFrom(i) : { ...started, from: i };
      if (run === null) continue;
      // "Every morning at 9" isn't understood as a repeat, and isn't one morning either. A date in
      // brackets or quotes would leave them behind.
      const isText = this.#words[i - 1]?.first === 'every' || (this.#words[i] as Word).quote > 0;
      if (isText) this.#takeRun(run);
      else this.#addDate(run, 'schedule');
      i = (isText ? run.to : this.#takeTimesAfter(started ?? run)) - 1;
    }
  }

  /** A one-off with nothing before it that says it's one: "from" goes with a date that has a length, and the words of `WORD_THEN_DAY` don't. */
  #scheduleFrom(i: number): Run<TitleDate> | null {
    const { text, quote, start, end } = this.#words[i] as Word;
    if (text.slice(quote) === 'from' && this.#isFree(start, end)) {
      const run = this.#words[i + 1]?.quote === 0 ? this.#oneOffFrom(i + 1, 'schedule', false) : null;
      return run?.value.kind === 'date' && run.value.duration !== null ? { ...run, from: i } : null;
    }
    // In "(12 friday)" the whole date stays text, as in "(friday)".
    return quote === 0 && WORD_THEN_DAY.test(this.#plainFrom(i)) ? null : this.#oneOffFrom(i, 'schedule', false);
  }

  /**
   * Takes the times right after a day or a repeat, which are those it can't have ("every weekday
   * 9:30-9:45"): they stay in the title, or they would be a date of their own, on another day.
   * Returns the word after them.
   */
  #takeTimesAfter(day: Run<TitleDate>): number {
    let { to } = day;
    if (isTimeAlone(this.#textOf(day))) return to;
    for (let from = to; from < this.#words.length; from++) {
      const time = this.#oneOffFrom(from, 'schedule', false);
      if (time !== null && isTimeAlone(this.#textOf(time))) {
        this.#takeRun(time);
        ({ to } = time);
        from = to - 1;
      } else if (time !== null || !BEFORE_TIME.test((this.#words[from] as Word).text)) break;
    }
    return to;
  }

  /** The word there if it says which date the next one is, a colon after it and quotes and brackets before it aside. */
  #dateNameAt(i: number): string | null {
    const { text, start, end, quote } = this.#words[i] as Word;
    const name = text.slice(quote).replace(/:$/, '');
    return DATE_NAMES.has(name) && this.#isFree(start, end) ? name : null;
  }

  /** Where the date can start after such a word: right there, or after a colon, "by" or "on", and "the". */
  #datesStartAt(i: number): number[] {
    let at = i + 1;
    if (this.#words[at]?.text === ':') at++;
    const starts = [at];
    if (['by', 'on'].includes(this.#words[at]?.text ?? '')) starts.push(++at);
    if (this.#words[at]?.text === 'the') starts.push(at + 1);
    return starts;
  }

  /** Whether any of a word was typed in this edit, dismissed since or not. */
  #isTyped(i: number): boolean {
    const { start, end } = this.#words[i] as Word;
    for (let at = start; at < end; at++) if (!this.#ctx.old(at)) return true;
    return false;
  }

  /** Whether "start" or "prioritize" there is what the task is: after "to" and the like, or first in the title with no "on". */
  #isTaskItself(i: number, names: readonly TitlePart[]): boolean {
    const { start } = this.#words[i] as Word;
    const before = withoutParts(this.#text.slice(0, start), names.filter((name) => name.end <= start)).trimEnd();
    if (/(?:^|\s)(?:to|and|or|&)$/i.test(before)) return true;
    const next = this.#words[i + 1]?.text === ':' ? i + 2 : i + 1;
    return !/[\p{L}\p{N}]/u.test(before) && this.#words[next]?.text !== 'on';
  }

  #oneOffAfter(starts: readonly number[], field: DateInputField, fractions: boolean): Run<TitleDate> | null {
    return starts
      .filter((at) => this.#words[at]?.quote === 0)
      .map((at) => this.#oneOffFrom(at, field, fractions))
      .reduce(longer, null);
  }

  /** The longest one-off from a word, with an "on the", "at the" or "over the" that belongs to it. */
  #oneOffFrom(i: number, field: DateInputField, fractions: boolean): Run<TitleDate> | null {
    const word = this.#words[i];
    if (word === undefined) return null;
    const read = (text: string): TitleDate | null => {
      const date = this.#oneOff(text, field, fractions);
      return date === null || this.#losesPart(text, date, field) ? null : date;
    };
    if (['on', 'at', 'over'].includes(word.text.slice(word.quote)) && this.#words[i + 1]?.text === 'the') {
      const run = this.#longest(i + 2, (text) => (AFTER_THE.test(plain(text)) ? read(text) : null));
      return run === null || !this.#isFree(word.start, word.end) ? null : { ...run, from: i };
    }
    return this.#canStart(i) ? this.#longest(i, read) : null;
  }

  /** Whether a part of the day in a run changes nothing, as in "tomorrow morning", so that it would go from the title unsaid. */
  #losesPart(run: string, date: TitleDate, field: DateInputField): boolean {
    const hasTime = (date.kind === 'date' ? date.value : date.schedule).includes('T');
    if (hasTime || !PART_OF_DAY.test(plain(run))) return false;
    const without = parseDateInput(plain(run).replace(PART_OF_DAY, ' '), field, this.#ctx.dates);
    return JSON.stringify(without) === JSON.stringify(date);
  }

  #canStart(i: number): boolean {
    const { first } = this.#words[i] as Word;
    // "At 5pm", but not "at tomorrow": the date in "Look at tomorrow report" is "tomorrow".
    if (first === 'at') return /^(?:\d|noon|midday|midnight)/.test(this.#words[i + 1]?.text ?? '');
    if (first === 'day') return /^day (?:after tomorrow|before yesterday)\b/.test(this.#plainFrom(i));
    return /^\d/.test(first) || STARTING.has(first);
  }

  /** The one-off date a run of words is in a title: a date field's, unless it's a length alone or, mostly, a fraction. */
  #oneOff(run: string, field: DateInputField, fractions: boolean): TitleDate | null {
    const date = plain(run).replace(FOR_LENGTH, '');
    if (isLength(date) || (!fractions && FRACTION.test(date))) return null;
    const parsed = parseDateInput(run, field, this.#ctx.dates);
    // Only a schedule has a length.
    return parsed.kind === 'date' && (field === 'schedule' || parsed.duration === null) ? parsed : null;
  }

  /** The longest run of free words from `from` that `read` understands. */
  #longest<T>(from: number, read: (run: string) => T | null): Run<T> | null {
    const run: Word[] = [];
    let telling = 0;
    for (const word of this.#words.slice(from, from + MAX_DATE_WORDS)) {
      if (!word.known || !this.#isFree(word.start, word.end)) break;
      run.push(word);
      if (word.telling && telling === 0) telling = run.length;
    }
    const [first] = run;
    if (first === undefined || telling === 0) return null;
    const start = first.start + first.quote;
    for (let count = run.length; count >= telling; count--) {
      const { end, start: wordStart } = run[count - 1] as Word;
      // Only punctuation, such as the comma in "monday , 3pm", ends no run.
      const value = end > wordStart ? read(this.#text.slice(start, end)) : null;
      if (value !== null) return { from, to: from + count, value };
    }
    return null;
  }

  // ---- Runs as parts.

  /** The few words from one on that tell what it starts, as the rules above read them. */
  #plainFrom(i: number): string {
    return this.#words
      .slice(i, i + 4)
      .map(({ text, quote }, at) => (at === 0 ? text.slice(quote) : text))
      .join(' ');
  }

  #textOf({ from, to }: { from: number; to: number }): string {
    const { quote } = this.#words[from] as Word;
    const { start, end } = this.#spanOf({ from, to });
    return this.#text.slice(start + quote, end);
  }

  #spanOf({ from, to }: { from: number; to: number }): { start: number; end: number } {
    return { start: (this.#words[from] as Word).start, end: (this.#words[to - 1] as Word).end };
  }

  #takeRun(run: { from: number; to: number }): void {
    const { start, end } = this.#spanOf(run);
    this.#take(start, end);
  }

  #addDate(run: Run<TitleDate>, kind: DateInputField): void {
    const span = this.#spanOf(run);
    if (kind === 'schedule') this.#add({ ...span, kind, date: run.value });
    else if (run.value.kind === 'date') this.#add({ ...span, kind, value: run.value.value });
  }

  #dropRepeat(run: { from: number; to: number }): void {
    const { start, end } = this.#spanOf(run);
    const index = this.#found.findIndex((part) => part.kind === 'schedule' && part.start >= start && part.end <= end);
    if (index >= 0) this.#found.splice(index, 1);
    this.#take(start, end);
  }
}

/** The IDs that have each title, and how long a typed name can be (its letters may be composed of several characters). */
function byTitle(named: readonly Named[]): { byKey: Map<string, Id[]>; longest: number } {
  const byKey = new Map<string, Id[]>();
  let longest = 0;
  for (const { id, title } of named) {
    const key = titleKey(title);
    byKey.set(key, [...(byKey.get(key) ?? []), id]);
    longest = Math.max(longest, key.length * 4);
  }
  return { byKey, longest };
}

/** The text without its parts; spaces are tidied only where one was, and punctuation that followed one doesn't start what is left. */
function withoutParts(text: string, parts: readonly TitlePart[]): string {
  let left = '';
  let from = 0;
  for (const { start, end } of parts.toSorted((a, b) => a.start - b.start)) {
    const before = left + text.slice(from, start);
    left = before.trimEnd();
    const leading = left === '' && /^[,:;.](?=\s|$)/.test(text.slice(end));
    const after = text.slice(leading ? end + 1 : end);
    from = text.length - after.trimStart().length;
    const spaced = left !== before || from > end;
    // A full stop or comma stays with the word before the part.
    if (left !== '' && from < text.length && spaced && !(from === end && /^\p{P}/u.test(after))) left += ' ';
  }
  return left + text.slice(from);
}
