import type { Id, Task } from '@tdl/domain';
import MiniSearch, { type SearchOptions, type SearchResult } from 'minisearch';

/** One task found by `TaskSearch`. `excerpt` is the part of the notes that matched, or null. */
export interface TaskHit {
  taskId: Id;
  titleMatch: boolean;
  excerpt: { text: string; ranges: [number, number][] } | null;
  done: boolean;
}

/** What the index last saw of a task: a change to any of these re-indexes it. */
interface Seen {
  title: string;
  notes: string;
  done: boolean;
}

/** Changes up to this many are indexed at once; more go through `idle`, this many per step. */
const CHUNK = 100;

/** Characters of notes shown around the first match. */
const EXCERPT_LENGTH = 120;
const EXCERPT_LEAD = 30;

/** Settings from docs/design-decisions/client-search.md: typos allowed by word length. */
const editDistance = (term: string): number => (term.length <= 3 ? 0 : term.length === 4 ? 1 : 2);

/** Every word must match, the word being typed (the last) as a prefix, titles above notes. */
const SEARCH_OPTIONS: SearchOptions = {
  prefix: (_term, i, terms) => i === terms.length - 1,
  fuzzy: editDistance,
  combineWith: 'AND',
  boost: { title: 3 },
};

/** Runs `fn` when the app is idle: `requestIdleCallback` where there is one, else a zero timeout. */
const defaultIdle = (fn: () => void): void => {
  const ric = (globalThis as { requestIdleCallback?: (callback: () => void) => unknown }).requestIdleCallback;
  if (typeof ric === 'function') ric(fn);
  else setTimeout(fn, 0);
};

const words = (text: string): string[] => text.toLowerCase().split(/[\n\r\p{Z}\p{P}]+/u).filter((word) => word !== '');

/**
 * Search over tasks' titles and notes, on the device. It follows the replica's state through
 * `update`, re-indexing only what changed. A large batch (the first load, a big sync) is indexed
 * in chunks through `idle`, so no step blocks the UI for long; until it's done, searches scan the
 * titles instead.
 */
export class TaskSearch {
  private readonly idle: (fn: () => void) => void;
  private readonly onIndexed: () => void;
  private readonly index = new MiniSearch<{ id: Id; title: string; notes: string }>({ fields: ['title', 'notes'] });
  /** What the index holds, by task. */
  private readonly indexed = new Map<Id, Seen>();
  /** The tasks of the last `update`. */
  private latest: ReadonlyMap<Id, Task> = new Map();
  /** Tasks whose index entry doesn't match `latest` yet. */
  private readonly dirty = new Set<Id>();
  private draining = false;
  private disposed = false;

  /**
   * `onIndexed` is called when a large batch has been indexed: searches made while it was being
   * indexed scanned the titles only, so they are worth making again. (Small changes are indexed
   * within `update`, so they need no call.)
   */
  constructor(options: { idle?: (fn: () => void) => void; onIndexed?: () => void } = {}) {
    this.idle = options.idle ?? defaultIdle;
    this.onIndexed = options.onIndexed ?? (() => undefined);
  }

  /** Follows the state: adds, replaces and removes tasks that changed since the last call. */
  update(tasks: ReadonlyMap<Id, Task>): void {
    if (this.disposed) return;
    this.latest = tasks;
    for (const [id, task] of tasks) {
      const seen = this.indexed.get(id);
      if (seen === undefined || seen.title !== task.title || seen.notes !== task.notes || seen.done !== (task.completedAt !== null)) this.dirty.add(id);
    }
    for (const id of this.indexed.keys()) {
      if (!tasks.has(id)) this.dirty.add(id);
    }
    if (this.draining) return;
    if (this.dirty.size <= CHUNK) {
      this.drain(this.dirty.size);
      return;
    }
    this.draining = true;
    this.idle(this.step);
  }

  search(text: string, options: { includeDone: boolean; limit: number }): TaskHit[] {
    if (words(text).length === 0) return [];
    if (this.dirty.size > 0) return this.scanTitles(text, options.limit, options.includeDone);
    const filter = options.includeDone ? undefined : (result: SearchResult) => !this.isDone(result.id as Id);
    const results = this.index.search(text, filter === undefined ? SEARCH_OPTIONS : { ...SEARCH_OPTIONS, filter });
    return results.slice(0, options.limit).map((result) => this.hit(result));
  }

  /** Titles only, for possible duplicates: open tasks first, then done ones, each by score. */
  titles(text: string, limit: number): TaskHit[] {
    if (words(text).length === 0) return [];
    const hits =
      this.dirty.size > 0
        ? this.scanTitles(text, Number.POSITIVE_INFINITY, true)
        : this.index.search(text, { ...SEARCH_OPTIONS, fields: ['title'] }).map((result) => this.hit(result));
    return [...hits.filter((hit) => !hit.done), ...hits.filter((hit) => hit.done)].slice(0, limit);
  }

  /**
   * Stops following the replica: a large batch still being indexed stops at its next step, and
   * later updates are ignored. For when the app leaves the state it belongs to (logging out, say).
   */
  dispose(): void {
    this.disposed = true;
    this.dirty.clear();
  }

  /** One idle step of a large batch, rescheduling itself until nothing is left. */
  private readonly step = (): void => {
    if (this.disposed) return;
    this.drain(CHUNK);
    if (this.dirty.size > 0) {
      this.idle(this.step);
      return;
    }
    this.draining = false;
    this.onIndexed();
  };

  /** Brings up to `count` dirty tasks' index entries in line with `latest`. */
  private drain(count: number): void {
    let left = count;
    for (const id of this.dirty) {
      if (left === 0) break;
      left -= 1;
      this.dirty.delete(id);
      if (this.indexed.has(id)) {
        this.index.discard(id);
        this.indexed.delete(id);
      }
      const task = this.latest.get(id);
      if (task === undefined) continue;
      // Notes are indexed as the plain text they show as, so matches are words the user sees.
      this.index.add({ id, title: task.title, notes: plainText(task.notes) });
      this.indexed.set(id, { title: task.title, notes: task.notes, done: task.completedAt !== null });
    }
  }

  private isDone(id: Id): boolean {
    return this.indexed.get(id)?.done ?? false;
  }

  private hit(result: SearchResult): TaskHit {
    const taskId = result.id as Id;
    const fieldsByTerm = Object.entries(result.match);
    const notesTerms = fieldsByTerm.filter(([, fields]) => fields.includes('notes')).map(([term]) => term);
    const notes = this.latest.get(taskId)?.notes ?? '';
    return {
      taskId,
      titleMatch: fieldsByTerm.some(([, fields]) => fields.includes('title')),
      excerpt: notesTerms.length === 0 ? null : excerptOf(notes, notesTerms),
      done: this.isDone(taskId),
    };
  }

  /**
   * While the index is being built: tasks whose title has every word, as the index matches them
   * (the word being typed as a prefix, the others whole) but without typos, in no particular order.
   */
  private scanTitles(text: string, limit: number, includeDone: boolean): TaskHit[] {
    const terms = words(text);
    const typing = terms.length - 1;
    const hits: TaskHit[] = [];
    for (const task of this.latest.values()) {
      if (hits.length >= limit) break;
      const done = task.completedAt !== null;
      if (done && !includeDone) continue;
      const title = words(task.title);
      const has = (term: string, i: number): boolean =>
        title.some((word) => (i === typing ? word.startsWith(term) : word === term));
      if (terms.every(has)) hits.push({ taskId: task.id, titleMatch: true, excerpt: null, done });
    }
    return hits;
  }
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Finds `terms` as whole words, case-folded: the index's matched terms are whole words. */
const termPattern = (terms: readonly string[]): RegExp =>
  new RegExp(
    `(?<![\\p{L}\\p{N}])(?:${[...terms].sort((a, b) => b.length - a.length).map(escapeRegExp).join('|')})(?![\\p{L}\\p{N}])`,
    'giu',
  );

/**
 * Markdown (notes are markdown) as the plain text it shows: links and images as their text, and
 * without heading, quote and list markers, emphasis, code marks, fences and HTML tags, on one line.
 * A light strip, not a parser: it only has to read well in an excerpt and match what's indexed.
 */
export function plainText(markdown: string): string {
  return markdown
    .replace(/^[ \t]*(?:```|~~~).*$/gm, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\[[^\]]*\]/g, '$1')
    .replace(/<((?:https?|mailto):[^>\s]+)>/g, '$1')
    .replace(/<\/?[A-Za-z][^>]*>/g, ' ')
    .replace(/^[ \t]*(?:>[ \t]?)+/gm, '')
    .replace(/^[ \t]*(?:[-*_][ \t]*){3,}$/gm, ' ')
    .replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, '')
    .replace(/^[ \t]*(?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/gm, '')
    .replace(/\*+|~~|`+/g, '')
    .replace(/(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The part of `notes`, as plain text (see `plainText`), around the first of `terms` (matched
 * words, as the index reports them), with every match inside it marked. Starts and ends between
 * words, with "…" where it cuts.
 */
export function excerptOf(notes: string, terms: readonly string[]): { text: string; ranges: [number, number][] } | null {
  const plain = plainText(notes);
  const first = termPattern(terms).exec(plain);
  if (first === null) return null;
  let start = Math.max(0, first.index - EXCERPT_LEAD);
  let end = Math.min(plain.length, start + EXCERPT_LENGTH);
  if (start > 0) {
    const space = plain.indexOf(' ', start - 1);
    start = space === -1 || space >= first.index ? first.index : space + 1;
  }
  if (end < plain.length) {
    const space = plain.lastIndexOf(' ', end);
    if (space > first.index + first[0].length) end = space;
  }
  const lead = start > 0 ? '…' : '';
  const body = plain.slice(start, end);
  const ranges: [number, number][] = [];
  const pattern = termPattern(terms);
  for (let match = pattern.exec(body); match !== null; match = pattern.exec(body)) {
    // A match at the very start of the body is only a whole word if the character before is not a letter.
    if (match.index === 0 && start > 0 && /[\p{L}\p{N}]/u.test(plain.charAt(start - 1))) continue;
    ranges.push([lead.length + match.index, lead.length + match.index + match[0].length]);
  }
  return { text: `${lead}${body}${end < plain.length ? '…' : ''}`, ranges };
}

/** Commands whose label matches `text`, best first, with the same typo tolerance as search. */
export function matchCommands<T extends { id: string; label: string }>(text: string, commands: readonly T[]): T[] {
  if (words(text).length === 0) return [];
  const index = new MiniSearch<{ i: number; label: string }>({ idField: 'i', fields: ['label'] });
  index.addAll(commands.map((command, i) => ({ i, label: command.label })));
  return index.search(text, SEARCH_OPTIONS).flatMap((result) => {
    const command = commands[result.id as number];
    return command === undefined ? [] : [command];
  });
}
