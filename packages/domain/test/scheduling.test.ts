import { describe, expect, test } from 'vitest';
import { dateValueText, type DateValue } from '../src/dates.ts';
import { buildGraph } from '../src/graph/graph.ts';
import { taskDates, type DateContext, type TaskDates } from '../src/scheduling.ts';
import type { Link, Task } from '../src/model.ts';
import { done, layeredDag, link, task } from './fixtures.ts';

declare const performance: { now(): number };
const polyfilled = (globalThis as { __temporalPolyfilled?: boolean }).__temporalPolyfilled === true;

const FRIDAY = '2026-11-20';
const ctxAt = (instant: string, timeZone = 'Europe/London'): DateContext => ({ timeZone, now: Temporal.Instant.from(instant) });
// Wednesday noon, so "yesterday" is Tuesday and "today" is Wednesday.
const wednesday = () => ctxAt('2026-11-18T12:00:00Z');

function datesOf(tasks: Task[], links: Link[], ctx: DateContext = wednesday()): Map<string, TaskDates> {
  return taskDates(buildGraph(tasks, links), ctx);
}
const text = (v: DateValue | null | undefined) => (v === null || v === undefined ? null : dateValueText(v));
const get = (m: Map<string, TaskDates>, id: string) => m.get(id) as TaskDates;

describe('implied deadlines', () => {
  test("B takes 2 days and is due Friday: A's implied deadline is Wednesday", () => {
    const m = datesOf([task('A'), task('B', { duration: 'P2D', deadline: FRIDAY })], [link('A', 'B')]);
    expect(text(get(m, 'A').impliedDeadline?.value)).toBe('2026-11-18');
    expect(get(m, 'A').impliedDeadline?.fromTaskId).toBe('B');
    expect(text(get(m, 'A').effectiveDeadline)).toBe('2026-11-18');
    expect(get(m, 'A').deadline).toBeNull();
  });

  test("B takes 3 hours: A's implied deadline is Friday, a date", () => {
    const m = datesOf([task('A'), task('B', { duration: 'PT3H', deadline: FRIDAY })], [link('A', 'B')]);
    expect(get(m, 'A').impliedDeadline?.value.kind).toBe('date');
    expect(text(get(m, 'A').impliedDeadline?.value)).toBe(FRIDAY);
  });

  test('PT24H and P1D give the same day', () => {
    for (const duration of ['PT24H', 'P1D']) {
      const m = datesOf([task('A'), task('B', { duration, deadline: FRIDAY })], [link('A', 'B')]);
      expect(text(get(m, 'A').impliedDeadline?.value)).toBe('2026-11-19');
    }
  });

  test('a date-time deadline minus a duration is a date-time', () => {
    const m = datesOf([task('A'), task('B', { duration: 'PT2H', deadline: '2026-11-20T17:00+00:00[Europe/London]' })], [link('A', 'B')]);
    expect(text(get(m, 'A').impliedDeadline?.value)).toBe('2026-11-20T15:00+00:00[Europe/London]');
  });

  test('chains add up', () => {
    const m = datesOf(
      [task('A'), task('B', { duration: 'P1D' }), task('C', { deadline: FRIDAY })],
      [link('A', 'B'), link('B', 'C')],
    );
    expect(text(get(m, 'B').impliedDeadline?.value)).toBe(FRIDAY);
    expect(get(m, 'B').impliedDeadline?.fromTaskId).toBe('C');
    expect(text(get(m, 'A').impliedDeadline?.value)).toBe('2026-11-19');
    expect(get(m, 'A').impliedDeadline?.fromTaskId).toBe('B');
  });

  test('the earliest of several postrequisites wins, naming that task', () => {
    const m = datesOf(
      [task('A'), task('B', { deadline: FRIDAY }), task('C', { deadline: '2026-11-19' }), task('D', { deadline: '2026-11-21' })],
      [link('A', 'B'), link('A', 'C'), link('A', 'D')],
    );
    expect(text(get(m, 'A').impliedDeadline?.value)).toBe('2026-11-19');
    expect(get(m, 'A').impliedDeadline?.fromTaskId).toBe('C');
  });

  test('on a tie between postrequisites the smaller task ID is named', () => {
    const m = datesOf([task('A'), task('Z', { deadline: FRIDAY }), task('B', { deadline: FRIDAY })], [link('A', 'Z'), link('A', 'B')]);
    expect(get(m, 'A').impliedDeadline?.fromTaskId).toBe('B');
  });

  test('an earlier own deadline wins and nothing is implied', () => {
    const m = datesOf([task('A', { deadline: '2026-11-18' }), task('B', { deadline: FRIDAY })], [link('A', 'B')]);
    expect(get(m, 'A').impliedDeadline).toBeNull();
    expect(text(get(m, 'A').effectiveDeadline)).toBe('2026-11-18');
  });

  test('an equal own deadline wins the tie', () => {
    const m = datesOf([task('A', { deadline: FRIDAY }), task('B', { deadline: FRIDAY })], [link('A', 'B')]);
    expect(get(m, 'A').impliedDeadline).toBeNull();
  });

  test('a later own deadline is replaced by an earlier implied one', () => {
    const m = datesOf([task('A', { deadline: '2026-11-25' }), task('B', { deadline: FRIDAY })], [link('A', 'B')]);
    expect(text(get(m, 'A').deadline)).toBe('2026-11-25');
    expect(text(get(m, 'A').impliedDeadline?.value)).toBe(FRIDAY);
    expect(text(get(m, 'A').effectiveDeadline)).toBe(FRIDAY);
  });

  test('soft links, completed postrequisites and completed tasks pass nothing on', () => {
    const soft = datesOf([task('A'), task('B', { deadline: FRIDAY })], [link('A', 'B', { kind: 'soft' })]);
    expect(get(soft, 'A').effectiveDeadline).toBeNull();
    const donePost = datesOf([task('A'), done('B', { deadline: FRIDAY })], [link('A', 'B')]);
    expect(get(donePost, 'A').effectiveDeadline).toBeNull();
    const donePre = datesOf([done('A'), task('B', { deadline: FRIDAY })], [link('A', 'B')]);
    expect(get(donePre, 'A').effectiveDeadline).toBeNull();
    expect(get(donePre, 'A').impliedDeadline).toBeNull();
  });

  test('a hidden postrequisite passes nothing on', () => {
    // The graph is built without it, as `userGraph` does.
    const hidden = task('B', { deadline: FRIDAY });
    const m = datesOf([task('A')], [link('A', hidden.id)]);
    expect(get(m, 'A').effectiveDeadline).toBeNull();
  });

  test('an unparseable date counts as none', () => {
    const m = datesOf([task('A', { deadline: 'soon', prioritizeDate: 'x', duration: 'forever' })], []);
    expect(get(m, 'A')).toMatchObject({ deadline: null, effectiveDeadline: null, prioritizeDate: null, overdue: false, highPriority: false });
  });

  test('two days before a Monday after the clocks change', () => {
    const m = datesOf([task('A'), task('B', { duration: 'P2D', deadline: '2026-03-09' })], [link('A', 'B')], ctxAt('2026-03-01T12:00:00Z', 'America/New_York'));
    expect(text(get(m, 'A').impliedDeadline?.value)).toBe('2026-03-07');
  });

  test('a date-time minus PT24H across the change is 24 real hours', () => {
    const m = datesOf(
      [task('A'), task('B', { duration: 'PT24H', deadline: '2026-03-08T12:00-04:00[America/New_York]' })],
      [link('A', 'B')],
      ctxAt('2026-03-01T12:00:00Z', 'America/New_York'),
    );
    // 24 hours before Sunday noon EDT is Saturday 11:00 EST (the day was 23 hours long).
    expect(text(get(m, 'A').impliedDeadline?.value)).toBe('2026-03-07T11:00-05:00[America/New_York]');
  });

  test('a loop terminates and passes nothing round it', () => {
    const m = datesOf(
      [task('A', { deadline: '2026-11-25' }), task('B', { deadline: '2026-11-19' }), task('C')],
      [link('A', 'B'), link('B', 'A'), link('C', 'A')],
    );
    expect(text(get(m, 'A').effectiveDeadline)).toBe('2026-11-25');
    expect(get(m, 'A').impliedDeadline).toBeNull();
    expect(get(m, 'B').impliedDeadline).toBeNull();
    expect(text(get(m, 'C').effectiveDeadline)).toBe('2026-11-25');
    expect(get(m, 'C').impliedDeadline?.fromTaskId).toBe('A');
  });
});

describe('prioritize dates', () => {
  test('pass down through several tasks, unchanged', () => {
    const m = datesOf(
      [task('A'), task('B'), task('C', { prioritizeDate: '2026-11-17' }), task('D', { prioritizeDate: '2026-11-19T09:00+00:00[Europe/London]' })],
      [link('A', 'B'), link('B', 'C'), link('B', 'D')],
    );
    expect(text(get(m, 'B').impliedPrioritizeDate?.value)).toBe('2026-11-17');
    expect(get(m, 'B').impliedPrioritizeDate?.fromTaskId).toBe('C');
    expect(text(get(m, 'A').impliedPrioritizeDate?.value)).toBe('2026-11-17');
    expect(get(m, 'A').impliedPrioritizeDate?.fromTaskId).toBe('B');
    expect(get(m, 'A').prioritizeDate).toBeNull();
  });

  test('an earlier own prioritize date wins', () => {
    const m = datesOf([task('A', { prioritizeDate: '2026-11-10' }), task('B', { prioritizeDate: '2026-11-17' })], [link('A', 'B')]);
    expect(get(m, 'A').impliedPrioritizeDate).toBeNull();
    expect(text(get(m, 'A').effectivePrioritizeDate)).toBe('2026-11-10');
  });

  test('soft links and completed tasks pass nothing on', () => {
    const m = datesOf(
      [task('A'), task('B', { prioritizeDate: '2026-11-17' }), task('C'), done('D', { prioritizeDate: '2026-11-17' })],
      [link('A', 'B', { kind: 'soft' }), link('C', 'D')],
    );
    expect(get(m, 'A').effectivePrioritizeDate).toBeNull();
    expect(get(m, 'C').effectivePrioritizeDate).toBeNull();
  });
});

describe('overdue and high priority', () => {
  test("overdue: yesterday's date deadline is, today's isn't; a date-time deadline is once its instant passes; completed tasks never are", () => {
    const m = datesOf(
      [
        task('yesterday', { deadline: '2026-11-17' }),
        task('today', { deadline: '2026-11-18' }),
        task('passed', { deadline: '2026-11-18T11:59+00:00[Europe/London]' }),
        task('later', { deadline: '2026-11-18T12:01+00:00[Europe/London]' }),
        done('finished', { deadline: '2026-11-17' }),
        task('implied'),
        task('blocked', { deadline: '2026-11-17' }),
      ],
      [link('implied', 'blocked')],
    );
    expect(get(m, 'yesterday').overdue).toBe(true);
    expect(get(m, 'today').overdue).toBe(false);
    expect(get(m, 'passed').overdue).toBe(true);
    expect(get(m, 'later').overdue).toBe(false);
    expect(get(m, 'finished').overdue).toBe(false);
    expect(get(m, 'implied').overdue).toBe(true);
  });

  test("overdue follows the account's zone: a date ends at its own midnight", () => {
    // 2026-11-18 00:30 in Tokyo is still 2026-11-17 in London.
    const now = '2026-11-17T15:30:00Z';
    const tokyo = datesOf([task('A', { deadline: '2026-11-17' })], [], ctxAt(now, 'Asia/Tokyo'));
    expect(get(tokyo, 'A').overdue).toBe(true);
    const london = datesOf([task('A', { deadline: '2026-11-17' })], [], ctxAt(now));
    expect(get(london, 'A').overdue).toBe(false);
  });

  test("high priority: today's date is (start of day), a date-time once passed, tomorrow's isn't", () => {
    const m = datesOf(
      [
        task('today', { prioritizeDate: '2026-11-18' }),
        task('tomorrow', { prioritizeDate: '2026-11-19' }),
        task('passed', { prioritizeDate: '2026-11-18T11:00+00:00[Europe/London]' }),
        task('later', { prioritizeDate: '2026-11-18T13:00+00:00[Europe/London]' }),
        done('finished', { prioritizeDate: '2026-11-01' }),
        task('pre'),
        task('post', { prioritizeDate: '2026-11-17' }),
      ],
      [link('pre', 'post')],
    );
    expect(get(m, 'today').highPriority).toBe(true);
    expect(get(m, 'tomorrow').highPriority).toBe(false);
    expect(get(m, 'passed').highPriority).toBe(true);
    expect(get(m, 'later').highPriority).toBe(false);
    expect(get(m, 'finished').highPriority).toBe(false);
    expect(get(m, 'pre').highPriority).toBe(true);
  });
});

describe('scheduledAfter', () => {
  const after = (pre: string, post: string) => {
    const m = datesOf([task('pre', { schedule: pre, title: 'Pre' }), task('post', { schedule: post })], [link('pre', 'post')]);
    return get(m, 'post').scheduledAfter;
  };

  test('prerequisite Wed vs task Mon: listed', () => { expect(after('2026-11-18', '2026-11-16')).toEqual(['pre']); });
  test('same date: not listed', () => { expect(after('2026-11-18', '2026-11-18')).toEqual([]); });
  test('prerequisite Wed (date) vs task Wed 15:00: not listed', () => { expect(after('2026-11-18', '2026-11-18T15:00+00:00[Europe/London]')).toEqual([]); });
  test('prerequisite Wed 16:00 vs task Wed 15:00: listed', () => { expect(after('2026-11-18T16:00+00:00[Europe/London]', '2026-11-18T15:00+00:00[Europe/London]')).toEqual(['pre']); });
  test('prerequisite Wed 16:00 vs task Wed (date): not listed', () => { expect(after('2026-11-18T16:00+00:00[Europe/London]', '2026-11-18')).toEqual([]); });
  test('prerequisite Thu (date) vs task Wed 23:00: listed', () => { expect(after('2026-11-19', '2026-11-18T23:00+00:00[Europe/London]')).toEqual(['pre']); });
  test('prerequisite earlier than the task: not listed', () => { expect(after('2026-11-16', '2026-11-18')).toEqual([]); });

  test('a soft link counts, a completed prerequisite and an unscheduled one do not', () => {
    const m = datesOf(
      [
        task('soft', { schedule: '2026-11-20', title: 'B soft' }),
        done('finished', { schedule: '2026-11-20' }),
        task('unscheduled'),
        task('post', { schedule: '2026-11-18' }),
        task('hard', { schedule: '2026-11-19', title: 'A hard' }),
      ],
      [link('soft', 'post', { kind: 'soft' }), link('finished', 'post'), link('unscheduled', 'post'), link('hard', 'post')],
    );
    // Listed by title.
    expect(get(m, 'post').scheduledAfter).toEqual(['hard', 'soft']);
  });

  test('an unscheduled task lists nothing', () => {
    const m = datesOf([task('pre', { schedule: '2026-11-20' }), task('post')], [link('pre', 'post')]);
    expect(get(m, 'post').scheduledAfter).toEqual([]);
  });
});

describe('a layered graph of 3,000 tasks', () => {
  test.skipIf(polyfilled)('the scale graph finishes in under 200 ms', () => {
    const { tasks, links } = layeredDag();
    const withDeadlines = tasks.map((t) => (t.id.startsWith('L29-') ? { ...t, deadline: FRIDAY, duration: 'PT3H' } : { ...t, duration: 'P1D' }));
    const g = buildGraph(withDeadlines, links);
    const ctx = wednesday();
    taskDates(g, ctx); // warm-up
    const start = performance.now();
    const m = taskDates(g, ctx);
    const elapsed = performance.now() - start;
    expect(m.size).toBe(3000);
    expect(m.get('L0-0')?.effectiveDeadline).not.toBeNull();
    expect(elapsed).toBeLessThan(200);
  });
});
