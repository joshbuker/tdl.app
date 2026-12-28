import type { Person } from '@tdl/domain';
import { describe, expect, test } from 'vitest';
import type { Text } from '../date-text.ts';
import type { ActivityEntry } from './entries.ts';
import {
  activityContext,
  countShown,
  flagKey,
  isPlaceholder,
  keptLine,
  lineKey,
  madeBy,
  peopleNamed,
  timeOf,
} from './section.ts';
import { english, house, must } from './test-devices.ts';

const entry = (over: Partial<ActivityEntry> = {}): ActivityEntry => ({
  id: 'e1',
  at: new Date('2026-12-07T14:12:00Z'),
  authorId: 'alice',
  mine: true,
  deviceId: null,
  line: { label: { key: 'history.createTask' } },
  flag: null,
  kept: null,
  notes: null,
  ...over,
});
const theirs = (over: Partial<ActivityEntry> = {}): ActivityEntry =>
  entry({ authorId: 'bob', mine: false, ...over });
const bob: Person = { id: 'bob', username: 'bob', givenName: 'Bob', familyName: 'Hill' };
const known = (id: string): Person | null => (id === 'bob' ? bob : null);
const nobody = (): null => null;
const firefox = new Map([
  ['phone', { kind: 'browser' as const, browser: 'Firefox', os: 'Linux' }],
  ['tablet', { kind: 'android' as const }],
]);

describe('activityContext', () => {
  test('names lists and tasks, those in the Trash too, and nothing it does not hold', async () => {
    const { alice, list, fence, ids, context } = await house();
    const gate = must(await alice.createTask(list, 'Paint gate'));
    await alice.trashTask(gate);
    await alice.sync();
    const options = context(alice, 'alice');

    const made = activityContext(alice.state(), ids.alice, options);

    expect(made.userId).toBe(ids.alice);
    expect(made.listTitle(list)).toBe('House');
    expect(made.taskTitle(fence)).toBe('Paint fence');
    expect(made.taskTitle(gate)).toBe('Paint gate');
    expect(made.listTitle('unknown')).toBeNull();
    expect(made.taskTitle('unknown')).toBeNull();
  });

  test('names tags, a deleted one by its last title, and none whose title it does not hold', async () => {
    const { alice, ids, context } = await house();
    const phone = must(await alice.createTag({ title: 'Phone' }));
    const errands = must(await alice.createTag({ title: 'Errand' }));
    must(await alice.setTagField(errands, 'title', 'Errands'));
    must(await alice.deleteTag(errands));
    const state = alice.state();
    state.deletedTagTitles.set('untitled', '');

    const made = activityContext(state, ids.alice, context(alice, 'alice'));

    expect(made.tagTitle(phone)).toBe('Phone');
    expect(made.tagTitle(errands)).toBe('Errands');
    expect(made.tagTitle('untitled')).toBeNull();
    expect(made.tagTitle('unknown')).toBeNull();
  });
});

describe('peopleNamed', () => {
  test('other authors, and people named only as having made what was kept, once each', () => {
    const what: Text = { key: 'activity.keptChange' };
    expect(
      peopleNamed([
        entry({ kept: { authorId: 'carol', mine: false, what } }),
        theirs(),
        theirs({ kept: { authorId: 'alice', mine: true, what } }),
      ]),
    ).toEqual(['bob', 'carol']);
  });

  test('nobody when the user made everything', () => {
    expect(peopleNamed([entry()])).toEqual([]);
  });
});

describe('countShown', () => {
  const list = (...ids: string[]) => ids.map((id) => entry({ id }));

  test('the newest at first, or all when there are fewer', () => {
    expect(countShown(list('d', 'c', 'b', 'a'), new Set(), 2)).toBe(2);
    expect(countShown(list('a'), new Set(), 2)).toBe(1);
  });

  test('entries shown before stay as newer ones arrive', () => {
    expect(countShown(list('e', 'd', 'c', 'b', 'a'), new Set(['d', 'c']), 2)).toBe(3);
  });

  test('the others stay when the oldest one shown is gone', () => {
    expect(countShown(list('d', 'c', 'a'), new Set(['d', 'c', 'b']), 1)).toBe(2);
  });
});

describe('madeBy', () => {
  test("the user's own entries name the device", () => {
    expect(english(madeBy(entry({ deviceId: 'phone' }), nobody, firefox))).toBe(
      'You · Firefox on Linux',
    );
    expect(english(madeBy(entry({ deviceId: 'tablet' }), nobody, firefox))).toBe(
      'You · Android app',
    );
  });

  test('just "You" when no name is known for the device, or the server made the change', () => {
    expect(english(madeBy(entry({ deviceId: 'lost' }), nobody, firefox))).toBe('You');
    expect(english(madeBy(entry(), nobody, firefox))).toBe('You');
  });

  test("someone else's name, without a device, or that it was someone else until it is known", () => {
    expect(english(madeBy(theirs(), known, firefox))).toBe('Bob Hill');
    expect(english(madeBy(theirs(), nobody, firefox))).toBe('Someone else');
  });
});

describe('keptLine', () => {
  const what: Text = { key: 'activity.quoted', params: { title: 'Stain fence' } };

  test('says whose change was kept', () => {
    const line = (kept: ActivityEntry['kept'], person = known) => {
      const text = keptLine(entry({ kept }), person, english);
      return text === null ? null : english(text);
    };
    expect(line({ authorId: 'bob', mine: false, what })).toBe('Bob Hill’s “Stain fence” was kept');
    expect(line({ authorId: 'dan', mine: false, what })).toBe(
      'Someone else’s “Stain fence” was kept',
    );
    expect(line({ authorId: 'alice', mine: true, what })).toBe('Your “Stain fence” was kept');
    expect(line(null)).toBeNull();
  });
});

describe('the words around an entry', () => {
  const label: Text = { key: 'activity.renamed' };
  const from: Text = { text: 'A' };
  const to: Text = { text: 'B' };

  test('an old and a new value, only one of them, or neither', () => {
    expect(lineKey({ label, from, to })).toBe('activity.lineChanged');
    expect(lineKey({ label, to })).toBe('activity.lineSet');
    expect(lineKey({ label, from })).toBe('activity.lineCleared');
    expect(lineKey({ label })).toBeNull();
  });

  test('each flag has words', () => {
    expect(
      ['overridden', 'completedTwice', 'madeTwice'].map((f) =>
        english({ key: flagKey(f as 'overridden') }),
      ),
    ).toEqual(['Overridden', 'Completed twice', 'Made twice']);
  });

  test('a deleted task or a hidden list is a placeholder, not a title', () => {
    expect(isPlaceholder({ key: 'activity.deletedTask' })).toBe(true);
    expect(isPlaceholder({ key: 'activity.anotherList' })).toBe(true);
    expect(isPlaceholder({ text: 'a deleted task' })).toBe(false);
    expect(isPlaceholder({ key: 'activity.quoted', params: { title: 'x' } })).toBe(false);
  });

  test("the time is in the account's zone and format", () => {
    const o = {
      locale: 'en-US',
      timeZone: 'Europe/Paris',
      hour12: false,
      today: Temporal.PlainDate.from('2026-12-07'),
    };
    expect(timeOf(entry(), o)).toBe('15:12');
    expect(timeOf(entry(), { ...o, hour12: true })).toMatch(/^3:12\sPM$/);
  });
});
