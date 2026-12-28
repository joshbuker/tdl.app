import type { Id } from '@tdl/domain';
import { chainOf, replacesOf, type ChainKey, type JsonValue } from './operations.ts';
import { byHlc, type AuthoredOperation } from './state.ts';

export type ConflictFlag =
  /** `kept` is the operation whose change was kept over this one. */
  | { kind: 'overridden'; kept: Id }
  /** `with` is another operation that made the same change. */
  | { kind: 'twice'; with: Id };

/** What `flagsOf` reads, so that both operations and history entries can be passed. */
export type FlaggableOp = Pick<AuthoredOperation, 'id' | 'hlc' | 'record' | 'authorId' | 'meta' | 'content'>;

/** An operation in its chain. */
interface Edit {
  op: FlaggableOp;
  /** The edit this one replaced; null if it replaced none, or one that isn't here. */
  replaced: Edit | null;
  /** Whether another edit replaced this one. */
  wasReplaced: boolean;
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
    flagSameOccurrence(edits, flags);
    flagLosers(edits, flags);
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
    const edit: Edit = { op, replaced, wasReplaced: false };
    earlier.set(op.id, edit);
    edits.push(edit);
  }
  return edits;
}

/** Flags outcomes that record the same thing for the same occurrence, each made without knowing of the other, wherever they are in the chain. */
function flagSameOccurrence(edits: readonly Edit[], flags: Map<Id, ConflictFlag>): void {
  const groups = new Map<string, Edit[]>();
  for (const edit of edits) {
    const outcome = outcomeIn(edit.op);
    // Two outcomes of no known occurrence may be of different ones.
    if (outcome === null || outcome.occurrence === null) continue;
    const key = JSON.stringify(outcome);
    const same = groups.get(key) ?? [];
    groups.set(key, same);
    const known = editsKnownTo(edit, same[0]);
    for (const other of same) {
      if (known.has(other)) continue;
      if (!flags.has(other.op.id)) flags.set(other.op.id, { kind: 'twice', with: edit.op.id });
      if (!flags.has(edit.op.id)) flags.set(edit.op.id, { kind: 'twice', with: other.op.id });
    }
    same.push(edit);
  }
}

/** The edits that `edit` replaced, directly or through others, back to `oldest`; none if there is no `oldest`. */
function editsKnownTo(edit: Edit, oldest: Edit | undefined): Set<Edit> {
  const known = new Set<Edit>();
  if (oldest === undefined) return known;
  for (let next = edit.replaced; next !== null && byHlc(next.op, oldest.op) >= 0; next = next.replaced) known.add(next);
  return known;
}

/** Flags each edit that nothing replaced, except the current one, and the edit kept over it when both made the same change. */
function flagLosers(edits: readonly Edit[], flags: Map<Id, ConflictFlag>): void {
  // From the newest edit back, `kept` follows the winning line: the current edit and those it replaced, directly or through others.
  let kept = edits.at(-1);
  if (kept === undefined) return;
  for (const edit of edits.slice(0, -1).reverse()) {
    if (edit === kept.replaced) {
      kept = edit;
    } else if (!edit.wasReplaced && !flags.has(edit.op.id)) {
      if (sameJson(meaningOf(edit.op), meaningOf(kept.op))) {
        flags.set(edit.op.id, { kind: 'twice', with: kept.op.id });
        flags.set(kept.op.id, { kind: 'twice', with: edit.op.id });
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
