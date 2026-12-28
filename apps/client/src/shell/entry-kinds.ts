import type { NoticeText } from '@tdl/app-core';
import {
  DEFAULT_LIST_ICON,
  DEFAULT_TAG_ICON,
  listPresetId,
  tagPresetId,
  type Id,
  type PresetId,
  type Validated,
} from '@tdl/domain';
import type { DeviceState, EditOptions, Replica } from '@tdl/sync';
import { notices } from './notices.ts';

// Lists and tags work the same way in the sidebar and Browse: a + that adds one in place, dragging
// or Move up and Move down, renaming in place, and a colour and icon. This is where they differ, so
// the components they share (EntrySection and what it holds) take a kind instead of being copied.

export type EntryKindName = 'list' | 'tag';

/** What those components need of a list or a tag. */
export interface EntryRecord {
  id: Id;
  title: string;
  color: string;
  icon: string;
}

export interface EntryKind {
  /** The section's heading, and its + (i18n keys). */
  headingKey: string;
  newKey: string;
  /** The account setting that keeps the user's order. */
  orderField: 'listOrder' | 'tagOrder';
  /** The icon of one that has none chosen. */
  defaultIcon: string;
  presetId: (id: Id) => PresetId;
  /** The list or tag as it is on the device, or null when it isn't there. */
  find: (state: DeviceState, id: Id) => EntryRecord | null;
  create: (replica: Replica, title: string, options: EditOptions) => Promise<Validated<Id>>;
  setField: (
    replica: Replica,
    id: Id,
    field: 'title' | 'color' | 'icon',
    value: string,
    options: EditOptions,
  ) => Promise<Validated<void>>;
  /** The Undo notice of each change. */
  notices: Record<'created' | 'renamed' | 'styled' | 'moved', (title: string) => NoticeText>;
}

export const ENTRY_KINDS: Record<EntryKindName, EntryKind> = {
  list: {
    headingKey: 'layout.lists',
    newKey: 'layout.newList',
    orderField: 'listOrder',
    defaultIcon: DEFAULT_LIST_ICON,
    presetId: listPresetId,
    find: (state, id) => state.lists.get(id) ?? null,
    create: (replica, title, options) => replica.createList(title, options),
    setField: (replica, id, field, value, options) =>
      replica.setListField(id, field, value, options),
    notices: {
      created: notices.listCreated,
      renamed: notices.listRenamed,
      styled: notices.listStyled,
      moved: notices.listMoved,
    },
  },
  tag: {
    headingKey: 'nav.tags',
    newKey: 'nav.newTag',
    orderField: 'tagOrder',
    defaultIcon: DEFAULT_TAG_ICON,
    presetId: tagPresetId,
    find: (state, id) => state.tags.get(id) ?? null,
    create: (replica, title, options) => replica.createTag({ title }, options),
    setField: (replica, id, field, value, options) =>
      replica.setTagField(id, field, value, options),
    notices: {
      created: notices.tagCreated,
      renamed: notices.tagRenamed,
      styled: notices.tagStyled,
      moved: notices.tagMoved,
    },
  },
};
