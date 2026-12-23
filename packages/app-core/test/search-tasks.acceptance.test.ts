import { describe, expect, test } from 'vitest';
import { TaskSearch } from '../src/search.ts';
import { task, tasksOf } from './search-fixtures.ts';

const ALL = { includeDone: true, limit: 20 };

const searchOver = (...tasks: Parameters<typeof tasksOf>): TaskSearch => {
  const search = new TaskSearch();
  search.update(tasksOf(...tasks));
  return search;
};

describe('Search tasks', () => {
  test('Find a task', () => {
    const milk = task('Buy milk');
    const fence = task('Paint fence');
    const ids = searchOver(milk, fence)
      .search('MILK', ALL)
      .map((hit) => hit.taskId);
    expect(ids).toContain(milk.id);
    expect(ids).not.toContain(fence.id);
  });

  test('Tolerate typos', () => {
    const fence = task('Paint fence');
    expect(searchOver(fence).search('pant fense', ALL).map((hit) => hit.taskId)).toEqual([fence.id]);
  });

  test('Title matches rank first', () => {
    const sink = task('Fix sink', { notes: 'ask the plumber' });
    const call = task('Call plumber');
    expect(searchOver(sink, call).search('plumber', ALL).map((hit) => hit.taskId)).toEqual([call.id, sink.id]);
  });

  test('Create from search', () => {
    // With no hits, the search box offers "Add task ‹text›".
    expect(searchOver(task('Buy milk'), task('Paint fence')).search('Call plumber', ALL)).toEqual([]);
  });
});

describe('Create a task', () => {
  test('Completed tasks are suggested too', () => {
    const done = task('Clean gutters', { done: true });
    const open = task('Check gutters');
    const hits = searchOver(done, open).titles('gutters', 5);
    expect(hits.map((hit) => [hit.taskId, hit.done])).toEqual([
      [open.id, false],
      [done.id, true],
    ]);
  });
});
