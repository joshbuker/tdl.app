import { buildGraph, isRecurring, nextUpTaskIds, type Id, type OccurrenceContext, type Recurrence } from '@tdl/domain';
import type { Replica } from '@tdl/sync';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { Network, ok, settle, startServer, taskTitled, type TestServer, type User } from './acceptance/harness.ts';

const at = (instant: string, timeZone = 'Europe/Paris'): OccurrenceContext => ({ now: Temporal.Instant.from(instant), timeZone });
const everyMonday: Recurrence = { kind: 'fixed', unit: 'week', every: 1, weekdays: ['mon'], anchor: '2026-12-21' };

describe('recurring tasks on the server', () => {
  let server: TestServer;
  beforeAll(async () => {
    server = await startServer();
  });
  afterAll(async () => {
    await server.close();
  });

  /** "alice" on two devices that can each be taken offline, with "Take out trash" repeating by `rule` from `schedule`. */
  async function setUp(rule: Recurrence, schedule: string) {
    const alice: User = await server.signUp('alice');
    const phoneNet = new Network();
    const laptopNet = new Network();
    // One clock for both devices, ticking on every reading, so later edits always have later HLCs.
    let time = Date.now();
    const now = () => (time += 1);
    const phone = await server.device(alice, { network: phoneNet, now });
    const laptop = await server.device(alice, { network: laptopNet, now });
    const id = ok(await phone.createTask(alice.defaultListId, 'Take out trash'));
    ok(await phone.setTaskField(id, 'schedule', schedule));
    ok(await phone.setRecurrence(id, rule, at('2026-12-21T07:00:00Z')));
    await settle(phone, laptop);
    const offline = (online: boolean) => {
      phoneNet.online = online;
      laptopNet.online = online;
    };
    return { alice, phone, laptop, id, offline };
  }

  const outcomeOps = (replica: Replica, id: Id) =>
    replica.history(id).filter((e) => 'field' in e.change && e.change.field === 'outcome');

  test('two devices completing the same occurrence offline converge on one next occurrence, keeping both completions', async () => {
    const { phone, laptop, id, offline } = await setUp(everyMonday, '2026-12-21');
    offline(false);
    ok(await phone.completeOccurrence(id, 'completed', at('2026-12-21T09:00:00Z')));
    ok(await laptop.completeOccurrence(id, 'completed', at('2026-12-21T10:00:00Z')));
    offline(true);
    await settle(phone, laptop);

    for (const replica of [phone, laptop]) {
      expect(taskTitled(replica, 'Take out trash')).toMatchObject({ schedule: '2026-12-28', occurrence: '2026-12-28' });
      expect(outcomeOps(replica, id)).toHaveLength(2);
    }
  });

  test('devices in different zones completing a timed occurrence store the same instant (Review Focus 3)', async () => {
    // The phone falls back to Paris, the laptop to New York: the schedule's own zone places the slot.
    const rule: Recurrence = { ...everyMonday, time: '09:00' };
    const { phone, laptop, id, offline } = await setUp(rule, '2026-12-21T09:00+01:00[Europe/Paris]');
    offline(false);
    const fromParis = ok(await phone.completeOccurrence(id, 'completed', at('2026-12-21T08:30:00Z', 'Europe/Paris')));
    const fromNewYork = ok(await laptop.completeOccurrence(id, 'completed', at('2026-12-21T08:30:00Z', 'America/New_York')));
    offline(true);
    await settle(phone, laptop);

    expect(fromNewYork).toBe(fromParis);
    const instants = [phone, laptop].map((replica) => {
      const schedule = taskTitled(replica, 'Take out trash').schedule ?? '';
      return Temporal.ZonedDateTime.from(schedule).toInstant().toString();
    });
    expect(instants).toEqual(['2026-12-28T08:00:00Z', '2026-12-28T08:00:00Z']);
  });

  // The clear writes the rule too and a completion never does, so the rule is gone whichever
  // comes last: the task never keeps a rule whose schedule was cleared while its occurrence moved on.
  test.each([
    ['the clear comes first', 'clear-first', '2026-12-28'],
    ['the completion comes first', 'complete-first', null],
  ] as const)(
    'clearing the schedule on one device while another completes leaves no rule without a schedule, when %s (Review Focus 5)',
    async (_name, order, schedule) => {
      const { phone, laptop, id, offline } = await setUp(everyMonday, '2026-12-21');
      offline(false);
      const clear = () => phone.setTaskField(id, 'schedule', null);
      const complete = () => laptop.completeOccurrence(id, 'completed', at('2026-12-21T09:00:00Z'));
      if (order === 'clear-first') {
        ok(await clear());
        ok(await complete());
      } else {
        ok(await complete());
        ok(await clear());
      }
      offline(true);
      await settle(phone, laptop);

      for (const replica of [phone, laptop]) {
        const task = taskTitled(replica, 'Take out trash');
        expect(isRecurring(task)).toBe(false);
        // Only the completion writes the occurrence, so it has moved on in both orders; with no rule it is ignored.
        expect(task).toMatchObject({ recurrence: null, schedule, occurrence: '2026-12-28' });
      }
    },
  );

  test('a recurring task linked by a merged change has its links ignored: the other task is next up on both devices', async () => {
    const { alice, phone, laptop, id, offline } = await setUp(everyMonday, '2026-12-21');
    // Neither device alone makes a recurring task linked: it stops repeating, then goes offline.
    ok(await phone.setRecurrence(id, null, at('2026-12-21T07:00:00Z')));
    const plain = ok(await phone.createTask(alice.defaultListId, 'Buy bin bags'));
    await settle(phone, laptop);
    offline(false);
    const linked = await phone.addLink(id, plain);
    expect(linked.ok).toBe(true);
    ok(await laptop.setRecurrence(id, everyMonday, at('2026-12-21T07:00:00Z')));
    offline(true);
    await settle(phone, laptop);

    for (const replica of [phone, laptop]) {
      const { tasks, links } = replica.state();
      expect(links.size).toBe(1);
      expect(isRecurring(taskTitled(replica, 'Take out trash'))).toBe(true);
      expect(nextUpTaskIds(buildGraph(tasks.values(), links.values())).has(plain)).toBe(true);
    }
  });

  test('the server rejects a malformed recurrence as invalid', async () => {
    const { alice, id } = await setUp(everyMonday, '2026-12-21');
    const value = { kind: 'fixed', unit: 'day', every: 0, anchor: '2026-12-21' };
    expect(await server.push(alice, { type: 'task', id }, { meta: null, content: { field: 'recurrence', value, replaces: null } })).toMatchObject({
      status: 'rejected',
      code: 'invalid',
    });
  });
});
