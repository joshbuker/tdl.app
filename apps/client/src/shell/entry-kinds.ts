import type { Me, NoticeText } from '@tdl/app-core';
import {
  DEFAULT_LIST_ICON,
  DEFAULT_TAG_ICON,
  listPresetId,
  savedField,
  savedPresetId,
  tagPresetId,
  type Id,
  type PresetId,
  type Validated,
} from '@tdl/domain';
import type { DeviceState, EditOptions, Replica } from '@tdl/sync';
import { renameSaved, type SavedController } from '../forms/saved-presets.ts';
import { notices } from './notices.ts';

// Lists, tags and saved presets work the same way in the sidebar and Browse: a + that adds one,
// dragging or Move up and Move down, renaming in place, and Delete; lists and tags have a colour
// and icon too. This is where they differ, so the components they share (EntrySection and what it
// holds) take a kind instead of being copied.

/** The kinds that are records with a look of their own, and are added in place. */
export type RecordKindName = 'list' | 'tag';
export type EntryKindName = RecordKindName | 'saved';

/** What is changed: a list or tag through the replica, a saved preset, being settings, through the controller. */
export interface EntryWriter {
  controller: SavedController;
  replica: Replica;
}

export interface EntryKind {
  /** The section's heading, and its + (i18n keys). */
  headingKey: string;
  newKey: string;
  /** The account setting that keeps the user's order. */
  orderField: 'listOrder' | 'tagOrder' | 'savedOrder';
  presetId: (id: Id) => PresetId;
  /** The operation behind its title now, which a rename started from it replaces. */
  titleWriter: (replica: Replica, me: Pick<Me, 'userId'>, id: Id) => Id | null;
  /** `basedOn`: what `titleWriter` gave when the typing started. */
  rename: (
    writer: EntryWriter,
    id: Id,
    title: string,
    basedOn: Id | null,
    options: EditOptions,
  ) => Promise<Validated<void>>;
  /** The Undo notice of each change. */
  notices: Record<'renamed' | 'moved', (title: string) => NoticeText>;
}

/** What the components for a look need of a list or a tag. */
export interface EntryRecord {
  id: Id;
  title: string;
  color: string;
  icon: string;
}

export interface RecordKind extends EntryKind {
  /** The icon of one that has none chosen. */
  defaultIcon: string;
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
  notices: Record<'created' | 'renamed' | 'styled' | 'moved', (title: string) => NoticeText>;
}

/** A list or tag is renamed as any of its fields is changed. */
function recordRename(
  type: RecordKindName,
  setField: RecordKind['setField'],
): Pick<EntryKind, 'titleWriter' | 'rename'> {
  return {
    titleWriter: (replica, _me, id) => replica.writer({ type, id }, 'title'),
    rename: ({ replica }, id, title, basedOn, options) =>
      setField(replica, id, 'title', title, { ...options, basedOn: { title: basedOn } }),
  };
}

const setListField: RecordKind['setField'] = (replica, id, field, value, options) =>
  replica.setListField(id, field, value, options);
const setTagField: RecordKind['setField'] = (replica, id, field, value, options) =>
  replica.setTagField(id, field, value, options);

export const ENTRY_KINDS: Record<RecordKindName, RecordKind> & { saved: EntryKind } = {
  list: {
    headingKey: 'layout.lists',
    newKey: 'layout.newList',
    orderField: 'listOrder',
    defaultIcon: DEFAULT_LIST_ICON,
    presetId: listPresetId,
    find: (state, id) => state.lists.get(id) ?? null,
    create: (replica, title, options) => replica.createList(title, options),
    setField: setListField,
    ...recordRename('list', setListField),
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
    setField: setTagField,
    ...recordRename('tag', setTagField),
    notices: {
      created: notices.tagCreated,
      renamed: notices.tagRenamed,
      styled: notices.tagStyled,
      moved: notices.tagMoved,
    },
  },
  saved: {
    headingKey: 'nav.savedFilters',
    newKey: 'nav.newSavedFilter',
    orderField: 'savedOrder',
    presetId: savedPresetId,
    titleWriter: (replica, me, id) =>
      replica.writer({ type: 'settings', id: me.userId }, savedField(id, 'title')),
    rename: ({ controller }, id, title, basedOn, options) =>
      renameSaved(controller, id, title, {
        ...options,
        basedOn: { [savedField(id, 'title')]: basedOn },
      }),
    notices: { renamed: notices.savedRenamed, moved: notices.savedMoved },
  },
};
