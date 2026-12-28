import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { flagsOf, type ConflictFlag, type FlaggableOp } from '../src/conflicts.ts';
import type { JsonValue } from '../src/operations.ts';
import { at, createLink, createTask, moveTask, removeLink, restore, setField, trash, type TestOp } from './ops.ts';

const alice = 'alice';
const bob = 'bob';

/** An edit of task t1's `field` at test time `n`, made on `author`'s device after seeing `replaced`. */
const edit = (field: string, value: JsonValue, n: number, author: string, replaced: TestOp | null = null): TestOp =>
  setField('task', 't1', field, value, at(n, author), author, { replaces: replaced?.id ?? null });

const outcome = (result: string, occurrence: string | null, n: number, author: string, replaced: TestOp | null = null): TestOp =>
  edit('outcome', { result, occurrence, at: new Date(n).toISOString() }, n, author, replaced);

const completed = (n: number): string => new Date(n).toISOString();
const monday = '2026-12-28';
const tuesday = '2026-12-29';

const overriddenBy = (kept: FlaggableOp): ConflictFlag => ({ kind: 'overridden', kept: kept.id });
const twiceWith = (...others: FlaggableOp[]): ConflictFlag => ({ kind: 'twice', with: others.map((op) => op.id) });

function expectFlags(ops: readonly FlaggableOp[], expected: readonly (readonly [FlaggableOp, ConflictFlag])[]): void {
  expect(flagsOf(ops)).toEqual(new Map(expected.map(([op, flag]) => [op.id, flag])));
}

describe('changes with nothing to flag', () => {
  test('no operations, and operations in no chain, have no flags', () => {
    expectFlags([], []);
    expectFlags([createTask('t1', 'l1', at(1), alice), createLink('k1', 't1', 't2', at(2), alice), removeLink('k1', at(3), alice), removeLink('k1', at(4), bob)], []);
  });

  test('edits that each replaced the one before have no flags, even with the same value', () => {
    const first = edit('title', 'Milk', 1, alice);
    const second = edit('title', 'Bread', 2, bob, first);
    const third = edit('title', 'Bread', 3, alice, second);
    expectFlags([first, second, third], []);
  });
});

describe('overridden', () => {
  test("alice and bob rename offline, bob last: alice's is overridden", () => {
    const first = edit('title', 'Milk', 1, alice);
    const alices = edit('title', 'Oat milk', 2, alice, first);
    const bobs = edit('title', 'Soy milk', 3, bob, first);
    expectFlags([first, alices, bobs], [[alices, overriddenBy(bobs)]]);
  });

  test("alice renames twice offline, bob renames last: only alice's second is overridden", () => {
    const first = edit('title', 'Oat milk', 1, alice);
    const second = edit('title', 'Rice milk', 2, alice, first);
    const bobs = edit('title', 'Soy milk', 3, bob);
    expectFlags([first, second, bobs], [[second, overriddenBy(bobs)]]);
  });

  test("someone renames again after both synced: alice's stays overridden, by bob's", () => {
    const alices = edit('title', 'Oat milk', 1, alice);
    const bobs = edit('title', 'Soy milk', 2, bob);
    const later = edit('title', 'Bread', 3, alice, bobs);
    const latest = edit('title', 'Butter', 4, bob, later);
    expectFlags([alices, bobs, later, latest], [[alices, overriddenBy(bobs)]]);
  });

  test("alice completes and marks incomplete offline, bob completes last: alice's marking incomplete is overridden", () => {
    const completes = edit('completedAt', completed(1), 1, alice);
    const reopens = edit('completedAt', null, 2, alice, completes);
    const bobs = edit('completedAt', completed(3), 3, bob);
    expectFlags([completes, reopens, bobs], [[reopens, overriddenBy(bobs)]]);
  });

  test('one completes an occurrence, the other skips it later: the completion is overridden', () => {
    const completes = outcome('completed', monday, 1, alice);
    const skips = outcome('skipped', monday, 2, bob);
    expectFlags([completes, skips], [[completes, overriddenBy(skips)]]);
  });

  test("one person's phone and laptop, both offline: the same rules apply", () => {
    const phone = setField('task', 't1', 'title', 'Oat milk', at(1, 'phone'), alice);
    const laptop = setField('task', 't1', 'title', 'Soy milk', at(2, 'laptop'), alice);
    expectFlags([phone, laptop], [[phone, overriddenBy(laptop)]]);
  });

  test("bob's rename falls between two of alice's: it is overridden by her second", () => {
    const first = edit('title', 'Oat milk', 1, alice);
    const bobs = edit('title', 'Soy milk', 2, bob);
    const second = edit('title', 'Rice milk', 3, alice, first);
    expectFlags([first, bobs, second], [[bobs, overriddenBy(second)]]);
  });

  test('a chain that forks twice: each losing edit names the edit kept over it', () => {
    const first = edit('title', 'a', 1, alice);
    const lost1 = edit('title', 'b', 2, bob, first);
    const kept1 = edit('title', 'c', 3, alice, first);
    const lost2 = edit('title', 'd', 4, bob, kept1);
    const kept2 = edit('title', 'e', 5, alice, kept1);
    expectFlags([first, lost1, kept1, lost2, kept2], [[lost1, overriddenBy(kept1)], [lost2, overriddenBy(kept2)]]);
  });

  test('an edit replaced by one that itself lost has no flag', () => {
    const first = edit('title', 'a', 1, alice);
    const seenByBob = edit('title', 'b', 2, alice, first);
    const bobs = edit('title', 'c', 3, bob, seenByBob);
    const kept = edit('title', 'd', 4, 'carol', first);
    expectFlags([first, seenByBob, bobs, kept], [[bobs, overriddenBy(kept)]]);
  });

  test('moves to different lists', () => {
    const alices = moveTask('t1', 'l2', at(1, alice), alice);
    const bobs = moveTask('t1', 'l3', at(2, bob), bob);
    expectFlags([alices, bobs], [[alices, overriddenBy(bobs)]]);
  });

  test('trash against restore', () => {
    const trashed = trash('task', 't1', at(1, alice), alice);
    const restored = restore('task', 't1', at(2, alice), alice, { replaces: trashed.id });
    const trashedAgain = trash('task', 't1', at(3, alice), alice, { replaces: restored.id });
    const bobRestores = restore('task', 't1', at(4, bob), bob, { replaces: trashed.id });
    expectFlags([trashed, restored, trashedAgain, bobRestores], [[trashedAgain, overriddenBy(bobRestores)]]);
  });

  test('different fields, and the same field of different records, never conflict', () => {
    expectFlags(
      [
        edit('title', 'Milk', 1, alice),
        edit('notes', 'Oat', 2, bob),
        setField('task', 't2', 'title', 'Bread', at(3, bob), bob),
        setField('list', 't1', 'title', 'Groceries', at(4, bob), bob),
        moveTask('t1', 'l2', at(5, alice), alice),
        trash('task', 't1', at(6, bob), bob),
      ],
      [],
    );
  });
});

describe('made twice', () => {
  test('both complete offline: both are twice', () => {
    const alices = edit('completedAt', completed(1), 1, alice);
    const bobs = edit('completedAt', completed(2), 2, bob);
    expectFlags([alices, bobs], [[alices, twiceWith(bobs)], [bobs, twiceWith(alices)]]);
  });

  test.each([
    ['set the same deadline', 'deadline', '2026-12-31'],
    ['clear the deadline', 'deadline', null],
  ])('both %s: both are twice', (_what, field, value) => {
    const first = edit(field, '2026-12-30', 1, alice);
    const alices = edit(field, value, 2, alice, first);
    const bobs = edit(field, value, 3, bob, first);
    expectFlags([first, alices, bobs], [[alices, twiceWith(bobs)], [bobs, twiceWith(alices)]]);
  });

  test('both set the same rule: both are twice, though the server returns its keys in another order', () => {
    const alices = edit('recurrence', { kind: 'fixed', unit: 'week', weekdays: [1, 3] }, 1, alice);
    const bobs = edit('recurrence', { unit: 'week', weekdays: [1, 3], kind: 'fixed' }, 2, bob);
    expectFlags([alices, bobs], [[alices, twiceWith(bobs)], [bobs, twiceWith(alices)]]);
  });

  test('rules that differ in one value or key are different values', () => {
    const first = edit('recurrence', { unit: 'week', weekdays: [1, 3] }, 1, alice);
    const second = edit('recurrence', { unit: 'week', weekdays: [1, 4] }, 2, bob);
    const third = edit('recurrence', { unit: 'week', weekdays: [1, 4], every: 2 }, 3, 'carol');
    expectFlags([first, second, third], [[first, overriddenBy(third)], [second, overriddenBy(third)]]);
  });

  test('both move the task to the same list, or trash it: both are twice, whatever each replaced', () => {
    const firstMove = moveTask('t1', 'l2', at(1, alice), alice);
    const alicesMove = moveTask('t1', 'l3', at(2, alice), alice, { replaces: firstMove.id });
    const bobsMove = moveTask('t1', 'l3', at(3, bob), bob);
    const alicesTrash = trash('task', 't1', at(4, alice), alice);
    const bobsTrash = trash('task', 't1', at(5, bob), bob);
    expectFlags(
      [firstMove, alicesMove, bobsMove, alicesTrash, bobsTrash],
      [
        [alicesMove, twiceWith(bobsMove)],
        [bobsMove, twiceWith(alicesMove)],
        [alicesTrash, twiceWith(bobsTrash)],
        [bobsTrash, twiceWith(alicesTrash)],
      ],
    );
  });

  test('three people make the same change: the kept one names both others, oldest first', () => {
    const alices = edit('completedAt', completed(1), 1, alice);
    const bobs = edit('completedAt', completed(2), 2, bob);
    const carols = edit('completedAt', completed(3), 3, 'carol');
    expectFlags([alices, bobs, carols], [[alices, twiceWith(carols)], [bobs, twiceWith(carols)], [carols, twiceWith(alices, bobs)]]);
  });
});

describe('outcomes of a recurring task', () => {
  test('both complete the same occurrence: both are twice', () => {
    const alices = outcome('completed', monday, 1, alice);
    const bobs = outcome('completed', monday, 2, bob);
    expectFlags([alices, bobs], [[alices, twiceWith(bobs)], [bobs, twiceWith(alices)]]);
  });

  test("alice completes Monday and Tuesday offline, bob completes Monday last: both Mondays are twice, alice's Tuesday is overridden", () => {
    const mondays = outcome('completed', monday, 1, alice);
    const tuesdays = outcome('completed', tuesday, 2, alice, mondays);
    const bobs = outcome('completed', monday, 3, bob);
    expectFlags([mondays, tuesdays, bobs], [[mondays, twiceWith(bobs)], [bobs, twiceWith(mondays)], [tuesdays, overriddenBy(bobs)]]);
  });

  test("bob completes Monday between alice's Monday and Tuesday: both Mondays are twice, and bob's isn't also overridden", () => {
    const mondays = outcome('completed', monday, 1, alice);
    const bobs = outcome('completed', monday, 2, bob);
    const tuesdays = outcome('completed', tuesday, 3, alice, mondays);
    expectFlags([mondays, bobs, tuesdays], [[mondays, twiceWith(bobs)], [bobs, twiceWith(mondays)]]);
  });

  test("a completion made knowing of an earlier one of the same occurrence isn't twice", () => {
    const first = outcome('completed', monday, 1, alice);
    const between = outcome('completed', tuesday, 2, alice, first);
    const again = outcome('completed', monday, 3, bob, between);
    expectFlags([first, between, again], []);
  });

  test("the phone completes Monday and Tuesday offline, the laptop Monday last, then the phone Tuesday again after syncing: only the Mondays are twice", () => {
    const phoneMonday = outcome('completed', monday, 1, 'phone');
    const phoneTuesday = outcome('completed', tuesday, 2, 'phone', phoneMonday);
    const laptopMonday = outcome('completed', monday, 3, 'laptop');
    const synced = [phoneMonday, phoneTuesday, laptopMonday];
    const flags = [
      [phoneMonday, twiceWith(laptopMonday)],
      [laptopMonday, twiceWith(phoneMonday)],
      [phoneTuesday, overriddenBy(laptopMonday)],
    ] as const;
    expectFlags(synced, flags);
    expectFlags([...synced, outcome('completed', tuesday, 4, 'phone', laptopMonday)], flags);
  });

  test("two complete an occurrence offline, a third completes it knowing of the later one: the third isn't twice", () => {
    const alices = outcome('completed', monday, 1, alice);
    const bobs = outcome('completed', monday, 2, bob);
    const carols = outcome('completed', monday, 3, 'carol', bobs);
    expectFlags([alices, bobs, carols], [[alices, twiceWith(bobs)], [bobs, twiceWith(alices)]]);
  });

  test("two complete an occurrence offline, then it is reopened and completed again: the last isn't twice", () => {
    const alices = outcome('completed', monday, 1, alice);
    const bobs = outcome('completed', monday, 2, bob);
    const reopened = edit('outcome', null, 3, 'carol', bobs);
    const again = outcome('completed', monday, 4, 'carol', reopened);
    expectFlags([alices, bobs, reopened, again], [[alices, twiceWith(bobs)], [bobs, twiceWith(alices)]]);
  });

  test("alice and then bob complete Monday and Tuesday offline: the Mondays are twice, alice's Tuesday is overridden by bob's Monday", () => {
    const alicesMonday = outcome('completed', monday, 1, alice);
    const alicesTuesday = outcome('completed', tuesday, 2, alice, alicesMonday);
    const bobsMonday = outcome('completed', monday, 3, bob);
    const bobsTuesday = outcome('completed', tuesday, 4, bob, bobsMonday);
    expectFlags(
      [alicesMonday, alicesTuesday, bobsMonday, bobsTuesday],
      [[alicesMonday, twiceWith(bobsMonday)], [bobsMonday, twiceWith(alicesMonday)], [alicesTuesday, overriddenBy(bobsMonday)]],
    );
  });

  test('three people complete the same occurrence, none knowing of the others: each is twice with both others, oldest first', () => {
    const alices = outcome('completed', monday, 1, alice);
    const bobs = outcome('completed', monday, 2, bob);
    const carols = outcome('completed', monday, 3, 'carol');
    expectFlags([alices, bobs, carols], [[alices, twiceWith(bobs, carols)], [bobs, twiceWith(alices, carols)], [carols, twiceWith(alices, bobs)]]);
  });

  test('completions of no known occurrence are only twice when one was kept over the other', () => {
    const first = outcome('completed', null, 1, alice);
    const second = outcome('completed', null, 2, alice, first);
    const bobs = outcome('completed', null, 3, bob);
    expectFlags([first, second, bobs], [[second, twiceWith(bobs)], [bobs, twiceWith(second)]]);
  });
});

describe("a later edit replaced one that isn't here", () => {
  const missing = edit('title', 'refused', 2, alice);

  test('no earlier edit of that chain is flagged; later ones and other chains are', () => {
    const early = edit('title', 'a', 1, alice);
    const alsoEarly = edit('title', 'a', 1, bob);
    const afterGap = edit('title', 'b', 3, alice, missing);
    const lost = edit('title', 'c', 4, bob, afterGap);
    const kept = edit('title', 'd', 5, alice, afterGap);
    const alicesNotes = edit('notes', 'x', 1, alice);
    const bobsNotes = edit('notes', 'y', 2, bob);
    expectFlags(
      [early, alsoEarly, afterGap, lost, kept, alicesNotes, bobsNotes],
      [[lost, overriddenBy(kept)], [alicesNotes, overriddenBy(bobsNotes)]],
    );
  });

  test('a gap in an edit that lost still hides the flags before it', () => {
    const early = edit('title', 'a', 1, alice);
    const lost = edit('title', 'b', 3, alice, missing);
    const kept = edit('title', 'c', 4, bob);
    expectFlags([early, lost, kept], [[lost, overriddenBy(kept)]]);
  });

  test("completions of the same occurrence with the gap between them aren't twice", () => {
    const alices = outcome('completed', monday, 1, alice);
    const refused = outcome('completed', tuesday, 2, bob, alices);
    const bobs = outcome('completed', monday, 3, bob, refused);
    expectFlags([alices, bobs], []);
  });
});

test('the order operations arrive in makes no difference', () => {
  const mondays = outcome('completed', monday, 1, alice);
  const bobs = outcome('completed', monday, 2, bob);
  const tuesdays = outcome('completed', tuesday, 3, alice, mondays);
  const title = edit('title', 'a', 1, alice);
  const ops = [
    mondays,
    bobs,
    outcome('completed', monday, 4, 'carol'),
    tuesdays,
    title,
    edit('title', 'b', 2, alice, title),
    edit('title', 'c', 3, bob, title),
    edit('title', 'c', 4, 'carol', title),
    edit('completedAt', completed(1), 1, alice),
    edit('completedAt', completed(2), 2, bob),
    moveTask('t1', 'l2', at(1, alice), alice),
    moveTask('t1', 'l3', at(2, bob), bob),
  ];
  const expected = flagsOf(ops);
  expect(expected.size).toBeGreaterThan(0);
  fc.assert(
    fc.property(fc.shuffledSubarray(ops, { minLength: ops.length }), (shuffled) => {
      expect(flagsOf(shuffled)).toEqual(expected);
    }),
  );
});

test('a chain of 5,000 edits is walked to its end', () => {
  const lost = edit('notes', 'lost', 1, bob);
  const ops = [lost];
  let last: TestOp | null = null;
  for (let n = 2; n <= 5001; n += 1) {
    last = edit('notes', `version ${String(n)}`, n, alice, last);
    ops.push(last);
  }
  const [, kept] = ops;
  if (kept === undefined) throw new Error('no edits');
  expectFlags(ops, [[lost, overriddenBy(kept)]]);
});

describe('many identical changes, none made knowing of the others', () => {
  const COUNT = 10_000;
  /** Well over the time it takes (under 0.1 s, on an idle machine), and under what pairing each with each took. */
  const LIMIT_MS = 2_000;

  const timed = (ops: readonly FlaggableOp[]): Map<string, ConflictFlag> => {
    const before = Date.now();
    const flags = flagsOf(ops);
    expect(Date.now() - before).toBeLessThan(LIMIT_MS);
    return flags;
  };

  test('completions of one occurrence are all twice, each with others of them', () => {
    const ops = Array.from({ length: COUNT }, (_, n) => outcome('completed', monday, n + 1, n % 2 === 0 ? alice : bob));
    const flags = timed(ops);
    expect(flags.size).toBe(COUNT);
    for (const [id, flag] of flags) {
      if (flag.kind !== 'twice') throw new Error('expected twice');
      expect(flag.with.length).toBeGreaterThan(0);
      expect(flag.with).not.toContain(id);
    }
  });

  test('completions made knowing of older ones, each of another, are all twice', () => {
    const others = Array.from({ length: COUNT / 2 }, (_, n) => outcome('skipped', tuesday, 2 * n + 1, alice));
    const ops = others.flatMap((other, n) => [other, outcome('completed', monday, 2 * n + 2, bob, others[Math.floor(n / 2)])]);
    const flags = timed(ops);
    for (const op of ops) if (op.authorId === bob) expect(flags.get(op.id)?.kind).toBe('twice');
  });

  test('notes are twice with the one that was kept, which is twice with them', () => {
    const ops = Array.from({ length: COUNT }, (_, n) => edit('notes', 'Two coats', n + 1, alice));
    const kept = ops.at(-1);
    if (kept === undefined) throw new Error('no edits');
    const flags = timed(ops);
    expect(flags.size).toBe(COUNT);
    for (const op of ops.slice(0, -1)) expect(flags.get(op.id)).toEqual(twiceWith(kept));
  });
});
