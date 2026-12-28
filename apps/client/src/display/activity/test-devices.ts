import { newId, type Id, type Recurrence } from '@tdl/domain';
import { MemoryStore, Replica, type EditOptions } from '@tdl/sync';
import { createFakeServer } from '../../../../../packages/sync/test/fake-transport.ts';
import { at, grant } from '../../../../../packages/sync/test/ops.ts';
import enUS from '../../i18n/en-US.json';
import { renderText, type Text } from '../date-text.ts';
import { activityEntries, type ActivityContext, type ActivityEntry } from './entries.ts';
import type { TagsText } from './lines.ts';
import { activityContext } from './section.ts';

// For this folder's tests: histories made by real replicas, so they have the shape the app writes,
// and entries as they read in English.

const NAMES = ['alice', 'bob'] as const;
type Name = (typeof NAMES)[number];

/** The value of a result that must be ok. */
export function must<T>(result: { ok: true; value: T } | { ok: true; id: T } | { ok: false }): T {
  if (!result.ok) throw new Error(`refused: ${JSON.stringify(result)}`);
  return 'value' in result ? result.value : result.id;
}

/** "Every Mon", from Monday 7 December 2026. */
export const everyMonday: Recurrence = {
  kind: 'fixed',
  unit: 'week',
  every: 1,
  weekdays: ['mon'],
  anchor: '2026-12-07',
};

/**
 * alice's list "House", shared with bob, and her task "Paint fence" in it, on devices that sync only
 * when told to. The clock stands at Monday 7 December 2026, 09:00 in London; `wait` moves it.
 */
export async function house() {
  const server = createFakeServer();
  const ids: Record<Name, Id> = { alice: newId(), bob: newId() };
  let now = Date.parse('2026-12-07T09:00:00Z');
  const wait = (minutes: number): void => {
    now += minutes * 60_000;
  };

  async function device(name: Name, deviceId = `${name}-phone`): Promise<Replica> {
    const replica = await Replica.open({
      store: new MemoryStore(),
      transport: server.transport(ids[name]),
      userId: ids[name],
      deviceId,
      now: () => now,
    });
    await replica.sync();
    return replica;
  }

  /** Every device ends up with everything. */
  async function sync(...replicas: Replica[]): Promise<void> {
    for (let round = 0; round < 2; round += 1) for (const replica of replicas) await replica.sync();
  }

  const alice = await device('alice');
  const list = must(await alice.createList('House'));
  server.seed(
    grant(newId(), ids.bob, { kind: 'list', id: list }, 'editor', at(now, 'server'), ids.alice),
  );
  const fence = must(await alice.createTask(list, 'Paint fence'));
  await alice.sync();
  const bob = await device('bob');
  await alice.sync();
  wait(60);

  const context = (replica: Replica, name: Name): ActivityContext =>
    activityContext(replica.state(), ids[name], {
      locale: 'en-US',
      timeZone: 'Europe/London',
      hour12: undefined,
      today: Temporal.PlainDate.from('2026-12-07'),
    });

  /** What the task's history shows alice (or `name`, on `replica`), newest first. */
  const entries = (taskId: Id = fence, replica = alice, name: Name = 'alice'): ActivityEntry[] =>
    activityEntries(replica.history(taskId), context(replica, name));

  /** The same, in words. */
  const told = (taskId: Id = fence, replica = alice, name: Name = 'alice'): string[] =>
    entries(taskId, replica, name).map((entry) => {
      const by = NAMES.find((other) => ids[other] === entry.authorId) ?? '?';
      return `${by}: ${inWords(entry, (id) => NAMES.find((other) => ids[other] === id) ?? '?')}`;
    });

  return {
    server,
    ids,
    list,
    fence,
    alice,
    bob,
    device,
    sync,
    wait,
    context,
    entries,
    told,
    occurrence: () => ({
      now: Temporal.Instant.fromEpochMilliseconds(now),
      timeZone: 'Europe/London',
    }),
  };
}

/** Runs edits as one user action, applied at once. */
export async function asOneAction(
  replica: Replica,
  edits: (options: EditOptions) => Promise<void>,
): Promise<void> {
  await edits({ action: replica.newAction() });
  await replica.applyHeld();
}

/** A text as it reads in English, filling in en-US.json's messages as vue-i18n does. */
export function english(text: Text | TagsText): string {
  if (!('lists' in text)) return renderText((key, params) => fill(messageAt(key), params), text);
  const [one = '', several = one] = messageAt(text.key).split(' | ');
  const names = Object.entries(text.lists).map(([name, list]) => [
    name,
    list.map(english).join(''),
  ]);
  return fill(
    text.count === 1 ? one : several,
    Object.fromEntries(names) as Record<string, string>,
  );
}

function messageAt(key: string): string {
  let message: unknown = enUS;
  for (const part of key.split('.')) message = (message as Record<string, unknown>)[part];
  if (typeof message !== 'string') throw new Error(`no message ${key}`);
  return message;
}

const fill = (message: string, params: Record<string, string>): string =>
  message.replace(/\{(\w+)\}/g, (_, name: string) => params[name] ?? `{${name}}`);

/** "Renamed it: A → B [overridden] bob’s “C” was kept". */
export function inWords({ line, flag, kept }: ActivityEntry, nameOf: (id: Id) => string): string {
  const values = [line.from, line.to].map((text) => (text === undefined ? '' : english(text)));
  let words = english(line.label);
  if (line.from !== undefined && line.to !== undefined) words += `: ${values.join(' → ')}`;
  else if (line.from !== undefined) words += `: ${values[0] ?? ''} →`;
  else if (line.to !== undefined) words += `: ${values[1] ?? ''}`;
  if (flag !== null) words += ` [${flag}]`;
  if (kept !== null)
    words += ` ${kept.mine ? 'your' : `${nameOf(kept.authorId)}’s`} ${english(kept.what)} was kept`;
  return words;
}
