import { describe, expect, test } from 'vitest';
import { buildGraph } from '../../src/graph/graph.ts';
import { openHardPrerequisites, prerequisiteProgress } from '../../src/graph/progress.ts';
import type { Link, Task } from '../../src/model.ts';
import { nextUpTaskIds } from '../../src/next-up.ts';
import { done, link, task } from '../fixtures.ts';

describe('prerequisiteProgress', () => {
  test('counts every prerequisite, directly or through others, with the done and next-up ones', () => {
    // "Kitchen remodel done" (K) has 12 prerequisites: d1 … d9 directly, c1 → c2 → d1 as a chain,
    // and f1 before both d2 and d3 (a fan-in). 7 are done.
    const doneIds = ['d3', 'd4', 'd5', 'd6', 'd7', 'd8', 'd9'];
    const ids = ['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7', 'd8', 'd9', 'c1', 'c2', 'f1'];
    const tasks: Task[] = [task('K'), ...ids.map((id) => (doneIds.includes(id) ? done(id) : task(id)))];
    const links: Link[] = [
      ...ids.filter((id) => id.startsWith('d')).map((id) => link(id, 'K')),
      link('c1', 'c2'),
      link('c2', 'd1'),
      link('f1', 'd2'),
      link('f1', 'd3'),
    ];
    const g = buildGraph(tasks, links);

    const nextUp = nextUpTaskIds(g);
    const open = ids.filter((id) => !doneIds.includes(id));
    const expectedNextUp = open.filter((id) => nextUp.has(id)).length;
    expect(expectedNextUp).toBe(2); // c1 and f1
    expect(prerequisiteProgress(g, 'K')).toEqual({ total: 12, done: 7, nextUp: expectedNextUp });
  });

  test('a task reached by two paths is counted once', () => {
    const g = buildGraph(
      [task('A'), task('B'), task('C'), task('D')],
      [link('A', 'B'), link('A', 'C'), link('B', 'D'), link('C', 'D')],
    );
    expect(prerequisiteProgress(g, 'D')).toEqual({ total: 3, done: 0, nextUp: 1 });
  });

  test('a loop does not hang, and the task itself is not its own prerequisite', () => {
    const g = buildGraph([task('A'), task('B'), task('C')], [link('A', 'B'), link('B', 'A'), link('C', 'A')]);
    expect(prerequisiteProgress(g, 'A')).toEqual({ total: 2, done: 0, nextUp: 1 });
  });

  test('a task with no prerequisites has none', () => {
    expect(prerequisiteProgress(buildGraph([task('A')], []), 'A')).toEqual({ total: 0, done: 0, nextUp: 0 });
  });

  test('soft prerequisites count, and prerequisites hidden from the user do not', () => {
    const g = buildGraph([task('A'), task('B')], [link('A', 'B', { kind: 'soft' }), link('Hidden', 'B')]);
    expect(prerequisiteProgress(g, 'B')).toEqual({ total: 1, done: 0, nextUp: 1 });
  });
});

describe('openHardPrerequisites', () => {
  test('lists direct, incomplete, hard prerequisites only', () => {
    const g = buildGraph(
      [task('open'), task('soft'), done('finished'), task('indirect'), task('T')],
      [
        link('open', 'T'),
        link('soft', 'T', { kind: 'soft' }),
        link('finished', 'T'),
        link('indirect', 'finished'),
      ],
    );
    expect(openHardPrerequisites(g, 'T')).toEqual(['open']);
  });

  test('two links from the same prerequisite name it once', () => {
    const g = buildGraph([task('A'), task('B')], [link('A', 'B', { id: 'x' }), link('A', 'B', { id: 'y' })]);
    expect(openHardPrerequisites(g, 'B')).toEqual(['A']);
  });
});
