import type { Id } from '@tdl/domain';
import { historyOf } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import {
  at,
  createLink,
  createTag,
  createTagging,
  createTask,
  createList,
  deleteTag,
  moveTask,
  removeTagging,
  restore,
  setField,
  trash,
  type TestOp,
} from '../../../../../packages/sync/test/ops.ts';
import { activityEntries, type ActivityContext } from './entries.ts';
import { keptText, lineContext } from './lines.ts';
import { english, house, inWords, must } from './test-devices.ts';

const ctx: ActivityContext = {
  locale: 'en-US',
  timeZone: 'Europe/London',
  hour12: undefined,
  today: Temporal.PlainDate.from('2026-12-07'),
  userId: 'alice',
  listTitle: (id) => ({ house: 'House', garden: 'Garden' })[id] ?? null,
  taskTitle: () => null,
  tagTitle: (id) => ({ phone: 'Phone', errands: 'Errands', home: 'Home' })[id] ?? null,
};

/** How `ops` on the task "t", created in the list "house", read, newest first; without its creation. */
const told = (ops: TestOp[], options: Partial<ActivityContext> = {}): string[] =>
  activityEntries(historyOf([createTask('t', 'house', at(1), 'alice'), ...ops], 't'), {
    ...ctx,
    ...options,
  })
    .map((entry) => inWords(entry, (id) => id))
    .slice(0, -1);

/** Changes to one field, each replacing the one before. */
function chain(field: string, ...values: (string | null)[]): TestOp[] {
  const ops: TestOp[] = [];
  for (const value of values) {
    const replaces = ops.at(-1)?.id ?? null;
    ops.push(setField('task', 't', field, value, at(10 + ops.length), 'alice', { replaces }));
  }
  return ops;
}

describe('dates', () => {
  test.each([
    ['deadline', 'deadline'],
    ['schedule', 'schedule'],
    ['prioritizeDate', 'prioritize date'],
  ])('%s: set, changed and cleared', (field, name) => {
    expect(told(chain(field, '2026-12-11', '2027-01-04', null, '2026-12-14'))).toEqual([
      `Set the ${name}: Mon, Dec 14`,
      `Cleared the ${name}: Mon, Jan 4, 2027 →`,
      `Changed the ${name}: Fri, Dec 11 → Mon, Jan 4, 2027`,
      `Set the ${name}: Fri, Dec 11`,
    ]);
  });

  test('duration: set, changed and cleared', () => {
    expect(told(chain('duration', 'PT15M', 'PT2H', null))).toEqual([
      'Cleared the duration: 2 hours →',
      'Changed the duration: 15 min → 2 hours',
      'Set the duration: 15 min',
    ]);
  });

  test("a time is in the viewer's zone and format", () => {
    const ops = chain('schedule', '2026-12-11T23:30+00:00[Europe/London]');
    expect(told(ops).map((words) => words.replace(/\s/g, ' '))).toEqual([
      'Set the schedule: Fri, Dec 11 11:30 PM',
    ]);
    expect(told(ops, { timeZone: 'Europe/Paris', hour12: false })).toEqual([
      'Set the schedule: Sat, Dec 12 00:30',
    ]);
  });

  test('the same date reads by the options of each call, whatever was asked before', () => {
    const ops = chain('deadline', '2026-12-11');
    const read = (options: Partial<ActivityContext>) => told(ops, options)[0];
    expect(read({})).toBe('Set the deadline: Fri, Dec 11');
    expect(read({ locale: 'de' })).toBe('Set the deadline: Fr., 11. Dez.');
    expect(read({ today: Temporal.PlainDate.from('2027-01-02') })).toBe(
      'Set the deadline: Fri, Dec 11, 2026',
    );
    expect(read({})).toBe('Set the deadline: Fri, Dec 11');
  });

  test('the same time reads by the time zone and the hours of each call', () => {
    const ops = chain('schedule', '2026-12-11T23:30+00:00[Europe/London]');
    const read = (options: Partial<ActivityContext>) => told(ops, options)[0]?.replace(/\s/g, ' ');
    expect(read({})).toBe('Set the schedule: Fri, Dec 11 11:30 PM');
    expect(read({ timeZone: 'Europe/Paris' })).toBe('Set the schedule: Sat, Dec 12 12:30 AM');
    expect(read({})).toBe('Set the schedule: Fri, Dec 11 11:30 PM');
    expect(read({ hour12: false })).toBe('Set the schedule: Fri, Dec 11 23:30');
  });

  test('the words of dates are kept between calls, but of no more than 10,000 dates', () => {
    const first = lineContext(ctx).dateText('2026-12-11');
    expect(lineContext(ctx).dateText('2026-12-11')).toBe(first);
    const start = Temporal.PlainDate.from('2027-01-01');
    for (let n = 0; n < 10_000; n += 1) {
      lineContext(ctx).dateText(start.add({ days: n }).toString());
    }
    const again = lineContext(ctx).dateText('2026-12-11');
    expect(again).toEqual(first);
    expect(again).not.toBe(first);
  });

  test("when the replaced change isn't on this device, only the new value shows", () => {
    const missing = { replaces: 'refused' };
    expect(
      told([
        setField('task', 't', 'title', 'Stain fence', at(2), 'alice', missing),
        setField('task', 't', 'deadline', '2026-12-11', at(3), 'alice', missing),
        setField('task', 't', 'schedule', null, at(4), 'alice', missing),
        moveTask('t', 'garden', at(5), 'alice', missing),
      ]),
    ).toEqual([
      'Moved it: Garden',
      'Cleared the schedule',
      'Changed the deadline: Fri, Dec 11',
      'Renamed it: Stain fence',
    ]);
  });
});

test('a repeat: set, changed, stopped, and one whose old rule is not known', () => {
  const rule = (weekday: string, anchor = '2026-12-07') => ({
    kind: 'fixed',
    unit: 'week',
    every: 1,
    weekdays: [weekday],
    anchor,
  });
  const set = (n: number, value: ReturnType<typeof rule> | null, replaces: Id | null) =>
    setField('task', 't', 'recurrence', value, at(n), 'alice', { replaces });
  const first = set(2, rule('mon'), null);
  const second = set(3, rule('sat'), first.id);
  const third = set(4, null, second.id);
  const again = set(5, rule('mon'), third.id);
  // The same words from another start: nothing to compare.
  const moved = set(6, rule('mon', '2026-12-14'), again.id);
  expect(told([first, second, third, again, moved, set(7, rule('sun'), 'refused')])).toEqual([
    'Changed the repeat: Every Sun',
    'Set to repeat every Mon',
    'Set to repeat every Mon',
    'Stopped repeating: Every Sat →',
    'Changed the repeat: Every Mon → Every Sat',
    'Set to repeat every Mon',
  ]);
});

describe('completion, the Trash and moves', () => {
  test('completed, and marked incomplete', () => {
    expect(told(chain('completedAt', '2026-12-07T10:00:00Z', null))).toEqual([
      'Marked it incomplete',
      'Completed it',
    ]);
  });

  test('moved to the Trash and restored', () => {
    const trashed = trash('task', 't', at(2), 'alice');
    expect(told([trashed, restore('task', 't', at(3), 'alice', { replaces: trashed.id })])).toEqual(
      ['Restored it', 'Moved it to the Trash'],
    );
  });

  test("moves name both lists, the first from the list it was created in; a list the viewer can't see has no name", () => {
    const first = moveTask('t', 'garden', at(2), 'alice');
    const second = moveTask('t', 'secret', at(3), 'bob', { replaces: first.id });
    const third = moveTask('t', 'house', at(4), 'bob', { replaces: second.id });
    // The list is on the feed too, but only `listTitle` says whether the viewer sees it.
    expect(told([createList('secret', at(1), 'bob'), first, second, third])).toEqual([
      'Moved it: another list → House',
      'Moved it: Garden → another list',
      'Moved it: House → Garden',
    ]);
  });

  test('a move that was kept names its list, unless the viewer cannot see it', () => {
    const alices = moveTask('t', 'garden', at(2, 'a'), 'alice');
    const words = (listId: Id) => told([alices, moveTask('t', listId, at(3, 'b'), 'bob')])[1];
    expect(words('house')).toBe(
      'Moved it: House → Garden [overridden] bob’s move to “House” was kept',
    );
    expect(words('secret')).toBe(
      'Moved it: House → Garden [overridden] bob’s move to another list was kept',
    );
  });

  test('a change this version has no words for is still listed', () => {
    expect(told(chain('mood', 'good'))).toEqual(['Changed it']);
    expect(told(chain('outcome', 'odd', null))).toEqual(['Changed it', 'Changed it']);
  });

  test('so is one with a malformed value from the feed', () => {
    const noWeekdays = { kind: 'fixed', unit: 'week', every: 1, anchor: '2026-12-07' };
    const badResult = { result: 'eaten', occurrence: '2026-12-07', at: '2026-12-07T09:00:00Z' };
    const badSlot = { result: 'completed', occurrence: 5, at: '2026-12-07T09:00:00Z' };
    for (const [field, value] of [
      ['recurrence', noWeekdays],
      ['recurrence', 5],
      ['outcome', badResult],
      ['outcome', badSlot],
    ] as const) {
      const op = setField('task', 't', field, value, at(10), 'alice', { replaces: null });
      expect(told([op])).toEqual(['Changed it']);
    }
  });
});

describe('what was kept', () => {
  const kept = (field: string, value: string | null) =>
    told([
      setField('task', 't', field, field === 'title' ? 'A' : null, at(2, 'a'), 'alice'),
      setField('task', 't', field, value, at(3, 'b'), 'bob'),
    ])[1]?.replace(/^.*\] /, '');

  test('names the title, date or duration', () => {
    expect(kept('title', 'Stain fence')).toBe('bob’s “Stain fence” was kept');
    expect(kept('schedule', '2026-12-11')).toBe('bob’s schedule, Fri, Dec 11, was kept');
    expect(kept('deadline', '2026-12-11')).toBe('bob’s deadline, Fri, Dec 11, was kept');
    expect(kept('prioritizeDate', '2026-12-11')).toBe(
      'bob’s prioritize date, Fri, Dec 11, was kept',
    );
    expect(kept('duration', 'PT2H')).toBe('bob’s duration, 2 hours, was kept');
    expect(kept('completedAt', '2026-12-07T10:00:00Z')).toBe('bob’s change was kept');
  });

  test('a cleared date is a change', () => {
    const ops = [
      setField('task', 't', 'deadline', '2026-12-11', at(2, 'a'), 'alice'),
      setField('task', 't', 'deadline', null, at(3, 'b'), 'bob'),
    ];
    expect(told(ops)[1]).toBe('Set the deadline: Fri, Dec 11 [overridden] bob’s change was kept');
  });

  test('as a sentence', () => {
    const what = { text: '“Stain fence”' };
    expect(english(keptText({ mine: false, what }, 'bob'))).toBe('bob’s “Stain fence” was kept');
    expect(english(keptText({ mine: true, what }, 'alice'))).toBe('Your “Stain fence” was kept');
  });
});

describe('links', () => {
  async function linked() {
    const h = await house();
    const paint = must(await h.alice.createTask(h.list, 'Buy paint'));
    const link = must(await h.alice.addLink(paint, h.fence));
    return { ...h, paint, link };
  }

  test('each task says what the other one is to it, under its current title', async () => {
    const { alice, fence, paint, link, told } = await linked();
    must(await alice.setTaskField(paint, 'title', 'Buy green paint'));
    must(await alice.removeLink(link));
    expect(told(fence).slice(0, 2)).toEqual([
      'alice: Removed the prerequisite “Buy green paint”',
      'alice: Added the prerequisite “Buy green paint”',
    ]);
    expect(told(paint).filter((words) => words.includes('requisite'))).toEqual([
      'alice: Removed the postrequisite “Paint fence”',
      'alice: Added the postrequisite “Paint fence”',
    ]);
  });

  test('its reason: set, changed and cleared', async () => {
    const { alice, fence, paint, link, told } = await linked();
    for (const reason of ['Dries slowly', 'Needs a day', '']) {
      must(await alice.setLinkField(link, 'reason', reason));
    }
    expect(told(fence).slice(0, 3)).toEqual([
      'alice: Cleared the reason for the prerequisite “Buy paint”: Needs a day →',
      'alice: Changed the reason for the prerequisite “Buy paint”: Dries slowly → Needs a day',
      'alice: Changed the reason for the prerequisite “Buy paint”: Dries slowly',
    ]);
    expect(told(paint)[0]).toBe(
      'alice: Cleared the reason for the postrequisite “Paint fence”: Needs a day →',
    );
    expect(told(paint)[2]).toBe(
      'alice: Changed the reason for the postrequisite “Paint fence”: Dries slowly',
    );
  });

  test('its kind, switched: named from each side', async () => {
    const { alice, fence, paint, link, told } = await linked();
    must(await alice.setLinkField(link, 'kind', 'soft'));
    must(await alice.setLinkField(link, 'kind', 'hard'));
    expect(told(fence).slice(0, 2)).toEqual([
      'alice: Made “Buy paint” a required prerequisite',
      'alice: Made “Buy paint” a preferred prerequisite',
    ]);
    expect(told(paint).slice(0, 2)).toEqual([
      'alice: Made “Paint fence” a required postrequisite',
      'alice: Made “Paint fence” a preferred postrequisite',
    ]);
  });

  test('a switch that lost to a concurrent one is flagged', async () => {
    const { alice, bob, fence, link, sync, wait, told } = await linked();
    must(await alice.setLinkField(link, 'kind', 'soft'));
    await sync(alice, bob);
    must(await alice.setLinkField(link, 'kind', 'hard'));
    must(await alice.setLinkField(link, 'kind', 'soft'));
    wait(1);
    must(await bob.setLinkField(link, 'kind', 'hard'));
    await sync(alice, bob);
    expect(told(fence).slice(0, 2)).toEqual([
      'bob: Made “Buy paint” a required prerequisite',
      'alice: Made “Buy paint” a preferred prerequisite [overridden] bob’s change was kept',
    ]);
  });

  test('a field or kind this version has no words for is still listed', () => {
    const link = createLink('k', 'other', 't', at(2), 'alice');
    const set = (field: string, value: string) =>
      told([link, setField('link', 'k', field, value, at(3), 'alice')])[0];
    expect(set('mood', 'good')).toBe('Changed a link');
    expect(set('kind', 'odd')).toBe('Changed a link');
  });

  test('a permanently deleted task is "a deleted task"', async () => {
    const { alice, server, fence, paint, link, told } = await linked();
    must(await alice.setLinkField(link, 'kind', 'soft'));
    await alice.sync();
    server.purge({ type: 'task', id: paint });
    await alice.sync();
    expect(told(fence).slice(0, 2)).toEqual([
      'alice: Made a deleted task a preferred prerequisite',
      'alice: Added the prerequisite a deleted task',
    ]);
  });
});

test('subtasks are named as they were called then', async () => {
  const { alice, fence, told } = await house();
  const id = must(await alice.addSubtask(fence, 'Brush'));
  must(await alice.setSubtaskField(id, 'checked', true));
  must(await alice.setSubtaskField(id, 'title', 'Two brushes'));
  must(await alice.setSubtaskField(id, 'checked', false));
  must(await alice.removeSubtask(id));
  expect(told().slice(0, 5)).toEqual([
    'alice: Removed the subtask “Two brushes”',
    'alice: Unchecked the subtask “Two brushes”',
    'alice: Renamed a subtask to “Two brushes”',
    'alice: Checked the subtask “Brush”',
    'alice: Added the subtask “Brush”',
  ]);
});

describe('tags', () => {
  const picked = { action: 'picked' };
  const add = (id: Id, tagId: Id, n: number) =>
    createTagging(id, 't', tagId, at(n), 'alice', picked);
  const remove = (id: Id, n: number) => removeTagging(id, at(n), 'alice', picked);
  /** Tags the task had before. */
  const had = (...tagIds: Id[]) =>
    tagIds.map((tagId, n) => createTagging(`had-${tagId}`, 't', tagId, at(2 + n), 'alice'));

  test('added or removed: one, two and three of them', () => {
    expect(told([add('1', 'phone', 10)])).toEqual(['Added the tag “Phone”']);
    expect(told([add('1', 'phone', 10), add('2', 'errands', 11)])).toEqual([
      'Added the tags “Phone” and “Errands”',
    ]);
    expect(told([...had('phone'), remove('had-phone', 10)])[0]).toBe('Removed the tag “Phone”');
    expect(
      told([
        ...had('phone', 'errands', 'home'),
        remove('had-phone', 10),
        remove('had-errands', 11),
        remove('had-home', 12),
      ])[0],
    ).toBe('Removed the tags “Phone”, “Errands”, and “Home”');
  });

  test("names are joined in the user's language", () => {
    expect(told([add('1', 'phone', 10), add('2', 'errands', 11)], { locale: 'de' })).toEqual([
      'Added the tags “Phone” und “Errands”',
    ]);
  });

  test('added and removed in one action are one entry', () => {
    expect(told([...had('errands'), remove('had-errands', 10), add('1', 'phone', 11)])).toEqual([
      'Changed the tags: added “Phone”, removed “Errands”',
      'Added the tag “Errands”',
    ]);
  });

  test('two taggings of one tag, removed at once, name it once', () => {
    const twice = [...had('phone'), createTagging('again', 't', 'phone', at(5), 'alice')];
    expect(told([...twice, remove('had-phone', 10), remove('again', 11)])[0]).toBe(
      'Removed the tag “Phone”',
    );
  });

  test("a tag that can't be named is left out, and so is an entry of nothing else", () => {
    expect(told([add('1', 'secret', 10)])).toEqual([]);
    expect(told([add('1', 'secret', 10), add('2', 'phone', 11)])).toEqual([
      'Added the tag “Phone”',
    ]);
    expect(told([...had('secret'), remove('had-secret', 10), add('1', 'phone', 11)])).toEqual([
      'Added the tag “Phone”',
    ]);
    const deletion = deleteTag('secret', at(20), 'alice');
    expect(told([createTag('secret', at(1), 'alice'), ...had('secret'), deletion])).toEqual([]);
  });

  test('a deleted tag goes by its last title, only on tasks that had it', async () => {
    const { alice, list, fence, told } = await house();
    const gate = must(await alice.createTask(list, 'Paint gate'));
    const phone = must(await alice.createTag({ title: 'Phone' }));
    must(await alice.addTag(fence, phone));
    must(await alice.addTag(gate, phone));
    must(await alice.removeTag(gate, phone));
    must(await alice.setTagField(phone, 'title', 'Calls'));
    must(await alice.deleteTag(phone));
    expect(told(fence)).toEqual([
      'alice: Removed the tag “Calls”: the tag was deleted',
      'alice: Added the tag “Calls”',
      'alice: Created the task',
    ]);
    expect(told(gate).slice(0, 2)).toEqual([
      'alice: Removed the tag “Calls”',
      'alice: Added the tag “Calls”',
    ]);
  });

  test('the same tag added on two devices has no flag', async () => {
    const { alice, device, fence, sync, told } = await house();
    const phone = must(await alice.createTag({ title: 'Phone' }));
    await alice.sync();
    const tablet = await device('alice', 'alice-tablet');
    for (const replica of [alice, tablet]) must(await replica.addTag(fence, phone));
    await sync(alice, tablet);
    expect(told().slice(0, 2)).toEqual([
      'alice: Added the tag “Phone”',
      'alice: Added the tag “Phone”',
    ]);
  });
});
