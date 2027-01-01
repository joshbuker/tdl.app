import { PAGES, trimPlaces, type Id, type Page, type TreeDirection, type TreePlace } from '@tdl/domain';
import type { JsonValue } from '@tdl/sync';
import { z } from 'zod';
import type { KeyValue } from './platform.ts';

/** The KeyValue keys: the open places of each direction, whether the tree is reversed, and the pages whose hint was dismissed. */
export const OPEN_AFTER_KEY = 'tree.open.after';
export const OPEN_BEFORE_KEY = 'tree.open.before';
export const REVERSED_KEY = 'tree.reversed';
export const HINTS_KEY = 'hints.dismissed';

const OPEN_KEYS: Record<TreeDirection, string> = { after: OPEN_AFTER_KEY, before: OPEN_BEFORE_KEY };

const placesSchema = z.array(z.array(z.string()));
const reversedSchema = z.boolean();
const hintsSchema = z.array(z.enum(PAGES));

export interface PageMemoryView {
  open: Readonly<Record<TreeDirection, readonly TreePlace[]>>;
  reversed: boolean;
  dismissedHints: readonly Page[];
}

const nothing = (): PageMemoryView => ({ open: { after: [], before: [] }, reversed: false, dismissedHints: [] });

/**
 * What the device remembers about a page, for every preset at once (Tree view spec): the tree's open
 * branches and direction, and the hints dismissed. A change shows at once and is stored after, so
 * folding never waits for storage.
 */
export class PageMemory {
  private readonly onError: (error: unknown) => void;
  private keyValue: KeyValue | null = null;
  private current = nothing();
  /** Counts loads and resets, so a load or write of an earlier session doesn't land in this one. */
  private generation = 0;
  /** The last write: each waits for the one before, so the newest is what stays stored. */
  private writes: Promise<void> = Promise.resolve();

  /** `onError` hears of a write that failed; what is shown stays. */
  constructor(onError: (error: unknown) => void) {
    this.onError = onError;
  }

  /** Replaces what is in memory with what `keyValue` holds. */
  async load(keyValue: KeyValue): Promise<void> {
    const generation = ++this.generation;
    const [after, before, reversed, hints] = await Promise.all([OPEN_AFTER_KEY, OPEN_BEFORE_KEY, REVERSED_KEY, HINTS_KEY].map((key) => keyValue.get(key)));
    if (generation !== this.generation) return;
    this.keyValue = keyValue;
    this.current = {
      open: { after: parsedPlaces(after), before: parsedPlaces(before) },
      reversed: reversedSchema.safeParse(reversed).data ?? false,
      dismissedHints: hintsSchema.safeParse(hints).data ?? [],
    };
  }

  /** Forgets it in memory (the stored values are cleared with the rest of the key-value store). */
  reset(): void {
    this.generation += 1;
    this.keyValue = null;
    this.current = nothing();
  }

  view(): PageMemoryView {
    return this.current;
  }

  /** `change` gets the places as they are by now. `known`: the tasks on the device (see `trimPlaces`). */
  changeOpenPlaces(direction: TreeDirection, change: (places: readonly TreePlace[]) => TreePlace[], known: ReadonlySet<Id>): Promise<void> {
    const places = trimPlaces(change(this.current.open[direction]), known);
    return this.keep({ open: { ...this.current.open, [direction]: places } }, OPEN_KEYS[direction], places as string[][]);
  }

  setReversed(reversed: boolean): Promise<void> {
    return this.keep({ reversed }, REVERSED_KEY, reversed);
  }

  dismissHint(page: Page): Promise<void> {
    const dismissedHints = [...this.current.dismissedHints.filter((other) => other !== page), page];
    return this.keep({ dismissedHints }, HINTS_KEY, dismissedHints);
  }

  /** Shows `change` at once, then stores `value` under `key` after the writes before it. Does nothing until loaded. */
  private keep(change: Partial<PageMemoryView>, key: string, value: JsonValue): Promise<void> {
    const { keyValue, generation } = this;
    if (keyValue === null) return Promise.resolve();
    this.current = { ...this.current, ...change };
    this.writes = this.writes
      .then(() => (generation === this.generation ? keyValue.set(key, value) : undefined))
      .catch(this.onError);
    return this.writes;
  }
}

function parsedPlaces(value: unknown): TreePlace[] {
  const places = placesSchema.safeParse(value).data ?? [];
  // Every task named counts as known, so only the limit applies: places are trimmed to the device's tasks at the next change.
  return trimPlaces(places, new Set(places.flat()));
}
