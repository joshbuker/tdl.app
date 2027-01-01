import { describe, expect, test } from 'vitest';
import { activeGroup, conditionCount, groupDefaults, groupOfQuickFilters, groupTest } from '../src/advanced-filter.ts';
import {
  MAX_CONDITIONS,
  MAX_GROUP_DEPTH,
  MAX_GROUPS,
  OFFERED_GROUP_DEPTH,
  parseFilterGroup,
  type DateFilterField,
  type FilterCondition,
  type FilterDay,
  type FilterGroup,
} from '../src/filter-group.ts';
import { activeFilters, activeKinds, isChanged, type FilterRecords } from '../src/filters.ts';
import type { CreatedTask, Tag, Tagging } from '../src/model.ts';
import { presetTasks, upcomingTasks, type PresetInput } from '../src/presets.ts';
import {
  DEADLINE_FILTERS,
  DEFAULT_PRESET_VIEW,
  defaultPresetView,
  presetField,
  presetView,
  resolveSettings,
  validateSetting,
  type BasePreset,
  type PresetView,
  type TagFilter,
} from '../src/settings.ts';
import { isHiddenHere } from '../src/tree.ts';
import { MAX_TITLE_LENGTH } from '../src/validation.ts';
import { created, link, list } from './fixtures.ts';

// The domain package has no DOM or Node types, so declare the one global the timing uses.
declare const performance: { now(): number };

type Items = FilterGroup['items'];
const all = (...items: Items): FilterGroup => ({ match: 'all', items });
const any = (...items: Items): FilterGroup => ({ match: 'any', items });

const inList = (...listIds: string[]): FilterCondition => ({ field: 'list', op: 'any', listIds });
const notInList = (...listIds: string[]): FilterCondition => ({ field: 'list', op: 'none', listIds });
const tagged = (op: 'any' | 'all' | 'none', ...tagIds: string[]): FilterCondition => ({ field: 'tags', op, tagIds });
const titled = (text: string): FilterCondition => ({ field: 'title', op: 'contains', text });
const nextUp: FilterCondition = { field: 'nextUp', op: 'yes' };
const dueToday: FilterCondition = { field: 'effectiveDeadline', op: 'due', within: 'today' };
const date = (text: string): FilterDay => ({ kind: 'date', date: text });
const relative = (days: number): FilterDay => ({ kind: 'relative', days });

const tag = (id: string, title: string): Tag => ({ id, ownerId: 'alice', title, color: '', icon: '' });
const tagging = (taskId: string, tagId: string): Tagging => ({ id: `${taskId}#${tagId}`, taskId, tagId });

const lists = new Map(['Inbox', 'Home', 'Garden', 'Work'].map((id) => [id, list(id, 'alice')]));
const tags = new Map([tag('phone', 'Phone'), tag('errands', 'Errands'), tag('errands2', 'errands')].map((t) => [t.id, t]));
const records: FilterRecords = { lists, tags };

const t = (id: string, opts: Partial<CreatedTask> = {}): CreatedTask => created(id, '2026-01-01T00:00:00Z', { listId: 'Inbox', ...opts });

/** Today is Wednesday 2026-11-18 in London. */
const input = (tasks: CreatedTask[], opts: Partial<PresetInput> = {}): PresetInput => ({
  access: { lists, tasks: new Map(tasks.map((task) => [task.id, task])), grants: [] },
  lists,
  tasks,
  links: [],
  userId: 'alice',
  defaultListId: 'Inbox',
  timeZone: 'Europe/London',
  now: Temporal.Instant.from('2026-11-18T12:00:00Z'),
  tags,
  taggings: [],
  ...opts,
});

const view = (opts: Partial<PresetView> = {}): PresetView => ({ ...DEFAULT_PRESET_VIEW, showCompleted: true, ...opts });
/** The IDs of the tasks a preset shows, sorted. */
const shown = (from: PresetInput, opts: Partial<PresetView>, preset: Exclude<BasePreset, 'upcoming'> = 'all'): string[] =>
  presetTasks(from, preset, view(opts))
    .tasks.map((task) => task.id)
    .sort();
/** The IDs of the tasks a filter leaves on All Tasks, sorted. */
const matching = (from: PresetInput, filter: FilterGroup | FilterCondition): string[] =>
  shown(from, { filterAdvanced: 'match' in filter ? filter : all(filter) });

const LIST_ID = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b';
const OTHER_ID = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2c';
/** That many different IDs. */
const uuids = (n: number): string[] => Array.from({ length: n }, (_, i) => LIST_ID.slice(0, -4) + i.toString(16).padStart(4, '0'));
/** Groups inside each other, `depth` of them with the outermost, around the items. */
const nested = (depth: number, ...items: Items): FilterGroup => {
  let group = all(...items);
  for (let level = 1; level < depth; level++) group = all(group);
  return group;
};

const DATE_FIELDS: DateFilterField[] = ['effectiveDeadline', 'deadline', 'schedule', 'prioritizeDate', 'createdAt', 'completedAt'];
const DAY_OPS = ['on', 'notOn', 'before', 'after', 'onOrBefore', 'onOrAfter'] as const;

describe('reading a stored filter', () => {
  const conditions: FilterCondition[] = [
    { field: 'list', op: 'any', listIds: [LIST_ID] },
    { field: 'list', op: 'none', listIds: [LIST_ID, OTHER_ID] },
    ...(['any', 'all', 'none'] as const).map((op): FilterCondition => ({ field: 'tags', op, tagIds: [LIST_ID] })),
    ...(['empty', 'notEmpty'] as const).flatMap((op): FilterCondition[] => [
      { field: 'tags', op },
      { field: 'notes', op },
      { field: 'duration', op },
      ...DATE_FIELDS.flatMap((field) => (field === 'createdAt' ? [] : [{ field, op }])),
    ]),
    ...(['contains', 'notContains', 'is', 'isNot'] as const).map((op): FilterCondition => ({ field: 'title', op, text: 'Paint' })),
    ...(['contains', 'notContains'] as const).map((op): FilterCondition => ({ field: 'notes', op, text: 'Paint' })),
    ...(['overdue', 'today', 'week'] as const).map((within): FilterCondition => ({ field: 'effectiveDeadline', op: 'due', within })),
    ...DATE_FIELDS.flatMap((field) => DAY_OPS.map((op): FilterCondition => ({ field, op, day: date('2028-02-29') }))),
    ...[0, 3, -3650, 3650].map((days): FilterCondition => ({ field: 'schedule', op: 'before', day: relative(days) })),
    { field: 'duration', op: 'atMost', duration: 'PT15M' },
    { field: 'duration', op: 'atLeast', duration: 'P1D' },
    ...(['nextUp', 'highPriority', 'repeats'] as const).flatMap((field): FilterCondition[] => [
      { field, op: 'yes' },
      { field, op: 'no' },
    ]),
  ];

  test.each(conditions)('keeps %j', (condition) => {
    expect(parseFilterGroup(all(condition))).toEqual(all(condition));
    expect(parseFilterGroup(any(all(condition)))).toEqual(any(all(condition)));
  });

  test('gives the same however its properties were ordered, with its text trimmed', () => {
    const stored = { items: [{ text: '  Paint ', op: 'is', field: 'title' }, { day: { days: 1, kind: 'relative' }, op: 'on', field: 'schedule' }], match: 'all' };
    expect(JSON.stringify(parseFilterGroup(stored))).toBe(
      '{"match":"all","items":[{"field":"title","op":"is","text":"Paint"},{"field":"schedule","op":"on","day":{"kind":"relative","days":1}}]}',
    );
  });

  test.each<[string, unknown]>([
    ['an unknown field', { field: 'assignee', op: 'yes' }],
    ["a field named after an object's own", { field: 'constructor', op: 'yes' }],
    ['no field', { op: 'yes' }],
    ['an unknown comparison', { field: 'nextUp', op: 'maybe' }],
    ["another field's comparison", { field: 'title', op: 'empty' }],
    ['no comparison', { field: 'nextUp' }],
    ['an unknown property', { field: 'nextUp', op: 'yes', since: 'today' }],
    ['an unknown property beside a value', { field: 'title', op: 'is', text: 'Paint', locale: 'en' }],
    ['a value where there is none', { field: 'notes', op: 'empty', text: 'Paint' }],
    ['no value where there is one', { field: 'notes', op: 'contains' }],
    ['no lists', { field: 'list', op: 'any', listIds: [] }],
    ['no tags', { field: 'tags', op: 'none', tagIds: [] }],
    ['a list twice', { field: 'list', op: 'any', listIds: [LIST_ID, LIST_ID] }],
    ["what isn't an ID", { field: 'list', op: 'any', listIds: ['Home'] }],
    ['over 100 lists', { field: 'list', op: 'any', listIds: uuids(101) }],
    ['over 100 tags', { field: 'tags', op: 'all', tagIds: uuids(101) }],
    ['tags under lists', { field: 'list', op: 'any', tagIds: [LIST_ID] }],
    ['empty text', { field: 'title', op: 'contains', text: '' }],
    ['only spaces', { field: 'notes', op: 'contains', text: '  \n' }],
    ['text over the longest title', { field: 'title', op: 'is', text: 'a'.repeat(MAX_TITLE_LENGTH + 1) }],
    ["text that isn't text", { field: 'title', op: 'is', text: 5 }],
    ['an unknown "due"', { field: 'effectiveDeadline', op: 'due', within: 'month' }],
    ['"due" of another date', { field: 'deadline', op: 'due', within: 'today' }],
    ['a date added that is empty', { field: 'createdAt', op: 'empty' }],
    ['a day that no month has', { field: 'schedule', op: 'on', day: date('2026-02-29') }],
    ['a day with a time', { field: 'schedule', op: 'on', day: date('2026-11-19T15:00+00:00[Europe/London]') }],
    ['a date alone', { field: 'schedule', op: 'on', day: '2026-11-19' }],
    ['an unknown kind of day', { field: 'schedule', op: 'on', day: { kind: 'weekday', days: 1 } }],
    ['a day of both kinds', { field: 'schedule', op: 'on', day: { kind: 'relative', days: 1, date: '2026-11-19' } }],
    ['days in part', { field: 'schedule', op: 'on', day: relative(1.5) }],
    ['days as text', { field: 'schedule', op: 'on', day: { kind: 'relative', days: '1' } }],
    ['days too far ahead', { field: 'schedule', op: 'on', day: relative(3651) }],
    ['days too far back', { field: 'schedule', op: 'on', day: relative(-3651) }],
    ['a length as typed', { field: 'duration', op: 'atMost', duration: '45m' }],
    ['no length', { field: 'duration', op: 'atMost', duration: 'PT0M' }],
    ['null', null],
    ['text', 'nextUp'],
    ['a list of conditions', [nextUp]],
    ['a group without its match', { items: [nextUp] }],
    ['a group without items', { match: 'all' }],
    ['a group that matches in another way', { match: 'none', items: [nextUp] }],
    ['a group with an unknown property', { match: 'all', items: [nextUp], title: 'Calls' }],
    ["a group whose items aren't a list", { match: 'all', items: nextUp }],
  ])('refuses %s', (_, item) => {
    expect(parseFilterGroup({ match: 'all', items: [item] })).toBeNull();
    // Beside one that is fine, and as the filter itself.
    expect(parseFilterGroup({ match: 'any', items: [nextUp, item] })).toBeNull();
    expect(parseFilterGroup(item)).toBeNull();
  });

  test('takes as much as fits, and no more', () => {
    expect(parseFilterGroup(all({ field: 'list', op: 'any', listIds: uuids(100) }))).not.toBeNull();
    expect(parseFilterGroup(all(titled('a'.repeat(MAX_TITLE_LENGTH))))).not.toBeNull();
    // Trimmed before it is measured.
    expect(parseFilterGroup(all(titled(` ${'a'.repeat(MAX_TITLE_LENGTH)} `)))).not.toBeNull();
  });

  test('takes a group with no items', () => {
    expect(parseFilterGroup(all())).toEqual(all());
    expect(parseFilterGroup(all(any(), nextUp))).toEqual(all(any(), nextUp));
  });

  test('takes 10 levels of groups, though fewer are offered, and refuses an 11th', () => {
    expect(OFFERED_GROUP_DEPTH).toBe(2);
    expect(MAX_GROUP_DEPTH).toBe(10);
    for (let depth = 1; depth <= 10; depth++) expect(parseFilterGroup(nested(depth, nextUp))).toEqual(nested(depth, nextUp));
    expect(parseFilterGroup(nested(11, nextUp))).toBeNull();
    // Refused without walking all of it.
    expect(parseFilterGroup(nested(100_000))).toBeNull();
  });

  test('takes 200 conditions in all its groups together, and refuses another', () => {
    expect(MAX_CONDITIONS).toBe(200);
    const half = Array.from({ length: 100 }, () => nextUp);
    expect(parseFilterGroup(all(any(...half), any(...half)))).not.toBeNull();
    expect(parseFilterGroup(all(any(...half), any(...half), nextUp))).toBeNull();
  });
});

describe('how many groups are stored', () => {
  const groups = (n: number): FilterGroup => any(...Array.from({ length: n - 1 }, () => all()));

  test('200, the outermost counted, and no more, even with nothing in them', () => {
    expect(MAX_GROUPS).toBe(200);
    expect(parseFilterGroup(groups(200))).toEqual(groups(200));
    expect(parseFilterGroup(groups(201))).toBeNull();
    // In all levels together.
    expect(parseFilterGroup(all(groups(100), groups(100)))).toBeNull();
    expect(parseFilterGroup(groups(35_000))).toBeNull();
  });
});

describe('storing it in a preset', () => {
  const field = presetField('all', 'filterAdvanced');
  const filter = all({ field: 'list', op: 'any', listIds: [LIST_ID] }, any(nextUp, dueToday));

  test('a preset holds one, or null for off, which is the default', () => {
    for (const value of [null, filter, all()]) {
      expect(validateSetting(field, value)).toEqual({ ok: true, value });
      expect(presetView(resolveSettings(new Map([[field, value]]), new Map()), 'all').filterAdvanced).toEqual(value);
    }
    for (const preset of ['all', 'today'] as const) expect(defaultPresetView(preset).filterAdvanced).toBeNull();
  });

  test('a malformed one is refused, and read as off', () => {
    for (const value of [{ ...filter, title: 'Calls' }, [], 'all', undefined]) {
      expect(validateSetting(field, value)).toEqual({ ok: false, errors: [{ field, code: 'invalid' }] });
      expect(presetView(resolveSettings(new Map([[field, value]]), new Map()), 'all').filterAdvanced).toBeNull();
    }
  });
});

describe('the list condition', () => {
  const tasks = input(['Home', 'Garden', 'Work'].map((listId) => t(listId.toLowerCase(), { listId })));

  test('is any of, and is none of', () => {
    expect(matching(tasks, inList('Home', 'Garden'))).toEqual(['garden', 'home']);
    expect(matching(tasks, notInList('Home', 'Garden'))).toEqual(['work']);
  });
});

describe('the tags condition', () => {
  const taggings = [
    tagging('both', 'phone'),
    tagging('both', 'errands2'),
    tagging('phone', 'phone'),
    tagging('errands', 'errands'),
    // A tag the user can't see doesn't count.
    tagging('none', 'unseen'),
  ];
  const tasks = input(['both', 'phone', 'errands', 'none'].map((id) => t(id)), { taggings });

  test('goes by title, whatever its case', () => {
    expect(matching(tasks, tagged('any', 'errands'))).toEqual(['both', 'errands']);
    expect(matching(tasks, tagged('any', 'errands', 'phone'))).toEqual(['both', 'errands', 'phone']);
    expect(matching(tasks, tagged('all', 'errands', 'phone'))).toEqual(['both']);
    expect(matching(tasks, tagged('none', 'errands'))).toEqual(['none', 'phone']);
    expect(matching(tasks, { field: 'tags', op: 'empty' })).toEqual(['none']);
    expect(matching(tasks, { field: 'tags', op: 'notEmpty' })).toEqual(['both', 'errands', 'phone']);
  });

  test('works more than once, with taggings that can be walked only once', () => {
    const once = () => ({ ...tasks, taggings: new Map(taggings.map((one) => [one.id, one])).values() });
    expect(matching(once(), all(tagged('any', 'phone'), tagged('any', 'errands')))).toEqual(['both']);
    expect(shown(once(), { filterAdvanced: all(tagged('any', 'errands'), { field: 'tags', op: 'notEmpty' }) }, 'tag-phone')).toEqual(['both']);
  });
});

describe('the title and notes conditions', () => {
  // The same word, its é as one character and as two.
  const composed = 'Caf\u00e9';
  const decomposed = 'Cafe\u0301';
  const tasks = input([
    t('composed', { title: composed, notes: `At the ${composed}` }),
    t('decomposed', { title: `${decomposed.toUpperCase()} table`, notes: decomposed }),
    t('other', { title: 'Buy milk' }),
  ]);

  test('ignore case, and how letters were composed', () => {
    for (const text of ['caf\u00e9', 'CAFE\u0301']) {
      expect(matching(tasks, { field: 'title', op: 'contains', text })).toEqual(['composed', 'decomposed']);
      expect(matching(tasks, { field: 'title', op: 'notContains', text })).toEqual(['other']);
      expect(matching(tasks, { field: 'title', op: 'is', text })).toEqual(['composed']);
      expect(matching(tasks, { field: 'title', op: 'isNot', text })).toEqual(['decomposed', 'other']);
      expect(matching(tasks, { field: 'notes', op: 'contains', text })).toEqual(['composed', 'decomposed']);
      // True of a task without notes, too.
      expect(matching(tasks, { field: 'notes', op: 'notContains', text })).toEqual(['other']);
    }
  });

  test('notes are empty or not', () => {
    expect(matching(tasks, { field: 'notes', op: 'empty' })).toEqual(['other']);
    expect(matching(tasks, { field: 'notes', op: 'notEmpty' })).toEqual(['composed', 'decomposed']);
  });
});

describe('a date condition', () => {
  /** A task for each day around today, and one without the date. */
  function tasksWith(field: DateFilterField): PresetInput {
    const days = { before: '2026-11-17', on: '2026-11-18', after: '2026-11-19' };
    if (field === 'createdAt') return input(Object.entries(days).map(([id, day]) => created(id, `${day}T12:00:00Z`, { listId: 'Inbox' })));
    const property = field === 'effectiveDeadline' ? 'deadline' : field;
    const value = (day: string) => (field === 'completedAt' ? `${day}T12:00:00Z` : day);
    return input([...Object.entries(days).map(([id, day]) => t(id, { [property]: value(day) })), t('none')]);
  }

  test.each(DATE_FIELDS)('%s: every comparison, with a date and with a number of days', (field) => {
    const tasks = tasksWith(field);
    // Every task was added at some time.
    const withNone = (...ids: string[]) => (field === 'createdAt' ? ids : [...ids, 'none'].sort());
    const expected: Record<(typeof DAY_OPS)[number], string[]> = {
      on: ['on'],
      // Only "is not" is true of a task without the date.
      notOn: withNone('after', 'before'),
      before: ['before'],
      after: ['after'],
      onOrBefore: ['before', 'on'],
      onOrAfter: ['after', 'on'],
    };
    for (const op of DAY_OPS) {
      for (const day of [date('2026-11-18'), relative(0)]) expect(matching(tasks, { field, op, day }), op).toEqual(expected[op]);
    }
    expect(matching(tasks, { field, op: 'on', day: relative(1) })).toEqual(['after']);
    expect(matching(tasks, { field, op: 'on', day: relative(-1) })).toEqual(['before']);
    if (field === 'createdAt') return;
    expect(matching(tasks, { field, op: 'empty' })).toEqual(['none']);
    expect(matching(tasks, { field, op: 'notEmpty' })).toEqual(['after', 'before', 'on']);
  });

  test('only "Deadline or implied" counts an implied one', () => {
    const tasks = input([t('paint'), t('fence', { deadline: '2026-11-18' })], { links: [link('paint', 'fence')] });
    expect(matching(tasks, { field: 'effectiveDeadline', op: 'on', day: relative(0) })).toEqual(['fence', 'paint']);
    expect(matching(tasks, { field: 'deadline', op: 'on', day: relative(0) })).toEqual(['fence']);
    expect(matching(tasks, { field: 'effectiveDeadline', op: 'empty' })).toEqual([]);
    expect(matching(tasks, { field: 'deadline', op: 'empty' })).toEqual(['paint']);
  });

  test('a completion time that cannot be read is on no day, but not empty', () => {
    // Accepted by earlier versions: more digits than Temporal reads.
    const tasks = input([t('bad', { completedAt: '2026-11-18T10:00:00.1234567890Z' }), t('good', { completedAt: '2026-11-18T10:00:00Z' }), t('open')]);
    const completed = (op: (typeof DAY_OPS)[number]) => matching(tasks, { field: 'completedAt', op, day: relative(0) });
    expect(completed('on')).toEqual(['good']);
    expect(completed('onOrBefore')).toEqual(['good']);
    expect(completed('notOn')).toEqual(['bad', 'open']);
    expect(matching(tasks, { field: 'completedAt', op: 'empty' })).toEqual(['open']);
    expect(matching(tasks, { field: 'completedAt', op: 'notEmpty' })).toEqual(['bad', 'good']);
    // Today, which shows what was completed today, still opens.
    expect(shown(tasks, {}, 'today')).toEqual(['good']);
  });

  test('due: overdue, today and the next 7 days, each with what is overdue', () => {
    const tasks = input([
      t('yesterday', { deadline: '2026-11-17' }),
      t('today', { deadline: '2026-11-18' }),
      t('passed', { deadline: '2026-11-18T09:00+00:00[Europe/London]' }),
      t('in 7 days', { deadline: '2026-11-25' }),
      t('in 8 days', { deadline: '2026-11-26' }),
      t('none'),
      t('done late', { deadline: '2026-11-17', completedAt: '2026-11-18T09:00:00Z' }),
    ]);
    const due = (within: 'overdue' | 'today' | 'week') => matching(tasks, { field: 'effectiveDeadline', op: 'due', within });
    expect(due('overdue')).toEqual(['passed', 'yesterday']);
    expect(due('today')).toEqual(['passed', 'today', 'yesterday']);
    expect(due('week')).toEqual(['in 7 days', 'passed', 'today', 'yesterday']);
  });

  test("days from today move on at midnight in the account's zone", () => {
    const tasks = input([t('wednesday', { schedule: '2026-11-18' }), t('thursday', { schedule: '2026-11-19' })]);
    const today = (at: string, timeZone = 'Europe/London') =>
      matching({ ...tasks, now: Temporal.Instant.from(at), timeZone }, { field: 'schedule', op: 'on', day: relative(0) });
    expect(today('2026-11-18T23:59:59Z')).toEqual(['wednesday']);
    expect(today('2026-11-19T00:00:00Z')).toEqual(['thursday']);
    // Already Thursday in Tokyo.
    expect(today('2026-11-18T15:00:00Z', 'Asia/Tokyo')).toEqual(['thursday']);
  });

  test("a time late in the evening counts for that day in the account's zone", () => {
    // 23:30 on Wednesday in London is 08:30 on Thursday in Tokyo.
    const late = {
      schedule: '2026-11-18T23:30+00:00[Europe/London]',
      deadline: '2026-11-18T23:30+00:00[Europe/London]',
      prioritizeDate: '2026-11-18T23:30+00:00[Europe/London]',
      completedAt: '2026-11-18T23:30:00Z',
      createdAt: '2026-11-18T23:30:00Z',
    };
    for (const field of DATE_FIELDS) {
      const on = (day: string, timeZone: string) => matching(input([{ ...t('late'), ...late }], { timeZone }), { field, op: 'on', day: date(day) });
      expect(on('2026-11-18', 'Europe/London'), field).toEqual(['late']);
      expect(on('2026-11-19', 'Asia/Tokyo'), field).toEqual(['late']);
      expect(on('2026-11-18', 'Asia/Tokyo'), field).toEqual([]);
    }
  });

  test('both times of the hour a clock repeats are on its day, and so are the days beside it', () => {
    // Havana's clocks go back from 01:00 to 00:00 on 2026-11-01, so that day starts twice and has 25 hours.
    const at = (text: string) => ({ completedAt: text });
    const tasks = input(
      [
        t('last of October', at('2026-11-01T03:59:59Z')),
        t('first time', at('2026-11-01T04:30:00Z')),
        t('second time', at('2026-11-01T05:30:00Z')),
        t('evening', at('2026-11-02T04:59:59Z')),
        t('day after', at('2026-11-02T05:00:00Z')),
        t('planned', { schedule: '2026-11-01T00:30-05:00[America/Havana]' }),
      ],
      { timeZone: 'America/Havana', now: Temporal.Instant.from('2026-10-31T16:00:00Z') },
    );
    expect(matching(tasks, { field: 'completedAt', op: 'on', day: relative(1) })).toEqual(['evening', 'first time', 'second time']);
    expect(matching(tasks, { field: 'completedAt', op: 'on', day: relative(2) })).toEqual(['day after']);
    expect(matching(tasks, { field: 'completedAt', op: 'before', day: relative(1) })).toEqual(['last of October']);
    expect(matching(tasks, { field: 'schedule', op: 'on', day: relative(1) })).toEqual(['planned']);
  });
});

describe('the other conditions', () => {
  test('duration: at most and at least are not true of a task without one', () => {
    const tasks = input([t('10m', { duration: 'PT10M' }), t('60m', { duration: 'PT60M' }), t('24h', { duration: 'PT24H' }), t('none')]);
    expect(matching(tasks, { field: 'duration', op: 'atMost', duration: 'PT1H' })).toEqual(['10m', '60m']);
    expect(matching(tasks, { field: 'duration', op: 'atLeast', duration: 'PT1H' })).toEqual(['24h', '60m']);
    expect(matching(tasks, { field: 'duration', op: 'atLeast', duration: 'P1D' })).toEqual(['24h']);
    expect(matching(tasks, { field: 'duration', op: 'empty' })).toEqual(['none']);
    expect(matching(tasks, { field: 'duration', op: 'notEmpty' })).toEqual(['10m', '24h', '60m']);
  });

  test('next up: hides blocked tasks, and lets completed ones pass, as the quick filter does', () => {
    const tasks = input([t('open'), t('blocked'), t('done', { completedAt: '2026-11-18T09:00:00Z' })], { links: [link('open', 'blocked')] });
    expect(matching(tasks, nextUp)).toEqual(['done', 'open']);
    expect(matching(tasks, { field: 'nextUp', op: 'no' })).toEqual(['blocked']);
  });

  test('high priority: once the prioritize date has passed, its own or an implied one', () => {
    const tasks = input([t('flagged', { prioritizeDate: '2026-11-18' }), t('later', { prioritizeDate: '2026-11-19' }), t('implied'), t('none')], {
      links: [link('implied', 'flagged')],
    });
    expect(matching(tasks, { field: 'highPriority', op: 'yes' })).toEqual(['flagged', 'implied']);
    expect(matching(tasks, { field: 'highPriority', op: 'no' })).toEqual(['later', 'none']);
  });

  test('repeats: only with a schedule, as a rule without one does nothing', () => {
    const recurrence = { kind: 'fixed', unit: 'day', every: 1, anchor: '2026-11-18' } as const;
    const tasks = input([t('daily', { recurrence, schedule: '2026-11-18' }), t('unscheduled', { recurrence }), t('once', { schedule: '2026-11-18' })]);
    expect(matching(tasks, { field: 'repeats', op: 'yes' })).toEqual(['daily']);
    expect(matching(tasks, { field: 'repeats', op: 'no' })).toEqual(['once', 'unscheduled']);
  });
});

describe('groups', () => {
  const tasks = input([
    t('home due', { listId: 'Home', deadline: '2026-11-18' }),
    t('home', { listId: 'Home' }),
    t('work due', { listId: 'Work', deadline: '2026-11-18' }),
    t('work', { listId: 'Work' }),
  ]);
  const everything = ['home', 'home due', 'work', 'work due'];

  test('all: every item; any: one is enough', () => {
    expect(matching(tasks, all(inList('Home'), dueToday))).toEqual(['home due']);
    expect(matching(tasks, any(inList('Home'), dueToday))).toEqual(['home', 'home due', 'work due']);
  });

  test('nest', () => {
    expect(matching(tasks, all(any(inList('Home'), dueToday), notInList('Work')))).toEqual(['home', 'home due']);
    expect(matching(tasks, any(all(inList('Home'), dueToday), all(inList('Work'), { field: 'deadline', op: 'empty' })))).toEqual(['home due', 'work']);
  });

  test('any depth, to the 10 levels that are stored', () => {
    for (let depth = 1; depth <= MAX_GROUP_DEPTH; depth++) expect(matching(tasks, nested(depth, inList('Home'), dueToday))).toEqual(['home due']);
  });

  test('an empty one is skipped, not failed', () => {
    for (const empty of [all(), any(), any(all(), any(any()))]) {
      expect(matching(tasks, empty)).toEqual(everything);
      expect(matching(tasks, all(empty, inList('Home')))).toEqual(['home', 'home due']);
      // It would match every task here if it counted as passed.
      expect(matching(tasks, any(empty, inList('Home')))).toEqual(['home', 'home due']);
    }
  });

  test('groupTest skips them by itself too', () => {
    const [task] = tasks.tasks as CreatedTask[];
    const ctx = {
      dates: new Map(),
      today: Temporal.PlainDate.from('2026-11-18'),
      timeZone: 'UTC',
      tags,
      taggings: [],
      nextUp: new Set<string>(),
    };
    expect(groupTest(any(), ctx)(task as CreatedTask)).toBe(true);
    expect(groupTest(any(all(), inList('Work')), ctx)(task as CreatedTask)).toBe(false);
  });

  test('conditionCount counts the conditions of every level, and no groups', () => {
    expect(conditionCount(all())).toBe(0);
    expect(conditionCount(all(nextUp, any(nextUp, all(nextUp)), any()))).toBe(3);
  });
});

describe('lists and tags that are gone', () => {
  const tasks = input([t('home', { listId: 'Home' }), t('work', { listId: 'Work' })], { taggings: [tagging('home', 'phone')] });
  const without = (gone: string): PresetInput => ({
    ...tasks,
    lists: new Map([...lists].filter(([id]) => id !== gone)),
    tags: new Map([...tags].filter(([id]) => id !== gone)),
  });

  test.each<[string, FilterGroup, string[], string[]]>([
    // The filter; what it shows while Garden or @Errands is there; and while it is gone.
    ['a list in All', all(inList('Garden'), titled('home')), [], ['home']],
    ['a list in Any', any(inList('Garden'), titled('home')), ['home'], ['home']],
    ['"none of" a list in Any', any(notInList('Garden'), titled('home')), ['home', 'work'], ['home']],
    ['a list, alone', all(inList('Garden')), [], ['home', 'work']],
    ['a list, alone in a group', all(any(all(inList('Garden'))), titled('home')), [], ['home']],
    ['a list beside another', all(inList('Garden', 'Home')), ['home'], ['home']],
  ])('%s is skipped until it is restored', (_, filter, there, gone) => {
    expect(matching(tasks, filter)).toEqual(there);
    expect(matching(without('Garden'), filter)).toEqual(gone);
    expect(matching(tasks, filter)).toEqual(there);
  });

  test.each<[string, FilterGroup, string[], string[]]>([
    ['a tag in All', all(tagged('any', 'errands'), titled('home')), [], ['home']],
    ['a tag in Any', any(tagged('none', 'errands'), titled('home')), ['home', 'work'], ['home']],
    ['a tag, alone', any(tagged('all', 'errands')), [], ['home', 'work']],
    ['a tag beside another', all(tagged('all', 'errands', 'phone')), [], ['home']],
  ])('%s is skipped until it is restored', (_, filter, there, gone) => {
    expect(matching(tasks, filter)).toEqual(there);
    expect(matching(without('errands'), filter)).toEqual(gone);
    expect(matching(tasks, filter)).toEqual(there);
  });

  test('activeGroup leaves out what does not count, and the stored filter as it is', () => {
    const stored = all(inList('gone', 'Home'), tagged('any', 'gone'), any(inList('gone'), all()), { field: 'tags', op: 'empty' });
    const before = JSON.stringify(stored);
    expect(activeGroup(stored, records)).toEqual(all(inList('Home'), { field: 'tags', op: 'empty' }));
    expect(JSON.stringify(stored)).toBe(before);
    expect(activeGroup(all(inList('gone'), any(tagged('none', 'gone'))), records)).toBeNull();
    expect(activeGroup(all(), records)).toBeNull();
  });
});

describe('while it is on', () => {
  const tasks = input(
    [
      t('home', { listId: 'Home', schedule: '2026-11-20' }),
      t('blocked', { listId: 'Home', schedule: '2026-11-20' }),
      t('work', { listId: 'Work', schedule: '2026-11-20' }),
      t('done', { listId: 'Home', schedule: '2026-11-20', completedAt: '2026-11-18T09:00:00Z' }),
    ],
    { links: [link('home', 'blocked')] },
  );
  /** Quick filters that alone would hide every task, and blocked ones besides. */
  const quick: Partial<PresetView> = { filterLists: ['Garden'], filterTags: { mode: 'any', tagIds: ['phone'] }, filterDeadline: 'today', filterFits: 'PT5M', showBlocked: false };
  const upcoming = (opts: Partial<PresetView>) =>
    upcomingTasks(tasks, view(opts))
      .days.flatMap((day) => day.entries.map((entry) => entry.task.id))
      .sort();

  test('stored quick filters are ignored, Next up included, on every page', () => {
    const on = { ...quick, filterAdvanced: all(inList('Home')) };
    expect(shown(tasks, quick)).toEqual([]);
    expect(shown(tasks, on)).toEqual(['blocked', 'done', 'home']);
    expect(shown(tasks, { ...on, filterMatch: 'any' })).toEqual(['blocked', 'done', 'home']);
    expect(upcoming(on)).toEqual(['blocked', 'done', 'home']);
    expect(isHiddenHere(tasks, 'all', view(on), 'blocked', 'list')).toBe(false);
    expect(isHiddenHere(tasks, 'all', view(on), 'work', 'list')).toBe(true);
    expect(isHiddenHere(tasks, 'upcoming', view(on), 'blocked', 'list')).toBe(false);
    expect(activeKinds(activeFilters('all', view(on), records))).toEqual([]);
  });

  test('completed and later tasks still have their own toggles, and what it hides is counted', () => {
    const filterAdvanced = any(inList('Home'), nextUp);
    expect(shown(tasks, { filterAdvanced, showCompleted: false })).toEqual(['blocked', 'home', 'work']);
    expect(shown(tasks, { filterAdvanced, showLater: false })).toEqual([]);
    expect(presetTasks(tasks, 'all', view({ filterAdvanced: all(inList('Work')) })).hiddenCount).toBe(3);
    expect(upcomingTasks(tasks, view({ filterAdvanced: all(inList('Work')) })).hiddenCount).toBe(3);
  });

  test('it only narrows the preset', () => {
    expect(shown(tasks, { filterAdvanced: any(inList('Home'), inList('Work')) }, 'list-Work')).toEqual(['work']);
  });

  test('it is on even if nothing in it counts: quick filters stay ignored', () => {
    for (const filterAdvanced of [all(), all(inList('gone'))]) {
      expect(shown(tasks, { ...quick, filterAdvanced })).toEqual(['blocked', 'done', 'home', 'work']);
      expect(upcoming({ ...quick, filterAdvanced })).toEqual(['blocked', 'done', 'home', 'work']);
      expect(isChanged('all', { ...DEFAULT_PRESET_VIEW, filterAdvanced }, defaultPresetView('all'), records)).toBe(true);
    }
  });

  test('the preset is changed', () => {
    expect(isChanged('all', { ...DEFAULT_PRESET_VIEW, filterAdvanced: all(nextUp) }, defaultPresetView('all'), records)).toBe(true);
    expect(isChanged('today', { ...defaultPresetView('today'), filterAdvanced: all(nextUp) }, defaultPresetView('today'), records)).toBe(true);
    expect(isChanged('all', { ...DEFAULT_PRESET_VIEW, filterAdvanced: null }, defaultPresetView('all'), records)).toBe(false);
  });
});

describe('from quick filters', () => {
  const listChoices = [[], ['Home'], ['Home', 'Garden']];
  const tagChoices: (TagFilter | null)[] = [
    null,
    { mode: 'untagged' },
    ...(['any', 'all', 'none'] as const).flatMap((mode): TagFilter[] => [
      { mode, tagIds: ['phone'] },
      { mode, tagIds: ['phone', 'errands'] },
    ]),
  ];

  /** Tasks that differ in everything the quick filters read, mixed so that no two go together throughout. */
  function mixedTasks(): PresetInput {
    const listIds = ['Home', 'Garden', 'Work'];
    const deadlines = [null, '2026-11-17', '2026-11-18', '2026-11-18T09:00+00:00[Europe/London]', '2026-11-25', '2026-11-26', null];
    const tagSets = [[], ['phone'], ['errands2'], ['phone', 'errands'], ['unseen']];
    const durations = [null, 'PT10M', 'PT15M', 'PT1H'];
    const tasks = Array.from({ length: 84 }, (_, i) =>
      t(`t${String(i)}`, {
        listId: listIds[i % 3] as string,
        deadline: deadlines[i % 7] as string | null,
        duration: durations[i % 4] as string | null,
        completedAt: i % 11 === 0 ? '2026-11-18T09:00:00Z' : null,
      }),
    );
    // Every fifth task waits on the one before it.
    const links = tasks.flatMap((task, i) => (i % 5 === 4 ? [link(`t${String(i - 1)}`, task.id)] : []));
    const taggings = tasks.flatMap((task, i) => (tagSets[Math.floor(i / 3) % 5] as string[]).map((id) => tagging(task.id, id)));
    return input(tasks, { links, taggings });
  }

  // A test for each choice of tags, as all of them together take a while.
  test.each(tagChoices)('every combination of them matches the same tasks as a filter, with the tags %j', (filterTags) => {
    const tasks = mixedTasks();
    const seen = new Set<string>();
    for (const filterLists of listChoices)
      for (const filterDeadline of [null, ...DEADLINE_FILTERS])
        for (const filterFits of [null, 'PT15M'])
          for (const filterMatch of ['all', 'any'] as const)
            for (const showBlocked of [true, false]) {
              const quick = { filterLists, filterTags, filterDeadline, filterFits, filterMatch, showBlocked };
              const filterAdvanced = groupOfQuickFilters(activeFilters('all', view(quick), records), !showBlocked);
              const before = shown(tasks, quick);
              expect(matching(tasks, filterAdvanced), JSON.stringify(quick)).toEqual(before);
              seen.add(before.join());
            }
    // They do tell the tasks apart: of the 144 combinations, few show the same tasks.
    expect(seen.size).toBeGreaterThan(75);
  });

  const filters = (opts: Partial<PresetView>) => activeFilters('all', view(opts), records);
  const two: Partial<PresetView> = { filterLists: ['Home'], filterDeadline: 'today' };

  test('All or Any is that of the outermost group', () => {
    expect(groupOfQuickFilters(filters(two), false)).toEqual(all(inList('Home'), dueToday));
    expect(groupOfQuickFilters(filters({ ...two, filterMatch: 'any' }), false)).toEqual(any(inList('Home'), dueToday));
  });

  test('Next up always applies, so under Any the others go into a group beside it', () => {
    expect(groupOfQuickFilters(filters(two), true)).toEqual(all(inList('Home'), dueToday, nextUp));
    expect(groupOfQuickFilters(filters({ ...two, filterMatch: 'any' }), true)).toEqual(all(any(inList('Home'), dueToday), nextUp));
    expect(groupOfQuickFilters(filters({ filterMatch: 'any' }), true)).toEqual(all(nextUp));
  });

  test('lists and tags that are gone are left out, and with none on there is nothing in it', () => {
    expect(groupOfQuickFilters(filters({ filterLists: ['gone', 'Home'], filterTags: { mode: 'any', tagIds: ['gone'] } }), false)).toEqual(all(inList('Home')));
    expect(groupOfQuickFilters(filters({}), false)).toEqual(all());
  });

  test('what it gives can be stored', () => {
    const quick = view({ filterLists: [LIST_ID], filterTags: { mode: 'all', tagIds: [OTHER_ID] }, filterDeadline: 'none', filterFits: 'PT15M', filterMatch: 'any' });
    const group = groupOfQuickFilters(quick, true);
    expect(parseFilterGroup(group)).toEqual(group);
    expect(conditionCount(group)).toBe(5);
  });
});

describe('groupDefaults', () => {
  const defaults = (group: FilterGroup, tagOrder: string[] = []) => groupDefaults(group, tagOrder, records);
  const nothing = { listId: null, tagIds: [] };

  test('gives a list only from "is any of" with one', () => {
    expect(defaults(all(inList('Home')))).toEqual({ listId: 'Home', tagIds: [] });
    expect(defaults(all(inList('Home', 'Garden')))).toEqual(nothing);
    expect(defaults(all(notInList('Home')))).toEqual(nothing);
    expect(defaults(all())).toEqual(nothing);
  });

  test('gives every tag of "all of", the one of "any of", and otherwise none', () => {
    expect(defaults(all(tagged('all', 'phone', 'errands')), ['errands', 'phone']).tagIds).toEqual(['errands', 'phone']);
    expect(defaults(all(tagged('any', 'phone'))).tagIds).toEqual(['phone']);
    expect(defaults(all(tagged('any', 'phone', 'errands')))).toEqual(nothing);
    expect(defaults(all(tagged('none', 'phone')))).toEqual(nothing);
    expect(defaults(all({ field: 'tags', op: 'notEmpty' }))).toEqual(nothing);
  });

  test("of tags with the same title it gives the first in the user's order, in whichever conditions they are", () => {
    for (const op of ['any', 'all'] as const) {
      expect(defaults(all(tagged(op, 'errands', 'errands2')), ['errands2', 'errands']).tagIds).toEqual(['errands2']);
    }
    const apart = all(tagged('any', 'errands'), tagged('all', 'phone', 'errands2'));
    expect(defaults(apart, ['phone', 'errands2', 'errands']).tagIds).toEqual(['phone', 'errands2']);
  });

  test('looks in groups that must match: under All, or with one item', () => {
    expect(defaults(all(inList('Home'), any(dueToday, tagged('any', 'phone'))))).toEqual({ listId: 'Home', tagIds: [] });
    expect(defaults(all(all(inList('Home'), all(tagged('any', 'phone')))))).toEqual({ listId: 'Home', tagIds: ['phone'] });
    expect(defaults(any(inList('Home')))).toEqual({ listId: 'Home', tagIds: [] });
    expect(defaults(all(any(tagged('any', 'phone')), nextUp)).tagIds).toEqual(['phone']);
    expect(defaults(any(inList('Home'), tagged('any', 'phone')))).toEqual(nothing);
    // Not under an "any" group, however deep.
    expect(defaults(any(all(inList('Home')), nextUp))).toEqual(nothing);
  });

  test('two conditions asking for different lists give the first', () => {
    expect(defaults(all(inList('Home', 'Garden'), all(inList('Work')), inList('Home'))).listId).toBe('Work');
  });

  test('leaves out what is gone, before counting what is in a group', () => {
    expect(defaults(all(inList('gone', 'Home'), tagged('any', 'gone', 'phone')))).toEqual({ listId: 'Home', tagIds: ['phone'] });
    expect(defaults(any(inList('Home'), tagged('any', 'gone')))).toEqual({ listId: 'Home', tagIds: [] });
    expect(defaults(all(inList('gone')))).toEqual(nothing);
  });
});

describe('at scale', () => {
  test('2,000 tasks and 50 conditions take under 500 ms, also when all are on what is due', () => {
    const tasks = Array.from({ length: 2000 }, (_, i) => {
      // Each after the next 7 days, so nothing is due.
      const day = String(1 + (i % 28)).padStart(2, '0');
      const at = `2026-12-${day}T18:30-05:00[America/New_York]`;
      return t(`t${String(i)}`, { title: `Task ${String(i)}`, notes: 'Bring the ladder. '.repeat(20), schedule: at, deadline: at, prioritizeDate: at, duration: 'PT15M' });
    });
    const from = input(tasks, { taggings: tasks.map((task) => tagging(task.id, 'phone')) });
    // None is true of any task, and one would be enough, so every condition is tried on each.
    const kinds: FilterCondition[] = [
      inList('Home', 'Garden'),
      tagged('any', 'errands'),
      titled('nowhere'),
      { field: 'notes', op: 'contains', text: 'nowhere' },
      { field: 'effectiveDeadline', op: 'after', day: relative(365) },
      { field: 'deadline', op: 'before', day: relative(-365) },
      { field: 'schedule', op: 'on', day: date('2027-01-01') },
      { field: 'createdAt', op: 'after', day: relative(0) },
      { field: 'duration', op: 'atLeast', duration: 'PT1H' },
      { field: 'effectiveDeadline', op: 'due', within: 'overdue' },
    ];
    const filter = any(...Array.from({ length: 5 }, () => all(any(...kinds))));
    expect(conditionCount(filter)).toBe(50);
    const time = (opts: Partial<PresetView>): number => {
      shown(from, opts); // warm-up
      const start = performance.now();
      shown(from, opts);
      return performance.now() - start;
    };
    expect(matching(from, filter)).toEqual([]);
    expect(time({ filterAdvanced: filter })).toBeLessThan(500);
    const due = any(...Array.from({ length: 50 }, (): FilterCondition => ({ field: 'effectiveDeadline', op: 'due', within: 'week' })));
    expect(matching(from, due)).toEqual([]);
    expect(time({ filterAdvanced: due })).toBeLessThan(500);
  });
});
