import { describe, expect, test } from 'vitest';
import { canEditTag, canSeeTag, canTag, type AccessData } from '../src/access/resolver.ts';
import { validateField } from '../src/fields.ts';
import { newId } from '../src/ids.ts';
import { DEFAULT_LIST_ICON, LIST_ICONS } from '../src/lists.ts';
import type { Tag, Tagging } from '../src/model.ts';
import { listIdOfPreset, listPresetId, presetTasks, type PresetInput } from '../src/presets.ts';
import { DEFAULT_PRESET_VIEW, isPresetId, validateSetting, type PresetView } from '../src/settings.ts';
import { DEFAULT_TAG_ICON, nextUpCountByTag, sameTitle, tagIdOfPreset, tagPresetId, taskIdsWithTagTitle } from '../src/tags.ts';
import { userGraph } from '../src/view.ts';
import { created, grant, link, list } from './fixtures.ts';

const tag = (id: string, title: string, ownerId = 'alice'): Tag => ({ id, ownerId, title, color: '', icon: '' });
const tagging = (taskId: string, tagId: string): Tagging => ({ id: `${taskId}#${tagId}`, taskId, tagId });

describe('sameTitle', () => {
  test('ignores case, and how an accented letter was typed', () => {
    expect(sameTitle('Errands', 'errands')).toBe(true);
    expect(sameTitle('Caf\u00e9', 'CAFE\u0301')).toBe(true);
    expect(sameTitle('Errand', 'Errands')).toBe(false);
  });

  test('composes again what lower-casing leaves apart', () => {
    const greek = '\u03c4\u03b1\u0390\u03b6\u03c9';
    expect(sameTitle(greek, greek.toUpperCase())).toBe(true);
    expect(sameTitle('\u01f0', 'J\u030c')).toBe(true);
  });
});

describe('tag fields', () => {
  test('a title is trimmed, and at most 500 characters', () => {
    expect(validateField('tag', 'title', '  Phone ')).toEqual({ ok: true, value: 'Phone' });
    expect(validateField('tag', 'title', 'x'.repeat(501))).toEqual({ ok: false, errors: [{ field: 'title', code: 'too-long' }] });
    expect(validateField('tag', 'title', ' ')).toEqual({ ok: false, errors: [{ field: 'title', code: 'required' }] });
  });

  test('a colour is a hex code, kept in lower case', () => {
    expect(validateField('tag', 'color', '#ABC')).toEqual({ ok: true, value: '#abc' });
    expect(validateField('tag', 'color', 'red')).toEqual({ ok: false, errors: [{ field: 'color', code: 'invalid' }] });
  });

  test("an icon is one of the lists' icons, the tag among them", () => {
    expect(DEFAULT_TAG_ICON).toBe('tag');
    expect(LIST_ICONS).toContain(DEFAULT_TAG_ICON);
    expect(LIST_ICONS).toContain(DEFAULT_LIST_ICON);
    expect(validateField('tag', 'icon', 'tag')).toEqual({ ok: true, value: 'tag' });
    expect(validateField('tag', 'icon', 'rocket')).toEqual({ ok: false, errors: [{ field: 'icon', code: 'invalid' }] });
  });

  test('has no other field', () => {
    for (const field of ['ownerId', 'editorsCanShare', 'notes']) {
      expect(validateField('tag', field, 'x')).toEqual({ ok: false, errors: [{ field, code: 'unknown-field' }] });
    }
  });
});

describe('tag presets', () => {
  const id = newId();

  test('tag- and a tag ID is a preset, with its own settings', () => {
    expect(tagPresetId(id)).toBe(`tag-${id}`);
    expect(isPresetId(`tag-${id}`)).toBe(true);
    expect(isPresetId('tag-x')).toBe(false);
    expect(validateSetting(`preset.tag-${id}.page`, 'list')).toEqual({ ok: true, value: 'list' });
  });

  test('a tag preset has no list, and a list preset no tag', () => {
    expect(tagIdOfPreset(tagPresetId(id))).toBe(id);
    expect(listIdOfPreset(tagPresetId(id))).toBeNull();
    expect(tagIdOfPreset(listPresetId(id))).toBeNull();
    expect(tagIdOfPreset('inbox')).toBeNull();
  });
});

// Today is Wednesday 2026-11-18 in London.
const view = (opts: Partial<PresetView> = {}): PresetView => ({ ...DEFAULT_PRESET_VIEW, showCompleted: true, ...opts });
const tasks = [
  created('Buy milk', '2026-01-01T00:00:00Z', { listId: 'Inbox' }),
  created('Post letter', '2026-01-02T00:00:00Z', { listId: 'Town' }),
  created('Return book', '2026-01-03T00:00:00Z', { listId: 'Town', completedAt: '2026-02-01T00:00:00Z' }),
  created('Collect parcel', '2026-01-04T00:00:00Z', { listId: 'Town' }),
  created('Book holiday', '2026-01-05T00:00:00Z', { listId: 'Town', schedule: '2026-11-25' }),
  created('Paint fence', '2026-01-06T00:00:00Z', { listId: 'House' }),
  created('Secret', '2026-01-07T00:00:00Z', { listId: 'Private' }),
];
const lists = [list('Inbox', 'alice'), list('Town', 'alice'), list('House', 'bob'), list('Private', 'bob')];
const links = [link('Post letter', 'Collect parcel')];
const tags = new Map([tag('errands', 'Errands'), tag('errands2', 'errands'), tag('phone', 'Phone'), tag('unused', 'Unused')].map((t) => [t.id, t]));
const taggings = [
  tagging('Buy milk', 'errands'),
  { ...tagging('Buy milk', 'errands'), id: 'again' },
  tagging('Post letter', 'errands2'),
  tagging('Return book', 'errands'),
  tagging('Collect parcel', 'errands'),
  tagging('Book holiday', 'errands'),
  tagging('Secret', 'errands'),
  tagging('Paint fence', 'phone'),
];

const input: PresetInput = {
  access: {
    lists: new Map(lists.map((l) => [l.id, l])),
    tasks: new Map(tasks.map((t) => [t.id, t])),
    grants: [grant('alice', 'list', 'House')],
  },
  lists: new Map(lists.map((l) => [l.id, l])),
  tasks,
  links,
  userId: 'alice',
  defaultListId: 'Inbox',
  timeZone: 'Europe/London',
  now: Temporal.Instant.from('2026-11-18T12:00:00Z'),
  tags,
  taggings,
};

const ids = (tagId: string, opts: Partial<PresetView> = {}) => presetTasks(input, `tag-${tagId}`, view(opts)).tasks.map((t) => t.id);

describe("a tag's tasks", () => {
  test('come from any list, for every tag with the same title, each once', () => {
    const all = ['Buy milk', 'Post letter', 'Collect parcel', 'Book holiday', 'Return book'];
    expect(ids('errands')).toEqual(all);
    expect(ids('errands2')).toEqual(all);
    expect(ids('phone')).toEqual(['Paint fence']);
  });

  test("leave out a task the user can't see any more", () => {
    expect(ids('errands')).not.toContain('Secret');
    expect(presetTasks(input, 'tag-errands', view()).hiddenCount).toBe(0);
  });

  test('are none for a tag that is gone, and when no tags are passed', () => {
    expect(ids('gone')).toEqual([]);
    const without: PresetInput = { ...input };
    delete without.tags;
    delete without.taggings;
    expect(presetTasks(without, 'tag-errands', view()).tasks).toEqual([]);
  });

  test('follow the show and hide toggles', () => {
    expect(ids('errands', { showCompleted: false })).not.toContain('Return book');
    expect(ids('errands', { showBlocked: false })).not.toContain('Collect parcel');
    expect(ids('errands', { showLater: false })).not.toContain('Book holiday');
    expect(presetTasks(input, 'tag-errands', view({ showCompleted: false, showBlocked: false, showLater: false })).hiddenCount).toBe(3);
  });

  test('are those tagged with the same title', () => {
    expect(taskIdsWithTagTitle('phone', tags, taggings)).toEqual(new Set(['Paint fence']));
    expect(taskIdsWithTagTitle('unused', tags, taggings)).toEqual(new Set());
    expect(taskIdsWithTagTitle('gone', tags, taggings)).toEqual(new Set());
  });
});

describe('nextUpCountByTag', () => {
  test("is the number of next-up tasks on each tag's page, without tags that have none", () => {
    const g = userGraph(input.access, tasks, links, 'alice');
    const counts = nextUpCountByTag(g, tags, taggings.values());
    for (const tagId of tags.keys()) {
      const result = presetTasks(input, `tag-${tagId}`, view());
      expect(counts.get(tagId) ?? 0).toBe(result.tasks.filter((t) => result.nextUp.has(t.id)).length);
    }
    expect(counts).toEqual(new Map([['errands', 3], ['errands2', 3], ['phone', 1]]));
  });
});

describe('who may use a tag', () => {
  const data: AccessData = {
    lists: new Map([['House', list('House', 'bob')]]),
    tasks: new Map([['Paint fence', { id: 'Paint fence', listId: 'House' }]]),
    grants: [grant('alice', 'list', 'House', 'editor'), grant('carol', 'list', 'House', 'viewer')],
    tags: new Map([
      ['hers', { ownerId: 'alice' }],
      ['his', { ownerId: 'bob' }],
      ['carols', { ownerId: 'carol' }],
    ]),
  };

  test('only its owner sees and changes it, whatever the role on tasks', () => {
    expect(canSeeTag(data, 'alice', 'hers')).toBe(true);
    expect(canEditTag(data, 'alice', 'hers')).toBe(true);
    expect(canSeeTag(data, 'bob', 'hers')).toBe(false);
    expect(canEditTag(data, 'bob', 'hers')).toBe(false);
    expect(canSeeTag(data, 'alice', 'gone')).toBe(false);
    expect(canEditTag(data, 'alice', 'gone')).toBe(false);
    expect(canSeeTag({ lists: data.lists, tasks: data.tasks, grants: data.grants }, 'alice', 'hers')).toBe(false);
  });

  test('tagging needs edit on the task and seeing the tag', () => {
    expect(canTag(data, 'alice', 'Paint fence', 'hers')).toBe(true);
    expect(canTag(data, 'bob', 'Paint fence', 'his')).toBe(true);
    expect(canTag(data, 'carol', 'Paint fence', 'carols')).toBe(false);
    expect(canTag(data, 'alice', 'Paint fence', 'his')).toBe(false);
    expect(canTag(data, 'bob', 'Paint fence', 'hers')).toBe(false);
    expect(canTag(data, 'alice', 'gone', 'hers')).toBe(false);
  });
});
