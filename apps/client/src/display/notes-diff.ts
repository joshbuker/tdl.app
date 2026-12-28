import { diffWordsWithSpace } from 'diff';
import type { ActivityEntry } from './activity/entries.ts';

// What changed between two versions of a task's notes, for an opened "Edited the notes" entry
// (docs/design-decisions/notes-diff.md). The only module that uses the `diff` package.

type Notes = NonNullable<ActivityEntry['notes']>;

/** A stretch of text; the `same` and `removed` ones make up the old text, `same` and `added` the new. */
export interface NotesPart {
  kind: 'same' | 'added' | 'removed';
  text: string;
}

export type NotesDiff =
  | { kind: 'words'; parts: NotesPart[] }
  /** Comparing took too long: show the two texts whole. */
  | { kind: 'whole' };

/** Compares two texts by words, whitespace included, giving up after `timeoutMs`. */
export function notesDiff(before: string, after: string, timeoutMs = 200): NotesDiff {
  // Nothing to compare, and a long text would run out of time finding that out.
  if (before === '' || after === '') {
    return { kind: 'words', parts: partsOf({ same: '', removed: before, added: after }) };
  }
  const changes = diffWordsWithSpace(before, after, { timeout: timeoutMs });
  if (changes === undefined) return { kind: 'whole' };

  const runs: Run[] = [];
  let run: Run = { same: '', removed: '', added: '' };
  for (const { value, added, removed } of changes) {
    if (added) run.added += value;
    else if (removed) run.removed += value;
    else {
      runs.push(run);
      run = { same: value, removed: '', added: '' };
    }
  }
  runs.push(run);
  return { kind: 'words', parts: joinPhrases(runs).flatMap(partsOf) };
}

/** Unchanged text, then what was removed and added after it. */
interface Run {
  same: string;
  removed: string;
  added: string;
}

const partsOf = ({ same, removed, added }: Run): NotesPart[] =>
  (
    [
      { kind: 'same', text: same },
      { kind: 'removed', text: removed },
      { kind: 'added', text: added },
    ] as const
  ).filter(({ text }) => text !== '');

/**
 * Joins replaced words with only whitespace between them, which reads as one phrase replaced by
 * another. Otherwise the spaces two unrelated phrases share would break them up, word by word.
 */
function joinPhrases(runs: readonly Run[]): Run[] {
  const joined: Run[] = [];
  for (const run of runs) {
    const last = joined.at(-1);
    if (
      last !== undefined &&
      last.removed + last.added !== '' &&
      run.removed + run.added !== '' &&
      last.removed + run.removed !== '' &&
      last.added + run.added !== '' &&
      run.same.trim() === ''
    ) {
      last.removed += run.same + run.removed;
      last.added += run.same + run.added;
    } else {
      joined.push({ ...run });
    }
  }
  return joined;
}

/** A part as shown: line breaks have no width, so a change of nothing else marks where they are. */
export function visibleText({ kind, text }: NotesPart): string {
  return kind === 'same' || text.trim() !== '' ? text : text.replace(/\r?\n|\r/g, '↵\n');
}

/** What an opened notes entry offers to copy: the text it replaced, or the one that lost; null if there is none. */
export function notesCopy({
  before,
  after,
  lost,
}: Notes): { labelKey: string; text: string } | null {
  const text = lost ? after : before;
  if (text === null || text === '') return null;
  return { labelKey: lost ? 'activity.copyVersion' : 'activity.copyOld', text };
}
