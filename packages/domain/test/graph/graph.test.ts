import { describe, expect, test } from 'vitest';
import { buildGraph, postrequisitesOf, prerequisitesOf } from '../../src/graph/graph.ts';
import { nextUpTaskIds } from '../../src/next-up.ts';
import type { Recurrence } from '../../src/recurrence.ts';
import { link, task } from '../fixtures.ts';

describe('buildGraph', () => {
  const g = buildGraph([task('A'), task('B')], [link('A', 'B'), link('A', 'X'), link('Y', 'B')]);

  test('drops links where either end is not a known task', () => {
    expect([...g.links.keys()]).toEqual(['A->B']);
  });

  test('prerequisitesOf gives the links into a task', () => {
    expect(prerequisitesOf(g, 'B')).toEqual([link('A', 'B')]);
  });

  test('postrequisitesOf gives the links out of a task', () => {
    expect(postrequisitesOf(g, 'A')).toEqual([link('A', 'B')]);
  });

  test('a task with no links, or an unknown task, has none', () => {
    expect(prerequisitesOf(g, 'A')).toEqual([]);
    expect(postrequisitesOf(g, 'Nope')).toEqual([]);
  });
});

describe('buildGraph with recurring tasks', () => {
  const rule: Recurrence = { kind: 'fixed', unit: 'day', every: 1, anchor: '2026-12-21' };
  const repeating = task('A', { recurrence: rule, schedule: '2026-12-21' });

  test('leaves out links with a recurring end, so the task at the other end is not blocked', () => {
    const g = buildGraph([repeating, task('B')], [link('A', 'B')]);

    expect(prerequisitesOf(g, 'B')).toEqual([]);
    expect(postrequisitesOf(g, 'A')).toEqual([]);
    expect(nextUpTaskIds(g).has('B')).toBe(true);
  });

  test('keeps them when asked to', () => {
    const g = buildGraph([repeating, task('B')], [link('A', 'B')], { keepRecurringLinks: true });

    expect(prerequisitesOf(g, 'B')).toEqual([link('A', 'B')]);
  });

  test('a rule without a schedule is ignored, so its links stay', () => {
    const g = buildGraph([task('A', { recurrence: rule }), task('B')], [link('A', 'B')]);

    expect(prerequisitesOf(g, 'B')).toEqual([link('A', 'B')]);
  });
});
