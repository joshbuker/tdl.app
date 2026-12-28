import type { Id } from '@tdl/domain';
import { byHlc, chainOf, replacesOf, type ChainKey, type JsonValue } from './operations.ts';
import type { AuthoredOperation } from './state.ts';

export type ConflictFlag =
  /** `kept` is the operation whose change was kept over this one. */
  | { kind: 'overridden'; kept: Id }
  /**
   * `with`: the operations it was matched with, oldest first, as they made the same change: the
   * one kept over it, those it was kept over, or the other outcomes of the same occurrence (at
   * most the oldest `MAX_SAME_OUTCOMES`).
   */
  | { kind: 'twice'; with: readonly Id[] };

/**
 * How many outcomes of the same occurrence each names. Far more than any honest history has, and
 * it keeps one full of them, which every reader's device works out, from growing with their square.
 */
const MAX_SAME_OUTCOMES = 50;

/** What `flagsOf` reads, so that both operations and history entries can be passed. */
export type FlaggableOp = Pick<AuthoredOperation, 'id' | 'hlc' | 'record' | 'authorId' | 'meta' | 'content'>;

/** An operation in its chain. */
interface Edit {
  op: FlaggableOp;
  /** The edit this one replaced; null if it replaced none, or one that isn't here. */
  replaced: Edit | null;
  /** Whether another edit replaced this one. */
  wasReplaced: boolean;
  /** The edits that made the same change, not knowing of it, nor it of them (see `ConflictFlag`). */
  same: Edit[];
}

/**
 * The flags of `ops` (all operations of the records concerned, in any order), by operation ID:
 * which changes lost to one made without knowing of them, and which were made twice. When it
 * can't tell whether a change lost, because an edit is missing, the change has no flag.
 */
export function flagsOf(ops: readonly FlaggableOp[]): Map<Id, ConflictFlag> {
  const chains = new Map<ChainKey, FlaggableOp[]>();
  for (const op of ops) {
    const key = chainOf(op);
    if (key === null) continue;
    const chain = chains.get(key);
    if (chain === undefined) chains.set(key, [op]);
    else chain.push(op);
  }
  const flags = new Map<Id, ConflictFlag>();
  for (const chain of chains.values()) {
    const edits = tellableEdits(chain.sort(byHlc));
    pairSameOccurrence(edits);
    flagLosers(edits, flags);
    for (const { op, same } of edits) {
      if (same.length === 0) continue;
      flags.set(op.id, { kind: 'twice', with: same.map((other) => other.op).sort(byHlc).map(({ id }) => id) });
    }
  }
  return flags;
}

/** The edits of a chain (given oldest first) from the last one that replaced an edit that isn't here: nothing is known of those before it. */
function tellableEdits(chain: readonly FlaggableOp[]): Edit[] {
  const earlier = new Map<Id, Edit>();
  let edits: Edit[] = [];
  for (const op of chain) {
    const replaces = replacesOf(op) ?? null;
    const replaced = replaces === null ? null : (earlier.get(replaces) ?? null);
    if (replaced !== null) replaced.wasReplaced = true;
    else if (replaces !== null) edits = [];
    const edit: Edit = { op, replaced, wasReplaced: false, same: [] };
    earlier.set(op.id, edit);
    edits.push(edit);
  }
  return edits;
}

/**
 * Pairs outcomes that record the same thing for the same occurrence, wherever they are in the
 * chain, when the later was made without knowing of the earlier: it replaced nothing, or an edit
 * older than that one. The author of one that replaced a newer edit may have seen the earlier one.
 */
function pairSameOccurrence(edits: readonly Edit[]): void {
  const groups = new Map<string, Edit[]>();
  for (const edit of edits) {
    const outcome = outcomeIn(edit.op);
    // Two outcomes of no known occurrence may be of different ones.
    if (outcome === null || outcome.occurrence === null) continue;
    const key = JSON.stringify(outcome);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [edit]);
    else group.push(edit);
  }
  for (const group of groups.values()) pairGroup(group);
}

/** Pairs the outcomes of one occurrence that say the same, given oldest first. */
function pairGroup(group: readonly Edit[]): void {
  /** For each, the index of the oldest one its author can't have seen: its own if there is none. */
  const unseenFrom = group.map(({ replaced }) => (replaced === null ? 0 : countUpTo(group, replaced)));
  /** The lowest of those among the outcomes after the one at hand. */
  let lowestLater = Infinity;
  for (let i = group.length - 1; i >= 0; i -= 1) {
    const edit = group[i];
    const from = unseenFrom[i];
    if (edit === undefined || from === undefined) continue;
    const same = group.slice(from, Math.min(i, from + MAX_SAME_OUTCOMES));
    // Then those made later without knowing of it. Looked for only if there is one.
    for (let later = i + 1; lowestLater <= i && later < group.length && same.length < MAX_SAME_OUTCOMES; later += 1) {
      const other = group[later];
      if (other !== undefined && (unseenFrom[later] ?? Infinity) <= i) same.push(other);
    }
    edit.same = same;
    lowestLater = Math.min(lowestLater, from);
  }
}

/** How many edits of `group` (oldest first) are no newer than `edit`. */
function countUpTo(group: readonly Edit[], { op }: Edit): number {
  let [low, high] = [0, group.length];
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const other = group[middle];
    if (other !== undefined && byHlc(other.op, op) <= 0) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** Flags each edit that nothing replaced, except the current one, as overridden, or pairs it with the edit kept over it when both made the same change. Outcomes already paired are left. */
function flagLosers(edits: readonly Edit[], flags: Map<Id, ConflictFlag>): void {
  // From the newest edit back, `kept` follows the winning line: the current edit and those it replaced, directly or through others.
  let kept = edits.at(-1);
  if (kept === undefined) return;
  for (const edit of edits.slice(0, -1).reverse()) {
    if (edit === kept.replaced) {
      kept = edit;
    } else if (!edit.wasReplaced && edit.same.length === 0) {
      if (sameJson(meaningOf(edit.op), meaningOf(kept.op))) {
        edit.same.push(kept);
        kept.same.push(edit);
      } else {
        flags.set(edit.op.id, { kind: 'overridden', kept: kept.op.id });
      }
    }
  }
}

/** What an operation's change says, leaving out when it was made and what it replaced: equal for two that made the same change. */
function meaningOf(op: FlaggableOp): JsonValue {
  const { meta, content } = op;
  if (content === null) return { ...meta, replaces: null };
  if (content.field === 'completedAt') return content.value !== null;
  return outcomeIn(op) ?? content.value;
}

/** The result and occurrence of an operation that sets a recurring task's outcome; null for any other, or if it's malformed. */
function outcomeIn({ content }: FlaggableOp): { result: string; occurrence: string | null } | null {
  if (content?.field !== 'outcome' || !isJsonObject(content.value)) return null;
  const { result, occurrence } = content.value;
  if (typeof result !== 'string' || (typeof occurrence !== 'string' && occurrence !== null)) return null;
  return { result, occurrence };
}

const isJsonObject = (value: JsonValue): value is { [key: string]: JsonValue } =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Whether two values are equal, whatever the order of their keys: the server's database doesn't keep it. */
function sameJson(a: JsonValue | undefined, b: JsonValue | undefined): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, i) => sameJson(item, b[i]));
  if (a === undefined || b === undefined || !isJsonObject(a) || !isJsonObject(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => sameJson(a[key], b[key]));
}
