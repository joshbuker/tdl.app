import { describe, expect, test } from 'vitest';
import { findLoops, redundantLinkIds } from '../../src/graph/analysis.ts';
import { buildGraph } from '../../src/graph/graph.ts';
import { checkNewLink } from '../../src/graph/link-rules.ts';
import { nextUpTaskIds } from '../../src/next-up.ts';
import { chain, done, layeredDag } from '../fixtures.ts';

// The domain package has no DOM or Node types, so declare the one global these timings use.
declare const performance: { now(): number };

function timeMs(fn: () => unknown): number {
  fn(); // warm-up
  const start = performance.now();
  fn();
  return performance.now() - start;
}

describe('a 1,000-task chain', () => {
  test('only the first task is next up', () => {
    const { tasks, links } = chain(1000);
    expect(nextUpTaskIds(buildGraph(tasks, links))).toEqual(new Set(['t0']));
  });

  test('with all but the last completed, only the last is next up', () => {
    const { tasks, links } = chain(1000);
    const finished = tasks.map((t) => (t.id === 't999' ? t : done(t.id)));
    expect(nextUpTaskIds(buildGraph(finished, links))).toEqual(new Set(['t999']));
  });
});

describe('a layered graph of 3,000 tasks', () => {
  const { tasks, links, first, last } = layeredDag();
  const g = buildGraph(tasks, links);

  test('has about 6,000 links and no loops', () => {
    expect(g.links.size).toBeGreaterThan(5500);
    expect(findLoops(g)).toEqual([]);
  });

  test('checkNewLink from the last layer to the first runs in under 50 ms', () => {
    expect(timeMs(() => checkNewLink(g, last, first, () => true))).toBeLessThan(50);
  });

  test('findLoops runs in under 50 ms', () => {
    expect(timeMs(() => findLoops(g))).toBeLessThan(50);
  });

  test('nextUpTaskIds runs in under 50 ms', () => {
    expect(timeMs(() => nextUpTaskIds(g))).toBeLessThan(50);
  });

  test('redundantLinkIds runs in under 500 ms', () => {
    expect(timeMs(() => redundantLinkIds(g))).toBeLessThan(500);
  });
});
