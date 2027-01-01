import { byHlc, type Operation } from '@tdl/sync';
import { expect, test } from 'vitest';
import { operationsOf, taskChanges, type Change } from './changes.ts';

const INBOX = 'inbox-id';
const NOW = Date.UTC(2026, 10, 18);

/** The values the changes give a field, in order. */
const valuesOf = (changes: readonly Change[], field: string): unknown[] =>
  changes.flatMap(({ content }) => (content?.field === field ? [content.value] : []));

const sortedIds = (ops: readonly Operation[]): string[] => ops.toSorted(byHlc).map((op) => op.id);

test('a link names the tasks it joins', () => {
  const { changes, idOf } = taskChanges(
    [{ title: 'Buy paint' }, { title: 'Paint fence', after: ['Buy paint'] }],
    INBOX,
  );

  const links = changes.filter((change) => change.record.type === 'link');
  expect(links.map((link) => link.meta)).toEqual([
    {
      kind: 'createLink',
      prerequisiteId: idOf('Buy paint'),
      postrequisiteId: idOf('Paint fence'),
    },
  ]);
  const tasks = changes.filter(({ meta }) => meta?.kind === 'createTask');
  expect(tasks.map((task) => task.record.id)).toEqual([idOf('Buy paint'), idOf('Paint fence')]);
  expect(() => idOf('Mow lawn')).toThrow('No task Mow lawn');
});

test('a list is made once for its tasks', () => {
  const { changes } = taskChanges(
    [
      { title: 'Paint fence', list: 'House' },
      { title: 'Mow lawn', list: 'House', fields: { deadline: '2099-01-09' } },
      { title: 'Buy milk' },
    ],
    INBOX,
  );

  const lists = changes.filter(({ meta }) => meta?.kind === 'createList');
  expect(lists).toHaveLength(1);
  const house = lists[0]?.record.id;
  const listIds = changes.flatMap(({ meta }) => (meta?.kind === 'createTask' ? [meta.listId] : []));
  expect(listIds).toEqual([house, house, INBOX]);
  expect(valuesOf(changes, 'title')).toEqual(['House', 'Paint fence', 'Mow lawn', 'Buy milk']);
  expect(valuesOf(changes, 'deadline')).toEqual(['2099-01-09']);
});

test('operations are in the order of their changes', () => {
  const { changes } = taskChanges([{ title: 'Buy paint' }, { title: 'Paint fence' }], INBOX);

  const ops = operationsOf(changes, NOW);

  expect(ops.map((op) => op.record)).toEqual(changes.map((change) => change.record));
  expect(sortedIds(ops)).toEqual(ops.map((op) => op.id));
  expect(new Set(ops.map((op) => op.action)).size).toBe(1);
  expect(ops.every((op) => op.hlc.startsWith(`${String(NOW).padStart(15, '0')}:`))).toBe(true);
  // Each is one change, of what the record is or of a field of it.
  expect(ops.every((op) => (op.meta === null) !== (op.content === null))).toBe(true);
});

test('two calls at the same time keep their order', () => {
  const first = operationsOf(taskChanges([{ title: 'Buy paint' }], INBOX).changes, NOW);
  const second = operationsOf(taskChanges([{ title: 'Paint fence' }], INBOX).changes, NOW);

  const ids = [...first, ...second].map((op) => op.id);
  expect(sortedIds([...second, ...first])).toEqual(ids);
});
