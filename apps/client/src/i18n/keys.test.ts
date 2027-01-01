import {
  PAGES,
  type BuiltInPreset,
  type FieldError,
  type LinkRejection,
  type Role,
} from '@tdl/domain';
import { pushResultSchema, type ReplicaStatus } from '@tdl/sync';
import { describe, expect, test } from 'vitest';

import { ACTIVITY_KEYS } from '../display/activity/lines.ts';
import { SECTION_KEYS } from '../display/activity/section.ts';
import { ADVANCED_FILTER_KEYS } from '../display/advanced-filter-display.ts';
import { CANT_LINK_KEYS } from '../display/create-display.ts';
import { FILTER_KEYS } from '../display/filter-display.ts';
import { EMPTY_MESSAGE_KEYS, NOT_FOUND_KEYS } from '../display/preset-display.ts';
import {
  SETTING_CHOICES,
  SETTINGS_CATEGORIES,
  unknownPresetKey,
} from '../display/settings-display.ts';
import { HISTORY_PEOPLE_KEYS, SHARE_PEOPLE_KEYS } from '../display/sharing-display.ts';
import { RECURRENCE_KEYS } from '../display/recurrence-text.ts';
import { TYPED_REPEAT_KEY } from '../forms/date-picker.ts';
import { REPEAT_MENU_KEYS } from '../forms/repeat-picker.ts';
import { FILTER_FULL_KEY } from '../forms/setting-changes.ts';
import { SORT_TEXT_KEYS } from '../display/sort-display.ts';
import { SETTING_TITLE_KEY } from '../display/sync-display.ts';
import { NOT_SAVED_IN_TRASH_KEY } from '../display/task-detail-display.ts';
import { TITLE_PART_KEYS } from '../display/title-parts.ts';
import { TRASH_CANT_RESTORE_KEYS, TRASH_PEOPLE_KEYS } from '../display/trash-display.ts';
import { TREE_ROW_KEYS } from '../display/tree-display.ts';
import { colorError } from '../forms/list-style.ts';
import { NOTICE_KEYS } from '../shell/notices.ts';
import enUS from './en-US.json';

// Codes from unions that exist only as types are listed as object keys: `satisfies Record<…>`
// fails typecheck when the union gains a code the list lacks, or the list has one it doesn't.
const fieldErrorCodes = Object.keys({
  required: true,
  invalid: true,
  'unknown-field': true,
  'too-short': true,
  'too-long': true,
  whitespace: true,
  uppercase: true,
  taken: true,
  'already-shared': true,
  forbidden: true,
  'not-found': true,
  linked: true,
  recurring: true,
  'recurrence-not-allowed': true,
} satisfies Record<FieldError['code'], true>);

const linkRejectionCodes = Object.keys({
  self: true,
  'not-editable': true,
  recurring: true,
  exists: true,
  cycle: true,
  redundant: true,
} satisfies Record<LinkRejection['code'], true>);

const replicaStatuses = Object.keys({
  ok: true,
  offline: true,
  'logged-out': true,
  revoked: true,
  stuck: true,
  'app-outdated': true,
  'server-outdated': true,
} satisfies Record<ReplicaStatus, true>);

const roles = Object.keys({
  owner: true,
  editor: true,
  commenter: true,
  viewer: true,
} satisfies Record<Role, true>);

const builtInPresets = Object.keys({
  inbox: true,
  today: true,
  upcoming: true,
  shared: true,
  all: true,
} satisfies Record<BuiltInPreset, true>);

const pushRejectionCodes = pushResultSchema.options[1].shape.code.options;

// `ApiError.code` is a plain string: these are the codes the server's routes send
// (apps/server/src), plus app-core's own `unknown` (no error body) and `different-user`, and the
// client's `network` (the server can't be reached).
const apiErrorCodes = [
  'bad-request',
  'different-user',
  'duplicate-link',
  'forbidden',
  'internal-error',
  'invalid',
  'invalid-credentials',
  'invalid-origin',
  'network',
  'not-found',
  'protocol-mismatch',
  'rate-limited',
  'session-expired',
  'session-revoked',
  'unknown',
];

const errors: Record<string, string> = enUS.errors;
const status: Record<string, string> = enUS.status;
const roleNames: Record<string, string> = enUS.share.roles;
const presetNames: Record<string, string> = enUS.presets;
const pageNames: Record<string, string> = enUS.pages;
const emptyMessages: Record<string, string> = enUS.empty;
const categoryNames: Record<string, string> = enUS.settings.categories;
const deviceNames: Record<string, string> = enUS.settings.device;

/** The message at a dotted key, or undefined. */
function messageAt(key: string): unknown {
  return key
    .split('.')
    .reduce<unknown>(
      (node, part) =>
        typeof node === 'object' && node !== null
          ? (node as Record<string, unknown>)[part]
          : undefined,
      enUS,
    );
}

describe('translation keys', () => {
  test.each([
    ...new Set([
      ...fieldErrorCodes,
      ...linkRejectionCodes,
      ...pushRejectionCodes,
      ...apiErrorCodes,
    ]),
  ])('errors.%s exists', (code) => {
    expect(errors[code]).toBeTypeOf('string');
  });

  test.each(roles)('share.roles.%s exists', (role) => {
    expect(roleNames[role]).toBeTypeOf('string');
  });

  test.each(builtInPresets)('presets.%s exists', (preset) => {
    expect(presetNames[preset]).toBeTypeOf('string');
  });

  test.each(PAGES)('pages.%s exists', (page) => {
    expect(pageNames[page]).toBeTypeOf('string');
  });

  test.each(Object.values(EMPTY_MESSAGE_KEYS))('%s exists', (key) => {
    expect(emptyMessages[key.replace(/^empty\./, '')]).toBeTypeOf('string');
  });

  test.each([...Object.values(SHARE_PEOPLE_KEYS), ...Object.values(HISTORY_PEOPLE_KEYS)])(
    '%s exists',
    (key) => {
      expect(messageAt(key)).toBeTypeOf('string');
    },
  );

  test.each([...Object.values(TRASH_PEOPLE_KEYS), ...Object.values(TRASH_CANT_RESTORE_KEYS)])(
    '%s exists',
    (key) => {
      expect(messageAt(key)).toBeTypeOf('string');
    },
  );

  test(`${NOT_SAVED_IN_TRASH_KEY} exists`, () => {
    expect(messageAt(NOT_SAVED_IN_TRASH_KEY)).toBeTypeOf('string');
  });

  test.each(['today', 'thisWeek', 'earlier'])('trash.groups.%s exists', (key) => {
    expect(messageAt(`trash.groups.${key}`)).toBeTypeOf('string');
  });

  test.each([...FILTER_KEYS, FILTER_FULL_KEY])('%s exists', (key) => {
    expect(messageAt(key)).toBeTypeOf('string');
  });

  test.each(ADVANCED_FILTER_KEYS)('%s exists', (key) => {
    expect(messageAt(key)).toBeTypeOf('string');
  });

  test.each(SORT_TEXT_KEYS)('%s exists', (key) => {
    expect(messageAt(key)).toBeTypeOf('string');
  });

  test.each(CANT_LINK_KEYS)('%s exists', (key) => {
    expect(messageAt(key)).toBeTypeOf('string');
  });

  // The last ones are named by display/notes-diff.ts and NotesChange.vue.
  test.each([
    ...ACTIVITY_KEYS,
    ...SECTION_KEYS,
    'activity.added',
    'activity.removed',
    'activity.copyOld',
    'activity.copyVersion',
  ])('%s exists', (key) => {
    expect(messageAt(key)).toBeTypeOf('string');
  });

  test.each(RECURRENCE_KEYS)('%s exists', (key) => {
    expect(messageAt(key)).toBeTypeOf('string');
  });

  test.each([...REPEAT_MENU_KEYS, TYPED_REPEAT_KEY])('%s exists', (key) => {
    expect(messageAt(key)).toBeTypeOf('string');
  });

  test.each(TITLE_PART_KEYS)('%s exists', (key) => {
    expect(messageAt(key)).toBeTypeOf('string');
  });

  test.each(TREE_ROW_KEYS)('%s exists', (key) => {
    expect(messageAt(key)).toBeTypeOf('string');
  });

  test.each(NOTICE_KEYS)('%s exists', (key) => {
    expect(messageAt(key)).toBeTypeOf('string');
  });

  test.each(['title', 'message', 'leave', 'stay'])('closeWarning.%s exists', (key) => {
    expect(messageAt(`closeWarning.${key}`)).toBeTypeOf('string');
  });

  test("a list color's error exists", () => {
    expect(messageAt(colorError('red') ?? '')).toBeTypeOf('string');
  });

  test(`${SETTING_TITLE_KEY} exists`, () => {
    expect(messageAt(SETTING_TITLE_KEY)).toBeTypeOf('string');
  });

  test.each(SETTINGS_CATEGORIES.map((c) => c.labelKey))('%s exists', (key) => {
    expect(categoryNames[key.replace(/^settings\.categories\./, '')]).toBeTypeOf('string');
  });

  test.each([
    unknownPresetKey('list-gone'),
    unknownPresetKey('tag-gone'),
    unknownPresetKey('saved-gone'),
    ...Object.values(NOT_FOUND_KEYS),
    // The key presetChoiceLabel gives a tag's name.
    'settings.navigation.savedName',
    'settings.navigation.tagName',
  ])('%s exists', (key) => {
    expect(messageAt(key)).toBeTypeOf('string');
  });

  // The keys deviceDescription gives.
  test.each(['browser', 'desktop', 'android', 'unknown'])('settings.device.%s exists', (key) => {
    expect(deviceNames[key]).toBeTypeOf('string');
  });

  test.each(Object.values(SETTING_CHOICES).flatMap((choices) => choices.map((c) => c.labelKey)))(
    '%s exists',
    (key) => {
      expect(messageAt(key)).toBeTypeOf('string');
    },
  );

  test.each(replicaStatuses)('status.%s exists', (replicaStatus) => {
    expect(status[replicaStatus]).toBeTypeOf('string');
  });
});
