import { newId, type Id, type Recurrence } from '@tdl/domain';
import { historyOf, type Replica } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import {
  at,
  createSubtask,
  createTagging,
  createTask,
  removeTagging,
  setField,
  type TestOp,
} from '../../../../../packages/sync/test/ops.ts';
import { activityEntries, type ActivityContext } from './entries.ts';
import { asOneAction, everyMonday, house, inWords, must } from './test-devices.ts';

const daily: Recurrence = { kind: 'fixed', unit: 'day', every: 1, anchor: '2026-12-07' };

/** `house`, with "Paint fence" repeating every Monday on both alice's and bob's devices. */
async function repeatingHouse() {
  const h = await house();
  must(await h.alice.setRecurrence(h.fence, everyMonday, h.occurrence()));
  await h.sync(h.alice, h.bob);
  h.wait(60);
  /** What happened since, newest first. */
  const since = (): string[] => h.told().slice(0, -2);
  return { ...h, since };
}

describe('one user action, one entry', () => {
  test('a new task: its title, notes, dates and repeat are part of creating it', async () => {
    const { alice, list, told, occurrence } = await house();
    let id: Id = '';
    await asOneAction(alice, async (options) => {
      id = must(await alice.createTask(list, 'Bins', 'Both of them', options));
      must(await alice.setTaskField(id, 'deadline', '2026-12-11', options));
      must(await alice.setRecurrence(id, everyMonday, occurrence(), options));
      must(await alice.setTaskField(id, 'schedule', '2026-12-08', options));
    });
    expect(told(id)).toEqual(['alice: Created the task']);
  });

  test('a new task with tags is one entry, and so is one a subtask was converted to', async () => {
    const { alice, list, fence, told } = await house();
    const phone = must(await alice.createTag({ title: 'Phone' }));
    const errands = must(await alice.createTag({ title: 'Errands' }));
    let bins: Id = '';
    await asOneAction(alice, async (options) => {
      bins = must(await alice.createTask(list, 'Bins', '', options));
      for (const tag of [phone, errands]) must(await alice.addTag(bins, tag, options));
    });
    expect(told(bins)).toEqual(['alice: Created the task']);

    const subtask = must(await alice.addSubtask(fence, 'Buy brushes'));
    let brushes: Id = '';
    await asOneAction(alice, async (options) => {
      brushes = must(await alice.createTask(list, 'Buy brushes', '', options));
      must(await alice.addTag(brushes, phone, options));
      must(await alice.addLink(brushes, fence, 'hard', '', options));
      must(await alice.convertSubtask(subtask, brushes, options));
    });
    expect(told(brushes)).toEqual([
      'alice: Added the postrequisite “Paint fence”',
      'alice: Created the task',
    ]);
    expect(told(fence)[0]).toBe('alice: Converted the subtask “Buy brushes” to a task');
  });

  test('a new linked task with dates: created, and linked', async () => {
    const { alice, list, fence, told } = await house();
    let paint: Id = '';
    await asOneAction(alice, async (options) => {
      paint = must(await alice.createTask(list, 'Buy paint', '', options));
      must(await alice.setTaskField(paint, 'deadline', '2026-12-11', options));
      must(await alice.addLink(paint, fence, 'hard', '', options));
    });
    expect(told(paint)).toEqual([
      'alice: Added the postrequisite “Paint fence”',
      'alice: Created the task',
    ]);
    // The other task's history holds only the part about it.
    expect(told(fence)).toEqual([
      'alice: Added the prerequisite “Buy paint”',
      'alice: Created the task',
    ]);
  });

  test('converting a subtask: it became a task, which is linked', async () => {
    const { alice, list, fence, told } = await house();
    const brushes = must(await alice.addSubtask(fence, 'Buy brushes'));
    let task: Id = '';
    await asOneAction(alice, async (options) => {
      task = must(await alice.createTask(list, 'Buy two brushes', '', options));
      must(await alice.addLink(task, fence, 'hard', '', options));
      must(await alice.convertSubtask(brushes, task, options));
    });
    expect(told(fence)).toEqual([
      'alice: Converted the subtask “Buy brushes” to a task',
      'alice: Added the subtask “Buy brushes”',
      'alice: Created the task',
    ]);
    expect(told(task)).toEqual([
      'alice: Added the postrequisite “Paint fence”',
      'alice: Created the task',
    ]);
  });

  test("another author's change with the same action ID keeps its own entry", () => {
    const action = { action: 'a' };
    const ops = [
      createTask('t', 'l', at(1), 'alice', action),
      createSubtask('s', 't', at(2), 'alice', action),
      setField('subtask', 's', 'title', 'Sand it', at(3), 'alice', action),
      setField('task', 't', 'title', 'Stain fence', at(4, 'b'), 'bob', action),
      setField('subtask', 's', 'title', 'Prime it', at(5, 'b'), 'bob', action),
    ];
    const told = activityEntries(historyOf(ops, 't'), plain).map((e) => inWords(e, (id) => id));
    expect(told).toEqual([
      'Renamed a subtask to “Prime it”',
      'Renamed it: Stain fence',
      'Added the subtask “Sand it”',
      'Created the task',
    ]);
  });

  test('a conversion says so only to those who can tell a task was made: they see it, or its link', async () => {
    const { server, alice, bob, fence, sync, told } = await house();
    const secret = must(await alice.createList('Secret'));
    const convert = async (title: string, linked: boolean): Promise<Id> => {
      const subtask = must(await alice.addSubtask(fence, title));
      let task: Id = '';
      await asOneAction(alice, async (options) => {
        task = must(await alice.createTask(secret, title, '', options));
        if (linked) must(await alice.addLink(task, fence, 'hard', '', options));
        must(await alice.convertSubtask(subtask, task, options));
      });
      return task;
    };
    // The fake server sends everything, so what bob may not see is taken from his device here.
    const hidden = await convert('Buy a gift', false);
    await sync(alice, bob);
    server.forget({ type: 'task', id: hidden });
    await bob.sync();
    expect(told(fence, bob, 'bob')[0]).toBe('alice: Removed the subtask “Buy a gift”');
    expect(told()[0]).toBe('alice: Converted the subtask “Buy a gift” to a task');

    // Permanently deleted later: its link is still in the history, so they could see it.
    const deleted = await convert('Buy brushes', true);
    await sync(alice, bob);
    server.purge({ type: 'task', id: deleted });
    await sync(alice, bob);
    expect(told(fence, bob, 'bob')[0]).toBe('alice: Converted the subtask “Buy brushes” to a task');
  });

  test('a conversion that reads as a removal has no flag, and no other conversion says it was kept', async () => {
    const { server, alice, bob, list, fence, sync, wait, told } = await house();
    const secret = must(await alice.createList('Secret'));
    const subtask = must(await alice.addSubtask(fence, 'Buy a gift'));
    await sync(alice, bob);
    const convert = async (replica: Replica, into: Id): Promise<Id> => {
      let task: Id = '';
      await asOneAction(replica, async (options) => {
        task = must(await replica.createTask(into, 'Buy a gift', '', options));
        must(await replica.convertSubtask(subtask, task, options));
      });
      return task;
    };
    const hidden = await convert(alice, secret);
    wait(1);
    await convert(bob, list);
    await sync(alice, bob);
    server.forget({ type: 'task', id: hidden });
    await bob.sync();
    expect(told()[1]).toContain('[overridden] bob’s change was kept');
    expect(told(fence, bob, 'bob').slice(0, 2)).toEqual([
      'bob: Converted the subtask “Buy a gift” to a task',
      'alice: Removed the subtask “Buy a gift”',
    ]);
  });

  test('a conversion overridden by one that reads as a removal has no flag', () => {
    const ops = [
      createTask('t', 'l', at(1), 'alice'),
      createSubtask('s', 't', at(2), 'alice'),
      setField('subtask', 's', 'convertedTo', 'seen', at(3, 'a'), 'alice'),
      setField('subtask', 's', 'convertedTo', 'hidden', at(4, 'b'), 'bob'),
    ];
    const flags = (taskTitle: ActivityContext['taskTitle']) =>
      activityEntries(historyOf(ops, 't'), { ...plain, taskTitle })
        .slice(0, 2)
        .map(({ flag, kept }) => [flag, kept?.authorId]);
    expect(flags(() => 'Buy a gift')).toEqual([
      [null, undefined],
      ['overridden', 'bob'],
    ]);
    expect(flags((id) => (id === 'seen' ? 'Buy a gift' : null))).toEqual([
      [null, undefined],
      [null, undefined],
    ]);
  });

  test('completing an occurrence: the next dates and the unchecked subtasks are part of it', async () => {
    const { alice, fence, since, occurrence } = await repeatingHouse();
    const subtask = must(await alice.addSubtask(fence, 'Sand it'));
    must(await alice.setSubtaskField(subtask, 'checked', true));
    must(await alice.completeOccurrence(fence, 'completed', occurrence()));
    must(await alice.completeForever(fence, occurrence()));
    expect(since()).toEqual([
      'alice: Completed forever',
      'alice: Completed, for Mon, Dec 7',
      'alice: Checked the subtask “Sand it”',
      'alice: Added the subtask “Sand it”',
    ]);
  });

  test('setting a repeat: its first dates are part of it, and stopping it is a change of its own', async () => {
    const { alice, fence, told, occurrence } = await house();
    must(await alice.setRecurrence(fence, everyMonday, occurrence()));
    // Clearing the schedule of a repeating task also stops the repeat.
    must(await alice.setTaskField(fence, 'schedule', null));
    expect(told()).toEqual([
      'alice: Stopped repeating: Every Mon →',
      'alice: Cleared the schedule: Mon, Dec 7 →',
      'alice: Set to repeat every Mon',
      'alice: Created the task',
    ]);
  });

  test("a new link's kind and reason are part of adding it", async () => {
    const { alice, list, fence, told } = await house();
    const paint = must(await alice.createTask(list, 'Buy paint'));
    must(await alice.addLink(paint, fence, 'soft', 'It dries slowly'));
    expect(told()[0]).toBe('alice: Added the prerequisite “Buy paint”');
    expect(told()).toHaveLength(2);
  });

  test('moving a subtask: the new keys of its neighbours are part of it', async () => {
    const { alice, bob, fence, sync, told } = await house();
    // Added at the same place on two devices, so the two have equal keys.
    must(await alice.addSubtask(fence, 'Sand it'));
    must(await bob.addSubtask(fence, 'Prime it'));
    await sync(alice, bob);
    const last = must(await alice.addSubtask(fence, 'Paint it'));
    const before = alice.history(fence).length;
    must(await alice.moveSubtask(last, 1));
    expect(alice.history(fence).length - before).toBeGreaterThan(1);
    expect(told().slice(0, 2)).toEqual([
      'alice: Moved the subtask “Paint it”',
      'alice: Added the subtask “Paint it”',
    ]);
  });

  test('two quick moves of subtasks, in the same millisecond, stay two entries', async () => {
    const { alice, fence, told } = await house();
    const ids: Id[] = [];
    for (const title of ['A', 'B', 'C']) ids.push(must(await alice.addSubtask(fence, title)));
    must(await alice.moveSubtask(ids[2] as Id, 0));
    must(await alice.moveSubtask(ids[1] as Id, 0));
    expect(told().slice(0, 2)).toEqual([
      'alice: Moved the subtask “B”',
      'alice: Moved the subtask “C”',
    ]);
  });
});

describe('flags', () => {
  test('a rename that lost says what was kept, and starts from what its author saw', async () => {
    const { alice, bob, fence, sync, wait, told } = await house();
    must(await alice.setTaskField(fence, 'title', 'Paint the fence'));
    wait(1);
    must(await bob.setTaskField(fence, 'title', 'Stain fence'));
    await sync(alice, bob);
    expect(told()).toEqual([
      'bob: Renamed it: Paint fence → Stain fence',
      'alice: Renamed it: Paint fence → Paint the fence [overridden] bob’s “Stain fence” was kept',
      'alice: Created the task',
    ]);
    // To bob, what was kept is his.
    expect(told(fence, bob, 'bob')[1]).toContain('your “Stain fence” was kept');
  });

  test('completed twice, on both', async () => {
    const { alice, bob, fence, sync, wait, told } = await house();
    must(await alice.setTaskField(fence, 'completedAt', '2026-12-07T10:00:00Z'));
    wait(1);
    must(await bob.setTaskField(fence, 'completedAt', '2026-12-07T10:01:00Z'));
    await sync(alice, bob);
    expect(told().slice(0, 2)).toEqual([
      'bob: Completed it [completedTwice]',
      'alice: Completed it [completedTwice]',
    ]);
  });

  test('the same change made twice, on both', async () => {
    const { alice, bob, fence, sync, wait, told } = await house();
    for (const replica of [alice, bob]) {
      must(await replica.setTaskField(fence, 'deadline', '2026-12-11'));
      wait(1);
    }
    await sync(alice, bob);
    expect(told().slice(0, 2)).toEqual([
      'bob: Set the deadline: Fri, Dec 11 [madeTwice]',
      'alice: Set the deadline: Fri, Dec 11 [madeTwice]',
    ]);
  });

  test('one completes an occurrence while another reschedules it: the kept schedule shows on the completion', async () => {
    const { alice, bob, fence, sync, wait, since, occurrence } = await repeatingHouse();
    must(await alice.completeOccurrence(fence, 'completed', occurrence()));
    wait(1);
    must(await bob.setTaskField(fence, 'schedule', '2026-12-11'));
    await sync(alice, bob);
    expect(since()).toEqual([
      'bob: Changed the schedule: Mon, Dec 7 → Fri, Dec 11',
      'alice: Completed, for Mon, Dec 7 [overridden] bob’s schedule, Fri, Dec 11, was kept',
    ]);
  });

  test("a reschedule that lost to a completion's next date is overridden by it", async () => {
    const { alice, bob, fence, sync, wait, since, occurrence } = await repeatingHouse();
    must(await alice.setTaskField(fence, 'schedule', '2026-12-11'));
    wait(1);
    must(await bob.completeOccurrence(fence, 'completed', occurrence()));
    await sync(alice, bob);
    expect(since()).toEqual([
      'bob: Completed, for Mon, Dec 7',
      'alice: Changed the schedule: Mon, Dec 7 → Fri, Dec 11 [overridden] bob’s schedule, Mon, Dec 14, was kept',
    ]);
  });

  test("a new repeat's first date doesn't flag the completion it was kept over", async () => {
    const { alice, bob, fence, sync, wait, since, occurrence } = await repeatingHouse();
    must(await alice.completeOccurrence(fence, 'completed', occurrence()));
    wait(1);
    must(await bob.setRecurrence(fence, daily, occurrence()));
    await sync(alice, bob);
    expect(since()).toEqual([
      'bob: Changed the repeat: Every Mon → Every day',
      'alice: Completed, for Mon, Dec 7',
    ]);
  });

  test('two completions that worked out different next dates only say completed twice', async () => {
    const { alice, bob, fence, sync, wait, since, occurrence } = await repeatingHouse();
    must(await alice.completeOccurrence(fence, 'completed', occurrence()));
    // A week later, the next Monday that hasn't passed is another one.
    wait(8 * 24 * 60);
    must(await bob.completeOccurrence(fence, 'completed', occurrence()));
    await sync(alice, bob);
    const schedules = alice
      .history(fence)
      .flatMap(({ change }) =>
        'field' in change && change.field === 'schedule' ? [change.value] : [],
      );
    expect(new Set(schedules.slice(-2)).size).toBe(2);
    expect(since()).toEqual([
      'bob: Completed, for Mon, Dec 7 [completedTwice]',
      'alice: Completed, for Mon, Dec 7 [completedTwice]',
    ]);
  });

  test('completing over a skip that came later is overridden by it', async () => {
    const { alice, bob, fence, sync, wait, since, occurrence } = await repeatingHouse();
    must(await alice.completeOccurrence(fence, 'completed', occurrence()));
    wait(1);
    must(await bob.completeOccurrence(fence, 'skipped', occurrence()));
    await sync(alice, bob);
    expect(since()).toEqual([
      'bob: Skipped',
      'alice: Completed, for Mon, Dec 7 [overridden] bob’s change was kept',
    ]);
  });

  test.each(['completed', 'skipped'] as const)(
    'completing forever, then the occurrence %s elsewhere: the task stays completed, so no flag',
    async (result) => {
      const { alice, bob, fence, sync, wait, since, occurrence } = await repeatingHouse();
      must(await alice.completeForever(fence, occurrence()));
      wait(1);
      must(await bob.completeOccurrence(fence, result, occurrence()));
      await sync(alice, bob);
      expect(alice.state().tasks.get(fence)?.completedAt).not.toBeNull();
      expect(since()).toEqual([
        result === 'completed' ? 'bob: Completed, for Mon, Dec 7' : 'bob: Skipped',
        'alice: Completed forever',
      ]);
    },
  );

  test('an occurrence completed, then the task completed forever elsewhere: the first is overridden', async () => {
    const { alice, bob, fence, sync, wait, since, occurrence } = await repeatingHouse();
    must(await alice.completeOccurrence(fence, 'completed', occurrence()));
    wait(1);
    must(await bob.completeForever(fence, occurrence()));
    await sync(alice, bob);
    expect(since()).toEqual([
      'bob: Completed forever',
      'alice: Completed, for Mon, Dec 7 [overridden] bob’s change was kept',
    ]);
  });

  test('completed forever twice, on both', async () => {
    const { alice, bob, fence, sync, wait, since, occurrence } = await repeatingHouse();
    must(await alice.completeForever(fence, occurrence()));
    wait(1);
    must(await bob.completeForever(fence, occurrence()));
    await sync(alice, bob);
    expect(since()).toEqual([
      'bob: Completed forever [completedTwice]',
      'alice: Completed forever [completedTwice]',
    ]);
  });

  test('completed forever, and completed elsewhere after its repeat was stopped: completed twice', async () => {
    const { alice, bob, fence, sync, wait, since, occurrence } = await repeatingHouse();
    must(await alice.completeForever(fence, occurrence()));
    wait(1);
    must(await bob.setRecurrence(fence, null, occurrence()));
    must(await bob.setTaskField(fence, 'completedAt', '2026-12-07T11:01:00Z'));
    await sync(alice, bob);
    expect(since()).toEqual([
      'bob: Completed it [completedTwice]',
      'bob: Stopped repeating: Every Mon →',
      'alice: Completed forever [completedTwice]',
    ]);
  });

  test('completing forever is overridden by marking it incomplete elsewhere', async () => {
    const { alice, bob, fence, sync, wait, since, occurrence } = await repeatingHouse();
    must(await alice.completeForever(fence, occurrence()));
    await sync(alice, bob);
    must(await alice.setTaskField(fence, 'completedAt', null));
    must(await alice.completeForever(fence, occurrence()));
    wait(1);
    must(await bob.setTaskField(fence, 'completedAt', null));
    await sync(alice, bob);
    expect(since().slice(0, 2)).toEqual([
      'bob: Marked it incomplete',
      'alice: Completed forever [overridden] bob’s change was kept',
    ]);
  });

  test('a reschedule to the date a completion worked out too: neither is flagged', async () => {
    const { alice, bob, fence, sync, wait, since, occurrence } = await repeatingHouse();
    must(await alice.setTaskField(fence, 'schedule', '2026-12-14'));
    wait(1);
    must(await bob.completeOccurrence(fence, 'completed', occurrence()));
    await sync(alice, bob);
    expect(since()).toEqual([
      'bob: Completed, for Mon, Dec 7',
      'alice: Changed the schedule: Mon, Dec 7 → Mon, Dec 14',
    ]);
  });

  test.each([
    // Made twice shows when any of the same changes is an entry of its own.
    ['completion', 'alice', 'bob', 'madeTwice'],
    ['alice', 'completion', 'bob', 'madeTwice'],
    // Kept last, the completion is the only change the other two were matched with.
    ['alice', 'bob', 'completion', null],
  ])(
    'a completion and two reschedules to one date, in the order %s, %s, %s: %s',
    async (...given) => {
      const flag = given.pop();
      const h = await repeatingHouse();
      const tablet = await h.device('alice', 'alice-tablet');
      for (const who of given) {
        if (who === 'completion') {
          must(await tablet.completeOccurrence(h.fence, 'completed', h.occurrence()));
        } else {
          const replica = who === 'alice' ? h.alice : h.bob;
          must(await replica.setTaskField(h.fence, 'schedule', '2026-12-14'));
        }
        h.wait(1);
      }
      await h.sync(h.alice, h.bob, tablet, h.alice);
      const flags = h.entries().slice(0, 3);
      const labels = flags.map((entry) => 'key' in entry.line.label && entry.line.label.key);
      expect(labels).toContain('history.completedOccurrence');
      expect(flags.map((entry) => entry.flag)).toEqual(
        labels.map((label) => (label === 'history.completedOccurrence' ? null : flag)),
      );
    },
  );

  test('a subtask unchecked by a completion and by hand elsewhere: neither is flagged', async () => {
    const { alice, bob, fence, sync, wait, told, occurrence } = await repeatingHouse();
    const first = must(await alice.addSubtask(fence, 'Sand it'));
    must(await alice.setSubtaskField(first, 'checked', true));
    await sync(alice, bob);
    wait(1);
    must(await alice.completeOccurrence(fence, 'completed', occurrence()));
    wait(1);
    must(await bob.setSubtaskField(first, 'checked', false));
    must(await bob.setSubtaskField(first, 'checked', true));
    await sync(alice, bob);
    expect(alice.history(fence).filter((op) => op.flag?.kind === 'twice')).toHaveLength(2);
    expect(told().slice(0, 3)).toEqual([
      'bob: Checked the subtask “Sand it”',
      'bob: Unchecked the subtask “Sand it”',
      'alice: Completed, for Mon, Dec 7',
    ]);
  });
});

test("a neighbour's new key that lost adds no flag to the move it's part of", () => {
  const move = { action: 'move' };
  const ops = [
    createTask('t', 'l', at(1), 'alice'),
    createSubtask('s1', 't', at(2), 'alice'),
    createSubtask('s2', 't', at(3), 'alice'),
    setField('subtask', 's1', 'position', 'a1', at(4, 'a'), 'alice', move),
    setField('subtask', 's2', 'position', 'a0', at(5, 'a'), 'alice', move),
    setField('subtask', 's1', 'position', 'a2', at(6, 'b'), 'bob'),
  ];
  const history = historyOf(ops, 't');
  expect(history.filter((op) => op.flag !== null).map((op) => op.opId)).toEqual([ops[3]?.id]);
  expect(activityEntries(history, plain).map((entry) => [entry.id, entry.flag])).toEqual(
    [5, 4, 2, 1, 0].map((n) => [ops[n]?.id, null]),
  );
});

describe('notes', () => {
  const NOTES = 'alice: Edited the notes';

  test('saves less than 10 minutes apart are one entry, even with other changes between', async () => {
    const { alice, list, wait, entries, told } = await house();
    const id = must(await alice.createTask(list, 'Bins', 'Two coats.'));
    wait(60);
    must(await alice.setTaskField(id, 'notes', 'Two coats. Use'));
    const first = alice.history(id).at(-1);
    wait(9);
    must(await alice.setTaskField(id, 'deadline', '2026-12-11'));
    must(await alice.setTaskField(id, 'notes', 'Two coats. Use the green.'));
    wait(9);
    must(await alice.setTaskField(id, 'notes', 'Two coats. Use the green paint.'));
    expect(told(id)).toEqual([
      NOTES,
      'alice: Set the deadline: Fri, Dec 11',
      'alice: Created the task',
    ]);
    expect(entries(id)[0]).toMatchObject({
      // Its first save, so the entry stays the same one while its author types on.
      id: first?.opId,
      at: new Date('2026-12-07T11:18:00Z'),
      notes: { before: 'Two coats.', after: 'Two coats. Use the green paint.', lost: false },
    });
  });

  test('exactly 10 minutes later is another entry', async () => {
    const { alice, fence, wait, entries } = await house();
    must(await alice.setTaskField(fence, 'notes', 'One'));
    wait(10);
    must(await alice.setTaskField(fence, 'notes', 'One two'));
    expect(entries().map((entry) => entry.notes)).toEqual([
      { before: 'One', after: 'One two', lost: false },
      { before: '', after: 'One', lost: false },
      null,
    ]);
  });

  test('another device or another person is another entry', async () => {
    const { alice, bob, device, fence, sync, entries, told } = await house();
    must(await alice.setTaskField(fence, 'notes', 'One'));
    await alice.sync();
    const laptop = await device('alice', 'alice-laptop');
    must(await laptop.setTaskField(fence, 'notes', 'One two'));
    await sync(laptop, bob);
    must(await bob.setTaskField(fence, 'notes', 'One two three'));
    await sync(bob, alice);
    expect(told().slice(0, 3)).toEqual(['bob: Edited the notes', NOTES, NOTES]);
    expect(entries().map((entry) => entry.notes?.before)).toEqual([
      'One two',
      'One',
      '',
      undefined,
    ]);
  });

  test("a save that didn't replace the one before is another entry", async () => {
    const { alice, bob, fence, sync, wait, entries } = await house();
    must(await alice.setTaskField(fence, 'notes', 'One'));
    wait(1);
    must(await bob.setTaskField(fence, 'notes', 'Uno'));
    await sync(alice, bob);
    // alice's editor now shows bob's, and starts from it.
    must(await alice.setTaskField(fence, 'notes', 'Uno dos'));
    expect(entries().map((entry) => entry.notes)).toEqual([
      { before: 'Uno', after: 'Uno dos', lost: false },
      { before: '', after: 'Uno', lost: false },
      { before: '', after: 'One', lost: true },
      null,
    ]);
  });

  test('a session that lost has its whole text, apart from the one that was kept', async () => {
    const { alice, bob, fence, sync, wait, entries, told } = await house();
    must(await alice.setTaskField(fence, 'notes', 'Use the'));
    must(await alice.setTaskField(fence, 'notes', 'Use the green'));
    wait(1);
    must(await bob.setTaskField(fence, 'notes', 'Use'));
    must(await bob.setTaskField(fence, 'notes', 'Use the grey'));
    await sync(alice, bob);
    expect(told().slice(0, 2)).toEqual([
      'bob: Edited the notes',
      `${NOTES} [overridden] bob’s version was kept`,
    ]);
    expect(entries().map((entry) => entry.notes)).toEqual([
      { before: '', after: 'Use the grey', lost: false },
      { before: '', after: 'Use the green', lost: true },
      null,
    ]);
  });

  test('the same text on two sessions is made twice, on both', async () => {
    const { alice, bob, fence, sync, wait, told } = await house();
    must(await alice.setTaskField(fence, 'notes', 'Use the'));
    wait(1);
    must(await bob.setTaskField(fence, 'notes', 'Use the'));
    await sync(alice, bob);
    expect(told().slice(0, 2)).toEqual([
      'bob: Edited the notes [madeTwice]',
      `${NOTES} [madeTwice]`,
    ]);
  });

  test('the same text as one in the middle of another session is overridden by that session', async () => {
    const { alice, bob, fence, sync, wait, entries, told } = await house();
    must(await alice.setTaskField(fence, 'notes', 'Use the'));
    wait(1);
    must(await bob.setTaskField(fence, 'notes', 'Use the'));
    wait(1);
    must(await bob.setTaskField(fence, 'notes', 'Use the grey'));
    await sync(alice, bob);
    expect(told().slice(0, 2)).toEqual([
      'bob: Edited the notes',
      `${NOTES} [overridden] bob’s version was kept`,
    ]);
    expect(entries().map((entry) => entry.notes)).toEqual([
      { before: '', after: 'Use the grey', lost: false },
      { before: '', after: 'Use the', lost: true },
      null,
    ]);
  });

  test('the same text as a session that came back to it: nothing was lost', async () => {
    const { alice, bob, fence, sync, wait, entries, told } = await house();
    must(await alice.setTaskField(fence, 'notes', 'Use the'));
    for (const text of ['Use the', 'Use the grey', 'Use the']) {
      wait(1);
      must(await bob.setTaskField(fence, 'notes', text));
    }
    await sync(alice, bob);
    expect(told().slice(0, 2)).toEqual(['bob: Edited the notes', NOTES]);
    expect(entries()[1]).toMatchObject({ flag: null, kept: null, notes: { lost: false } });
  });

  test("the text before is null when the save it replaced isn't on this device", () => {
    const ops = [
      createTask('t', 'l', at(1), 'alice'),
      setField('task', 't', 'notes', 'Two', at(2), 'alice', { replaces: 'refused' }),
    ];
    expect(activityEntries(historyOf(ops, 't'), plain)[0]?.notes).toEqual({
      before: null,
      after: 'Two',
      lost: false,
    });
  });
});

const plain: ActivityContext = {
  locale: 'en-US',
  timeZone: 'Europe/London',
  hour12: undefined,
  today: Temporal.PlainDate.from('2026-12-07'),
  userId: 'alice',
  listTitle: () => null,
  taskTitle: () => null,
  tagTitle: () => 'Phone',
};

describe('who and where', () => {
  test("the device is named only on the user's own entries, and not for the server's changes", async () => {
    const { server, alice, bob, fence, ids, sync, entries } = await house();
    must(await bob.setTaskField(fence, 'title', 'Stain fence'));
    await sync(bob, alice);
    server.seed({
      ...setField(
        'task',
        fence,
        'deadline',
        '2026-12-11',
        at(Date.now() + 1e9, 'server'),
        ids.alice,
      ),
      id: newId(),
    });
    await sync(alice, bob);
    const who = (list: ReturnType<typeof entries>) => list.map((e) => [e.mine, e.deviceId]);
    expect(who(entries())).toEqual([
      [true, null],
      [false, null],
      [true, 'alice-phone'],
    ]);
    expect(who(entries(fence, bob, 'bob'))).toEqual([
      [false, null],
      [true, 'bob-phone'],
      [false, null],
    ]);
  });

  test('no history, no entries', () => {
    expect(activityEntries([], plain)).toEqual([]);
  });
});

test('2,000 changes, among them dates and taggings, become entries in under 100 ms (Review Focus 3)', () => {
  const ops: TestOp[] = [
    createTask('t', 'l', at(1), 'alice'),
    createSubtask('s', 't', at(2), 'alice'),
  ];
  const last = new Map<string, Id>();
  const start = Date.parse('2026-01-01T08:00:00Z');
  const day = (n: number): string => new Date(start + n * 86_400_000).toISOString().slice(0, 10);
  const change = (
    n: number,
    type: 'task' | 'subtask',
    field: string,
    value: string | boolean,
  ): void => {
    const who = n % 3 === 0 ? 'bob' : 'alice';
    const op = setField(
      type,
      type === 'task' ? 't' : 's',
      field,
      value,
      at(start + n * 700_000, who),
      who,
      {
        replaces: last.get(field) ?? null,
      },
    );
    last.set(field, op.id);
    ops.push(op);
  };
  for (let n = 0; ops.length < 2000; n += 1) {
    if (n % 4 === 0) change(n, 'task', 'schedule', `${day(n)}T15:00+00:00[Europe/London]`);
    else if (n % 4 === 2) change(n, 'task', 'deadline', day(n));
    else if (n % 4 === 1)
      change(n, 'task', n % 8 === 1 ? 'title' : 'notes', `Version ${String(n)}`);
    else if (n % 16 === 3) {
      ops.push(createTagging(`g${String(n)}`, 't', 'phone', at(start + n * 700_000), 'alice'));
    } else if (n % 16 === 11) {
      ops.push(removeTagging(`g${String(n - 8)}`, at(start + n * 700_000), 'alice'));
    } else change(n, 'subtask', 'checked', n % 32 === 7);
  }
  const run = (): number => {
    const before = performance.now();
    expect(activityEntries(historyOf(ops, 't'), plain).length).toBeGreaterThan(1900);
    return performance.now() - before;
  };
  run();
  // The fastest of five: a run is slower when the machine is busy, never faster than the code.
  expect(Math.min(...Array.from({ length: 5 }, run))).toBeLessThan(100);
});

test('20,000 saves of the same notes, none knowing of the others, become entries within a second', () => {
  const save = (ms: number, author: string, replaces: Id | null = null): TestOp =>
    setField('task', 't', 'notes', 'Two coats', at(ms), author, { replaces });
  const saves = Array.from({ length: 20_000 }, (_, n) => save(1_000 + n, 'alice'));
  // The one kept over the others is in the middle of a session, which each of them then looks up.
  const kept = saves.at(-1)?.id ?? '';
  const history = historyOf(
    [createTask('t', 'l', at(1), 'alice'), ...saves, save(30_000, 'alice', kept)],
    't',
  );
  const run = (): number => {
    const before = performance.now();
    expect(activityEntries(history, plain)).toHaveLength(20_001);
    return performance.now() - before;
  };
  // The fastest of three, as above.
  expect(Math.min(run(), run(), run())).toBeLessThan(1_000);
});
