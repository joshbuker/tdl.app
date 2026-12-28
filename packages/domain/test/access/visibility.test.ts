import { describe, expect, test } from 'vitest';
import { audienceOf, trashMarkAudienceOf, trashMarkChange, trashMarkLists, visibilityChange, visibleRecords } from '../../src/access/visibility.ts';
import type { AccessData } from '../../src/access/resolver.ts';
import type { Grant, List } from '../../src/model.ts';

const house: List = { id: 'House', ownerId: 'alice', title: 'House', color: '', icon: '', editorsCanShare: false };
const grants: Grant[] = [
  { id: 'g1', userId: 'bob', target: { kind: 'list', id: 'House' }, role: 'editor' },
  { id: 'g2', userId: 'carol', target: { kind: 'task', id: 'Paint fence' }, role: 'viewer' },
];
const data: AccessData = {
  lists: new Map([['House', house]]),
  tasks: new Map([
    ['Paint fence', { id: 'Paint fence', listId: 'House' }],
    ['Fix roof', { id: 'Fix roof', listId: 'House' }],
  ]),
  grants,
};
const links = [{ id: 'l1', prerequisiteId: 'Paint fence', postrequisiteId: 'Fix roof' }];

describe('visibleRecords', () => {
  test('a task grantee sees only the task and their own grant', () => {
    const v = visibleRecords(data, links, 'carol');
    expect(v.tasks).toEqual(new Set(['Paint fence']));
    expect(v.links).toEqual(new Set());
    expect(v.lists).toEqual(new Set());
    expect(v.grants).toEqual(new Set(['g2']));
  });

  test('the owner sees everything, including all grants on their list and its tasks', () => {
    const v = visibleRecords(data, links, 'alice');
    expect(v.lists).toEqual(new Set(['House']));
    expect(v.tasks).toEqual(new Set(['Paint fence', 'Fix roof']));
    expect(v.links).toEqual(new Set(['l1']));
    expect(v.grants).toEqual(new Set(['g1', 'g2']));
  });

  test('a list grantee sees the list, tasks, links and only their own grant', () => {
    const v = visibleRecords(data, links, 'bob');
    expect(v.lists).toEqual(new Set(['House']));
    expect(v.links).toEqual(new Set(['l1']));
    expect(v.grants).toEqual(new Set(['g1']));
  });
});

describe('audienceOf', () => {
  test('a task', () => {
    expect(audienceOf(data, links, { type: 'task', id: 'Fix roof' })).toEqual(new Set(['alice', 'bob']));
  });
  test('a link', () => {
    expect(audienceOf(data, links, { type: 'link', id: 'l1' })).toEqual(new Set(['alice', 'bob']));
  });
  test('a grant', () => {
    expect(audienceOf(data, links, { type: 'grant', id: 'g2' })).toEqual(new Set(['alice', 'carol']));
  });
  test('a list', () => {
    expect(audienceOf(data, links, { type: 'list', id: 'House' })).toEqual(new Set(['alice', 'bob']));
  });
});

describe('visibilityChange', () => {
  const garden: List = { id: 'Garden', ownerId: 'alice', title: 'Garden', color: '', icon: '', editorsCanShare: false };
  const twoLinks = [...links, { id: 'l0', prerequisiteId: 'Fix roof', postrequisiteId: 'Paint fence' }];
  const withoutBob: AccessData = { ...data, grants: grants.filter((g) => g.id !== 'g1') };

  test('losing a list grant forgets grants and links, then tasks by id, then the list', () => {
    expect(visibilityChange(data, withoutBob, twoLinks, 'bob')).toEqual({
      gained: [],
      lost: [
        { type: 'grant', id: 'g1' },
        { type: 'link', id: 'l0' },
        { type: 'link', id: 'l1' },
        { type: 'task', id: 'Fix roof' },
        { type: 'task', id: 'Paint fence' },
        { type: 'list', id: 'House' },
      ],
    });
  });

  test('gaining a list grant gains everything the grant reveals', () => {
    const { gained, lost } = visibilityChange(withoutBob, data, twoLinks, 'bob');
    expect(lost).toEqual([]);
    expect(new Set(gained.map((r) => `${r.type} ${r.id}`))).toEqual(
      new Set(['grant g1', 'link l0', 'link l1', 'task Fix roof', 'task Paint fence', 'list House']),
    );
  });

  test('a task moved to a private list is lost with its links, and the list stays', () => {
    const moved: AccessData = {
      ...data,
      lists: new Map([...data.lists, ['Garden', garden]]),
      tasks: new Map([...data.tasks, ['Paint fence', { id: 'Paint fence', listId: 'Garden' }]]),
    };
    expect(visibilityChange(data, moved, links, 'bob')).toEqual({
      gained: [],
      lost: [
        { type: 'link', id: 'l1' },
        { type: 'task', id: 'Paint fence' },
      ],
    });
  });

  test('nothing changes for someone whose view is the same', () => {
    expect(visibilityChange(data, withoutBob, links, 'carol')).toEqual({ gained: [], lost: [] });
  });
});

describe('subtasks', () => {
  const withSubtasks: AccessData = {
    ...data,
    subtasks: new Map([
      ['s1', { taskId: 'Paint fence' }],
      ['s2', { taskId: 'Fix roof' }],
    ]),
  };

  test('a subtask is visible exactly when its task is', () => {
    expect(visibleRecords(withSubtasks, links, 'carol').subtasks).toEqual(new Set(['s1']));
    expect(visibleRecords(withSubtasks, links, 'bob').subtasks).toEqual(new Set(['s1', 's2']));
    expect(visibleRecords(data, links, 'bob').subtasks).toEqual(new Set());
  });

  test("a subtask's audience is its task's", () => {
    expect(audienceOf(withSubtasks, links, { type: 'subtask', id: 's1' })).toEqual(new Set(['alice', 'bob', 'carol']));
    expect(audienceOf(withSubtasks, links, { type: 'subtask', id: 's2' })).toEqual(new Set(['alice', 'bob']));
  });

  test('losing a task forgets its subtasks before it', () => {
    const withoutCarol: AccessData = { ...withSubtasks, grants: grants.filter((g) => g.id !== 'g2') };
    expect(visibilityChange(withSubtasks, withoutCarol, links, 'carol')).toEqual({
      gained: [],
      lost: [
        { type: 'grant', id: 'g2' },
        { type: 'subtask', id: 's1' },
        { type: 'task', id: 'Paint fence' },
      ],
    });
    expect(visibilityChange(withoutCarol, withSubtasks, links, 'carol').gained).toContainEqual({ type: 'subtask', id: 's1' });
  });
});

describe("a list's trash marks", () => {
  test('go to everyone who sees the list or one of its tasks', () => {
    expect(trashMarkAudienceOf(data, 'House')).toEqual(new Set(['alice', 'bob', 'carol']));
  });

  test('a task grantee holds the marks of the lists of the tasks they see, but not of lists they see', () => {
    expect(trashMarkLists(data, 'carol')).toEqual(new Set(['House']));
    expect(trashMarkLists(data, 'bob')).toEqual(new Set());
  });

  test('a grant gains the marks, a revoke loses them, and losing the list but keeping a task gains them again', () => {
    const none: AccessData = { ...data, grants: [] };
    expect(trashMarkChange(none, data, 'carol')).toEqual({ gained: ['House'], lost: [] });
    expect(trashMarkChange(data, none, 'carol')).toEqual({ gained: [], lost: ['House'] });
    const both: AccessData = { ...data, grants: [...grants, { id: 'g3', userId: 'carol', target: { kind: 'list', id: 'House' }, role: 'viewer' }] };
    // The list's own `forget` drops its marks, so they come again.
    expect(trashMarkChange(both, data, 'carol')).toEqual({ gained: ['House'], lost: [] });
    // Seeing the list again brings its whole history, marks included.
    expect(trashMarkChange(data, both, 'carol')).toEqual({ gained: [], lost: [] });
  });
});

describe('tags and taggings', () => {
  // alice edits bob's list, and carol sees one task of it: alice's tag is on that task.
  const shared: AccessData = {
    lists: new Map([['House', { ...house, ownerId: 'bob' }]]),
    tasks: data.tasks,
    grants: [
      { id: 'g1', userId: 'alice', target: { kind: 'list', id: 'House' }, role: 'editor' },
      { id: 'g2', userId: 'carol', target: { kind: 'task', id: 'Paint fence' }, role: 'viewer' },
    ],
    tags: new Map([['weekend', { ownerId: 'alice' }]]),
    taggings: new Map([['tg1', { taskId: 'Paint fence', tagId: 'weekend' }]]),
  };
  const withoutAlice: AccessData = { ...shared, grants: shared.grants.filter((g) => g.userId !== 'alice') };

  test("only the tag's owner sees it and its tagging", () => {
    const hers = visibleRecords(shared, links, 'alice');
    expect(hers.tags).toEqual(new Set(['weekend']));
    expect(hers.taggings).toEqual(new Set(['tg1']));
    for (const other of ['bob', 'carol']) {
      const theirs = visibleRecords(shared, links, other);
      expect(theirs.tasks).toContain('Paint fence');
      expect(theirs.tags).toEqual(new Set());
      expect(theirs.taggings).toEqual(new Set());
    }
    expect(audienceOf(shared, links, { type: 'tag', id: 'weekend' })).toEqual(new Set(['alice']));
    expect(audienceOf(shared, links, { type: 'tagging', id: 'tg1' })).toEqual(new Set(['alice']));
  });

  test("a tag's owner is found without a list or grant in the data", () => {
    const only: AccessData = { ...data, tags: new Map([['weekend', { ownerId: 'dave' }]]) };
    expect(audienceOf(only, links, { type: 'tag', id: 'weekend' })).toEqual(new Set(['dave']));
  });

  test("a tagging of someone else's tag, or of no tag, is nobody's", () => {
    const stray: AccessData = { ...shared, tags: new Map() };
    expect(visibleRecords(stray, links, 'alice').taggings).toEqual(new Set());
    expect(audienceOf(stray, links, { type: 'tagging', id: 'tg1' })).toEqual(new Set());
  });

  test('losing a task forgets its tagging before it, and keeps the tag', () => {
    expect(visibilityChange(shared, withoutAlice, links, 'alice').lost).toEqual([
      { type: 'grant', id: 'g1' },
      { type: 'link', id: 'l1' },
      { type: 'tagging', id: 'tg1' },
      { type: 'task', id: 'Fix roof' },
      { type: 'task', id: 'Paint fence' },
      { type: 'list', id: 'House' },
    ]);
    expect(visibilityChange(withoutAlice, shared, links, 'alice').gained).toContainEqual({ type: 'tagging', id: 'tg1' });
    expect(visibilityChange(withoutAlice, shared, links, 'alice').gained).not.toContainEqual({ type: 'tag', id: 'weekend' });
  });

  test('a deleted tag is forgotten after its tagging', () => {
    const deleted: AccessData = { ...shared, tags: new Map(), taggings: new Map() };
    expect(visibilityChange(shared, deleted, links, 'alice').lost).toEqual([
      { type: 'tagging', id: 'tg1' },
      { type: 'tag', id: 'weekend' },
    ]);
    expect(visibilityChange(shared, deleted, links, 'bob')).toEqual({ gained: [], lost: [] });
  });
});
