import { newId, type Id, type Task } from '@tdl/domain';
import { describe, expect, test, vi } from 'vitest';
import { excerptOf, matchCommands, TaskSearch } from '../src/search.ts';
import { ManualIdle, task, tasksOf } from './search-fixtures.ts';

const ALL = { includeDone: true, limit: 20 };

const idsOf = (search: TaskSearch, text: string, options = ALL): Id[] => search.search(text, options).map((hit) => hit.taskId);

const searchOver = (...tasks: Task[]): TaskSearch => {
  const search = new TaskSearch({ idle: () => undefined });
  search.update(tasksOf(...tasks));
  return search;
};

describe('TaskSearch settings', () => {
  test('words of up to 3 letters must be spelled exactly', () => {
    const cat = task('Feed cat');
    expect(idsOf(searchOver(cat), 'cut')).toEqual([]);
    expect(idsOf(searchOver(cat), 'cat')).toEqual([cat.id]);
  });

  test('a 4-letter word allows one typo, not two', () => {
    const milk = task('Buy milk');
    expect(idsOf(searchOver(milk), 'silk')).toEqual([milk.id]);
    expect(idsOf(searchOver(milk), 'sulk')).toEqual([]);
  });

  test('a word of 5 letters or more allows two typos, not three', () => {
    const fence = task('Paint fence');
    expect(idsOf(searchOver(fence), 'fanse')).toEqual([fence.id]);
    expect(idsOf(searchOver(fence), 'fonsa')).toEqual([]);
  });

  test('only the word being typed (the last) matches as a prefix', () => {
    const fence = task('Paint fence');
    expect(idsOf(searchOver(fence), 'paint fe')).toEqual([fence.id]);
    expect(idsOf(searchOver(fence), 'pai fence')).toEqual([]);
  });

  test('every word must match', () => {
    expect(idsOf(searchOver(task('Buy milk'), task('Paint fence')), 'milk fence')).toEqual([]);
  });

  test('matching is case-insensitive in titles and notes', () => {
    const sink = task('Fix sink', { notes: 'Ask the PLUMBER' });
    expect(idsOf(searchOver(sink), 'Plumber')).toEqual([sink.id]);
    expect(idsOf(searchOver(sink), 'SINK')).toEqual([sink.id]);
  });

  test('a title match ranks above a notes match', () => {
    const notes = task('Fix sink', { notes: 'plumber plumber, call the plumber' });
    const title = task('Call plumber');
    const hits = searchOver(notes, title).search('plumber', ALL);
    expect(hits.map((hit) => [hit.taskId, hit.titleMatch])).toEqual([
      [title.id, true],
      [notes.id, false],
    ]);
  });

  test('done tasks are left out unless included', () => {
    const done = task('Buy milk', { done: true });
    const open = task('Buy more milk');
    const search = searchOver(done, open);
    expect(idsOf(search, 'milk', { includeDone: false, limit: 20 })).toEqual([open.id]);
    expect(search.search('milk', ALL).find((hit) => hit.taskId === done.id)?.done).toBe(true);
  });

  test('results stop at the limit', () => {
    const search = searchOver(task('Buy milk'), task('Spilt milk'), task('Milk the cow'));
    expect(search.search('milk', { includeDone: true, limit: 2 })).toHaveLength(2);
  });

  test('blank text finds nothing', () => {
    expect(searchOver(task('Buy milk')).search('  ', ALL)).toEqual([]);
    expect(searchOver(task('Buy milk')).titles('', 5)).toEqual([]);
  });
});

describe('TaskSearch excerpts', () => {
  const filler = (words: number): string => Array.from({ length: words }, (_, i) => `word${String(i % 50)}`).join(' ');

  test('a title-only match has no excerpt', () => {
    expect(searchOver(task('Call plumber')).search('plumber', ALL)[0]?.excerpt).toBeNull();
  });

  test('a notes match shows the part of long notes around it, with the matched words marked', () => {
    const notes = `${filler(8000)} then the Plumber comes, plumbers rarely, unplumbed ${filler(8000)}`;
    const sink = task('Fix sink', { notes });
    const excerpt = searchOver(sink).search('plumber', ALL)[0]?.excerpt;
    if (excerpt == null) throw new Error('expected an excerpt');
    expect(excerpt.text.startsWith('…')).toBe(true);
    expect(excerpt.text.endsWith('…')).toBe(true);
    expect(excerpt.text.length).toBeLessThanOrEqual(130);
    const marked = excerpt.ranges.map(([from, to]) => excerpt.text.slice(from, to));
    // "plumbers" matches as a prefix of the typed word; "unplumbed" doesn't start with it.
    expect(marked).toEqual(['Plumber', 'plumbers']);
  });

  test('a typo still marks the word in the notes', () => {
    const sink = task('Fix sink', { notes: 'Ask the plumber on Monday' });
    const excerpt = searchOver(sink).search('plumbr', ALL)[0]?.excerpt;
    expect(excerpt).toEqual({ text: 'Ask the plumber on Monday', ranges: [[8, 15]] });
  });
});

describe('excerptOf', () => {
  const marked = (excerpt: ReturnType<typeof excerptOf>): string[] =>
    excerpt === null ? [] : excerpt.ranges.map(([from, to]) => excerpt.text.slice(from, to));

  test('marks whole words only, as the index matched them', () => {
    // "art" is a word the index matched; "article" starts with it but is another word.
    const excerpt = excerptOf('An article on art history', ['art', 'history']);
    expect(marked(excerpt)).toEqual(['art', 'history']);
  });

  test('a word that only starts with a matched word is not the first match', () => {
    expect(excerptOf('An article', ['art'])).toBeNull();
  });

  test('line breaks and runs of whitespace become single spaces', () => {
    const excerpt = excerptOf('Ask the\n\nplumber\ton  Monday', ['plumber']);
    expect(excerpt).toEqual({ text: 'Ask the plumber on Monday', ranges: [[8, 15]] });
  });

  test('cuts on any whitespace, not only spaces', () => {
    const lead = Array.from({ length: 20 }, (_, i) => `w${String(i)}`).join('\n');
    const excerpt = excerptOf(`${lead}\nplumber`, ['plumber']);
    if (excerpt === null) throw new Error('expected an excerpt');
    expect(excerpt.text.startsWith('…w')).toBe(true);
    expect(excerpt.text).not.toMatch(/\n/);
    expect(marked(excerpt)).toEqual(['plumber']);
  });

  test('markdown syntax is left out', () => {
    const notes = '# Visit\n\n- **Ask** the [plumber](https://example.com/p) on `Monday`\n> _soon_';
    expect(excerptOf(notes, ['plumber'])).toEqual({
      text: 'Visit Ask the plumber on Monday soon',
      ranges: [[14, 21]],
    });
  });

  test('underscores inside words are kept', () => {
    expect(excerptOf('see file_name for plumber', ['plumber'])?.text).toBe('see file_name for plumber');
  });
});

describe('TaskSearch dispose', () => {
  test('a large batch stops indexing once disposed, and updates are ignored', () => {
    const idle = new ManualIdle();
    const search = new TaskSearch({ idle: idle.idle });
    const others = Array.from({ length: 300 }, (_, i) => task(`Task ${String(i)}`));
    search.update(tasksOf(...others));
    expect(idle.waiting).toBe(1);

    search.dispose();
    idle.flush();
    expect(idle.waiting).toBe(0);
    search.update(tasksOf(task('Buy milk'), ...others));
    expect(idle.waiting).toBe(0);
    expect(search.search('milk', ALL)).toEqual([]);
  });
});

describe('TaskSearch update', () => {
  test('a renamed task is found by its new title, not its old one', () => {
    const milk = task('Buy milk');
    const search = searchOver(milk);
    search.update(tasksOf({ ...milk, title: 'Buy bread' }));
    expect(idsOf(search, 'bread')).toEqual([milk.id]);
    expect(idsOf(search, 'milk')).toEqual([]);
  });

  test('completing a task is followed', () => {
    const milk = task('Buy milk');
    const search = searchOver(milk);
    search.update(tasksOf({ ...milk, completedAt: '2026-12-23T09:00:00.000Z' }));
    expect(idsOf(search, 'milk', { includeDone: false, limit: 20 })).toEqual([]);
  });

  test('a removed task disappears', () => {
    const milk = task('Buy milk');
    const fence = task('Paint fence');
    const search = searchOver(milk, fence);
    search.update(tasksOf(fence));
    expect(idsOf(search, 'milk')).toEqual([]);
    expect(idsOf(search, 'fence')).toEqual([fence.id]);
  });

  test('before a large batch is indexed, search scans the titles; then the index answers', () => {
    const idle = new ManualIdle();
    const search = new TaskSearch({ idle: idle.idle });
    const fence = task('Paint fence', { notes: 'white paint' });
    const others = Array.from({ length: 300 }, (_, i) => task(`Task ${String(i)}`));
    search.update(tasksOf(fence, ...others));

    expect(idle.waiting).toBe(1);
    expect(idsOf(search, 'FENCE')).toEqual([fence.id]);
    expect(search.titles('paint', 5).map((hit) => hit.taskId)).toEqual([fence.id]);
    // A title scan doesn't tolerate typos or look in the notes.
    expect(idsOf(search, 'pant fense')).toEqual([]);
    expect(idsOf(search, 'white')).toEqual([]);

    idle.flush();
    expect(idsOf(search, 'pant fense')).toEqual([fence.id]);
    expect(idsOf(search, 'white')).toEqual([fence.id]);
  });

  test('finishing a large batch is announced once, so searches made during it can be redone', () => {
    const idle = new ManualIdle();
    const onIndexed = vi.fn();
    const search = new TaskSearch({ idle: idle.idle, onIndexed });
    const others = Array.from({ length: 300 }, (_, i) => task(`Task ${String(i)}`));
    search.update(tasksOf(...others));
    expect(onIndexed).not.toHaveBeenCalled();

    idle.flush();
    expect(onIndexed).toHaveBeenCalledTimes(1);

    // Small changes are indexed at once: the caller already knows to search again.
    search.update(tasksOf(task('Buy milk'), ...others));
    expect(onIndexed).toHaveBeenCalledTimes(1);
  });

  test('a disposed search announces nothing', () => {
    const idle = new ManualIdle();
    const onIndexed = vi.fn();
    const search = new TaskSearch({ idle: idle.idle, onIndexed });
    search.update(tasksOf(...Array.from({ length: 300 }, (_, i) => task(`Task ${String(i)}`))));
    search.dispose();
    idle.flush();
    expect(onIndexed).not.toHaveBeenCalled();
  });

  test('before the index is built, the title scan matches words as the index does', () => {
    const idle = new ManualIdle();
    const search = new TaskSearch({ idle: idle.idle });
    const fence = task('Paint fence');
    const others = Array.from({ length: 300 }, (_, i) => task(`Task ${String(i)}`));
    search.update(tasksOf(fence, ...others));

    // The word being typed (the last) as a prefix of a word; earlier ones as whole words.
    expect(idsOf(search, 'paint fen')).toEqual([fence.id]);
    expect(idsOf(search, 'fence pai')).toEqual([fence.id]);
    // Not the inside of a word, and not an earlier word's prefix.
    expect(idsOf(search, 'ence')).toEqual([]);
    expect(idsOf(search, 'pai fence')).toEqual([]);
    // The index agrees on earlier words (it also allows typos, so "ence" is one from "fence").
    idle.flush();
    expect(idsOf(search, 'pai fence')).toEqual([]);
  });

  test('changes during a large batch are picked up by it', () => {
    const idle = new ManualIdle();
    const search = new TaskSearch({ idle: idle.idle });
    const milk = task('Buy milk');
    const others = Array.from({ length: 300 }, (_, i) => task(`Task ${String(i)}`));
    search.update(tasksOf(milk, ...others));
    search.update(tasksOf({ ...milk, title: 'Buy bread' }, ...others));
    expect(idle.waiting).toBe(1);
    idle.flush();
    expect(idsOf(search, 'bread')).toEqual([milk.id]);
    expect(idsOf(search, 'milk')).toEqual([]);
  });
});

describe('TaskSearch build time', () => {
  /** Deterministic words, so runs compare. */
  function* words(): Generator<string> {
    const vocabulary = ['paint', 'fence', 'garden', 'plumber', 'invoice', 'meeting', 'gutters', 'kitchen', 'review', 'draft', 'call', 'order', 'repair', 'school', 'budget', 'travel'];
    let seed = 1;
    for (;;) {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      const high = seed >>> 16;
      const word = vocabulary[high % vocabulary.length] ?? 'task';
      yield high % 7 === 0 ? `${word}${String(high % 1000)}` : word;
    }
  }

  test('5,000 tasks with about 4 million characters of notes index within budget, in short steps', () => {
    const source = words();
    const take = (count: number): string => Array.from({ length: count }, () => source.next().value as string).join(' ');
    const tasks = new Map<Id, Task>();
    for (let i = 0; i < 5000; i += 1) {
      const id = newId();
      tasks.set(id, { id, listId: id, title: take(4), notes: take(110), completedAt: null, schedule: null, duration: null, deadline: null, prioritizeDate: null, recurrence: null, occurrence: null, outcome: null });
    }
    const idle = new ManualIdle();
    const search = new TaskSearch({ idle: idle.idle });
    const start = performance.now();
    search.update(tasks);
    const slowest = idle.flush();
    const total = performance.now() - start;
    // Desktop budgets, generous so CI doesn't flake; phones are expected to be 5 to 10 times slower.
    expect(total).toBeLessThan(10_000);
    expect(slowest).toBeLessThan(200);
    expect(search.search('plumbr', { includeDone: true, limit: 5 })).toHaveLength(5);
  });
});

describe('matchCommands', () => {
  const commands = [
    { id: 'settings', label: 'Settings' },
    { id: 'new-task', label: 'New task' },
    { id: 'log-out', label: 'Log out' },
  ];

  test('tolerates typos', () => {
    expect(matchCommands('setings', commands).map((command) => command.id)).toEqual(['settings']);
  });

  test('matches the word being typed as a prefix', () => {
    expect(matchCommands('new t', commands).map((command) => command.id)).toEqual(['new-task']);
  });

  test('blank text matches nothing', () => {
    expect(matchCommands(' ', commands)).toEqual([]);
  });
});
