import { materialize, type Replica } from '@tdl/sync';
import { DEFAULT_LIST_ICON, DEFAULT_TAG_ICON } from '@tdl/domain';
import { describe, expect, test, vi } from 'vitest';
import enUS from '../i18n/en-US.json';
import { ENTRY_KINDS } from './entry-kinds.ts';

const done = { ok: true, value: undefined };

/** A replica that only records its calls. */
function fakeReplica() {
  const calls = {
    createList: vi.fn().mockResolvedValue({ ok: true, value: 'l1' }),
    createTag: vi.fn().mockResolvedValue({ ok: true, value: 't1' }),
    setListField: vi.fn().mockResolvedValue(done),
    setTagField: vi.fn().mockResolvedValue(done),
  };
  return { calls, replica: calls as unknown as Replica };
}

describe('ENTRY_KINDS', () => {
  test('each opens its own preset, keeps its own order and has its own default icon', () => {
    expect(ENTRY_KINDS.list.presetId('a')).toBe('list-a');
    expect(ENTRY_KINDS.tag.presetId('a')).toBe('tag-a');
    expect(ENTRY_KINDS.list.orderField).toBe('listOrder');
    expect(ENTRY_KINDS.tag.orderField).toBe('tagOrder');
    expect(ENTRY_KINDS.list.defaultIcon).toBe(DEFAULT_LIST_ICON);
    expect(ENTRY_KINDS.tag.defaultIcon).toBe(DEFAULT_TAG_ICON);
  });

  test('each finds, creates and changes its own records', async () => {
    const state = materialize([]);
    const phone = { id: 'a', ownerId: 'u', title: 'Phone', color: '', icon: '', createdAt: '' };
    state.tags.set('a', phone);
    expect(ENTRY_KINDS.tag.find(state, 'a')).toEqual(phone);
    expect(ENTRY_KINDS.list.find(state, 'a')).toBeNull();

    const { calls, replica } = fakeReplica();
    const options = { action: 'act' };
    await ENTRY_KINDS.tag.create(replica, 'Phone', options);
    await ENTRY_KINDS.tag.setField(replica, 'a', 'title', 'Calls', options);
    expect(calls.createTag).toHaveBeenCalledWith({ title: 'Phone' }, options);
    expect(calls.setTagField).toHaveBeenCalledWith('a', 'title', 'Calls', options);
    expect(calls.createList).not.toHaveBeenCalled();
    expect(calls.setListField).not.toHaveBeenCalled();

    await ENTRY_KINDS.list.create(replica, 'Home', options);
    await ENTRY_KINDS.list.setField(replica, 'b', 'color', '#abc', options);
    expect(calls.createList).toHaveBeenCalledWith('Home', options);
    expect(calls.setListField).toHaveBeenCalledWith('b', 'color', '#abc', options);
  });

  test('each says what was done to it', () => {
    const undo: Record<string, string> = enUS.undo;
    for (const { notices } of Object.values(ENTRY_KINDS)) {
      for (const notice of Object.values(notices)) {
        const { key, params } = notice('Phone');
        expect(undo[key.replace(/^undo\./, '')], key).toBeTypeOf('string');
        expect(params).toEqual({ title: 'Phone' });
      }
    }
    expect(ENTRY_KINDS.tag.notices.created('Phone').key).toBe('undo.tagCreated');
    expect(ENTRY_KINDS.list.notices.created('Home').key).toBe('undo.listCreated');
  });

  test('their labels are translated', () => {
    const at = (key: string) =>
      key.split('.').reduce<unknown>((n, k) => (n as Record<string, unknown>)[k], enUS);
    for (const { headingKey, newKey } of Object.values(ENTRY_KINDS)) {
      expect(at(headingKey)).toBeTypeOf('string');
      expect(at(newKey)).toBeTypeOf('string');
    }
  });
});
