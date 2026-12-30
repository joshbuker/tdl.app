import type { FilterGroup } from '@tdl/domain';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createBuilderSession } from './builder-session.ts';
import {
  addCondition,
  filterOf,
  removeItem,
  setField,
  setValue,
  type DraftGroup,
} from './filter-builder.ts';

const text = (...texts: string[]): FilterGroup => ({
  match: 'all',
  items: texts.map((value) => ({ field: 'title', op: 'contains', text: value })),
});
const keyAt = (draft: DraftGroup, index: number): string => draft.items[index]?.key ?? '';
const typeIn = (draft: DraftGroup, index: number, typed: string): DraftGroup =>
  setValue(draft, keyAt(draft, index), { kind: 'text', text: typed });

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** A builder open on `stored`, whose stores take effect at once unless `refuse` is set. */
function open(stored: FilterGroup | null) {
  const world = { stored, refuse: false, writes: [] as (FilterGroup | null)[] };
  const followed = vi.fn();
  const session = createBuilderSession({
    filter: () => world.stored,
    store: (draft) => {
      if (world.refuse) return Promise.resolve(false);
      world.stored = filterOf(draft);
      world.writes.push(world.stored);
      return Promise.resolve(true);
    },
    onFollow: followed,
    pauseMs: 600,
  });
  /** Another device's change arrives. */
  const elsewhere = (filter: FilterGroup | null) => {
    world.stored = filter;
    session.follow();
  };
  return { world, session, followed, elsewhere };
}

describe('the open builder', () => {
  test('stores typing once it pauses, and a choice at once with the typing before it', async () => {
    const { world, session } = open(text('a'));
    session.change(typeIn(session.draft(), 0, 'ab'));
    await vi.advanceTimersByTimeAsync(599);
    expect(world.writes).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(world.writes).toEqual([text('ab')]);

    session.change(typeIn(session.draft(), 0, 'abc'));
    session.change({ ...session.draft(), match: 'any' });
    await vi.advanceTimersByTimeAsync(0);
    expect(world.writes.at(-1)).toEqual({ ...text('abc'), match: 'any' });
    expect(world.writes).toHaveLength(2);
  });

  test("typing not stored yet is kept over another device's change, and wins", async () => {
    const { world, session, followed, elsewhere } = open(text('milk'));
    session.change(typeIn(session.draft(), 0, 'paint'));
    elsewhere(text('fence'));
    expect(filterOf(session.draft())).toEqual(text('paint'));
    await vi.advanceTimersByTimeAsync(600);
    expect(world.stored).toEqual(text('paint'));
    expect(followed).not.toHaveBeenCalled();
  });

  test("removing a condition never filled in takes up another device's change, not its own old filter", async () => {
    const { world, session, followed, elsewhere } = open(text('paint'));
    session.change(addCondition(session.draft(), session.draft().key));
    elsewhere(text('paint', 'fence'));
    expect(session.draft().items).toHaveLength(2);
    expect(filterOf(session.draft())).toEqual(text('paint'));

    session.change(removeItem(session.draft(), keyAt(session.draft(), 1)));
    await vi.advanceTimersByTimeAsync(1000);
    expect(world.writes).toEqual([]);
    expect(world.stored).toEqual(text('paint', 'fence'));
    expect(filterOf(session.draft())).toEqual(text('paint', 'fence'));
    expect(followed).toHaveBeenCalledTimes(1);
  });

  test('opened on nothing, a blank condition added and removed stores nothing', async () => {
    const { world, session, elsewhere } = open(null);
    session.change(addCondition(session.draft(), session.draft().key));
    elsewhere(text('fence'));
    session.change(removeItem(session.draft(), keyAt(session.draft(), 0)));
    await vi.advanceTimersByTimeAsync(1000);
    expect(world.writes).toEqual([]);
    expect(filterOf(session.draft())).toEqual(text('fence'));
  });

  test('typing taken back before it is stored stores the filter as it was', async () => {
    const { world, session } = open(text('a'));
    session.change(typeIn(session.draft(), 0, 'ab'));
    session.change(typeIn(session.draft(), 0, 'a'));
    await vi.advanceTimersByTimeAsync(600);
    expect(world.stored).toEqual(text('a'));
  });

  test('a last condition emptied, then removed, is still stored as removed', async () => {
    const { world, session } = open(text('a'));
    // As while quick filters are what is shown: emptying it stores nothing by itself.
    const store = vi.fn((draft: DraftGroup) => {
      if (draft.items.length === 0) world.stored = null;
      return Promise.resolve(true);
    });
    const quick = createBuilderSession({
      filter: () => world.stored,
      store,
      onFollow: () => undefined,
      pauseMs: 600,
    });
    void session;
    quick.change(typeIn(quick.draft(), 0, ''));
    await vi.advanceTimersByTimeAsync(700);
    expect(quick.draft().items).toHaveLength(1);
    quick.change(removeItem(quick.draft(), keyAt(quick.draft(), 0)));
    await vi.advanceTimersByTimeAsync(0);
    expect(world.stored).toBeNull();
  });

  test('one refused while open is tried again with the next change', async () => {
    const { world, session } = open(text('a'));
    world.refuse = true;
    session.change({ ...session.draft(), match: 'any' });
    await vi.advanceTimersByTimeAsync(0);
    world.refuse = false;
    session.change(setField(session.draft(), 'none', 'title'));
    await vi.advanceTimersByTimeAsync(600);
    expect(world.stored).toEqual({ ...text('a'), match: 'any' });
  });

  test('closing stores what is typed, and one refused then is never tried again', async () => {
    const { world, session } = open(text('a'));
    session.change(typeIn(session.draft(), 0, 'ab'));
    await session.end();
    expect(world.stored).toEqual(text('ab'));

    const other = open(text('a'));
    other.session.change(typeIn(other.session.draft(), 0, 'ab'));
    other.world.refuse = true;
    await other.session.end();
    other.world.refuse = false;
    // The user has removed the filter since, and hides the tab.
    other.world.stored = null;
    await other.session.flush();
    expect(other.world.stored).toBeNull();
    // Closed, it follows nothing.
    other.session.follow();
    expect(other.followed).not.toHaveBeenCalled();
  });
});
