import { newId, type Id } from '@tdl/domain';
import { flagsOf, MemoryStore, Replica } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import {
  createFakeServer,
  type FakeServer,
} from '../../../../packages/sync/test/fake-transport.ts';
import { at, grant } from '../../../../packages/sync/test/ops.ts';
import { EditBase, PickerBase, type PickerField } from './edit-base.ts';

const by = (writer: Id | null) => (): Id | null => writer;

describe('EditBase', () => {
  test('starts from the stored value when the editor shows it', () => {
    const base = new EditBase();
    base.typing('One coat', 'One coat', by('op-1'));
    expect(base.current).toBe('op-1');
  });

  test('keeps it over unsaved typing', () => {
    const base = new EditBase();
    base.typing('One coat', 'One coat', by('op-1'));
    base.typing('One coat, wh', 'One coat', by('op-2'));
    expect(base.current).toBe('op-1');
  });

  test("keeps it over an incoming edit the editor doesn't show", () => {
    const base = new EditBase();
    base.typing('One coat', 'One coat', by('op-1'));
    base.typing('One coat, wh', 'Two coats', by('op-2'));
    expect(base.current).toBe('op-1');
  });

  test('starts from the incoming edit once the editor shows it', () => {
    const base = new EditBase();
    base.typing('One coat', 'One coat', by('op-1'));
    base.typing('Two coats', 'Two coats', by('op-2'));
    expect(base.current).toBe('op-2');
  });

  test('is null when nothing has set the field', () => {
    const base = new EditBase();
    base.typing('One coat', 'One coat', by('op-1'));
    base.typing('', '', by(null));
    expect(base.current).toBeNull();
  });
});

describe('PickerBase', () => {
  /** A picker of a task whose fields were each set by an operation named after them. */
  function openPicker() {
    let version = 1;
    return {
      base: new PickerBase((field: PickerField) => `${field}-${String(version)}`),
      arrives: () => {
        version += 1;
      },
    };
  }

  test("starts from the task's values as they are when the picker shows them", () => {
    const { base, arrives } = openPicker();
    arrives();
    expect(base.picking(false)).toMatchObject({
      schedule: 'schedule-2',
      duration: 'duration-2',
      deadline: 'deadline-2',
      prioritizeDate: 'prioritizeDate-2',
      recurrence: 'recurrence-2',
      occurrence: 'occurrence-2',
    });
    arrives();
    expect(base.picking(false)).toMatchObject({ schedule: 'schedule-3' });
  });

  test('keeps the dates it started from while it shows a held value, but not the repeat', () => {
    const { base, arrives } = openPicker();
    base.picking(false);
    arrives();
    // The Repeat row always shows the task's own.
    expect(base.picking(true)).toMatchObject({
      schedule: 'schedule-1',
      duration: 'duration-1',
      deadline: 'deadline-1',
      recurrence: 'recurrence-2',
    });
  });

  test('the Custom repeat form starts from the repeat it opened on', () => {
    const { base, arrives } = openPicker();
    base.customRepeat(true);
    arrives();
    // The form shows the task's date as it is now, but a copy of its repeat.
    expect(base.picking(false)).toMatchObject({
      recurrence: 'recurrence-1',
      schedule: 'schedule-2',
    });
    base.customRepeat(false);
    expect(base.picking(false)).toMatchObject({ recurrence: 'recurrence-2' });
  });
});

describe('typing over a change that arrives meanwhile', () => {
  const alice = newId();
  const bob = newId();

  async function device(server: FakeServer, userId: Id, deviceId: string): Promise<Replica> {
    const replica = await Replica.open({
      store: new MemoryStore(),
      transport: server.transport(userId),
      userId,
      deviceId,
    });
    await replica.sync();
    return replica;
  }

  test("overrides it, and none of the typing's own saves", async () => {
    const server = createFakeServer();
    const alices = await device(server, alice, 'phone');
    const list = await alices.createList('House');
    if (!list.ok) throw new Error('no list');
    const created = await alices.createTask(list.value, 'Paint fence', 'A');
    if (!created.ok) throw new Error('no task');
    const task = { type: 'task', id: created.value } as const;
    await alices.sync();
    server.seed(
      grant(newId(), bob, { kind: 'list', id: list.value }, 'editor', at(Date.now()), alice),
    );
    const bobs = await device(server, bob, 'laptop');

    // Alice types over A, bob's B arrives, and her two saves land.
    const base = new EditBase();
    const notes = (): string => alices.state().tasks.get(task.id)?.notes ?? '';
    const writer = (): Id | null => alices.writer(task, 'notes');
    base.typing('A', notes(), writer);
    expect(await bobs.setTaskField(task.id, 'notes', 'B')).toMatchObject({ ok: true });
    await bobs.sync();
    await alices.sync();
    expect(notes()).toBe('B');
    await alices.setTaskField(task.id, 'notes', 'A1', { basedOn: { notes: base.current } });
    base.typing('A1', notes(), writer);
    await alices.setTaskField(task.id, 'notes', 'A12', { basedOn: { notes: base.current } });
    await alices.sync();

    const ops = server.entries.flatMap((entry) => (entry.kind === 'op' ? [entry.op] : []));
    const opOf = (value: string): Id | undefined =>
      ops.find((op) => op.content?.field === 'notes' && op.content.value === value)?.id;
    // A1 is the change kept over B: it's where the two part.
    expect([...flagsOf(ops)]).toEqual([[opOf('B'), { kind: 'overridden', kept: opOf('A1') }]]);
  });
});
