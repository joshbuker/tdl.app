import type { Validated } from '@tdl/domain';
import { describe, expect, test } from 'vitest';
import { tagDeletionError } from './delete-tag.ts';

const phone = {
  id: 'phone',
  ownerId: 'me',
  title: 'Phone',
  color: '',
  icon: '',
  createdAt: '2026-12-28T00:00:00.000Z',
};
const refused: Validated<void> = { ok: false, errors: [{ field: 'tagId', code: 'forbidden' }] };

describe('tagDeletionError', () => {
  test('none once the tag is deleted', () => {
    expect(
      tagDeletionError({ tags: new Map() }, 'phone', { ok: true, value: undefined }),
    ).toBeNull();
  });

  test('none if it was already gone, as when another device deleted it while this one asked', () => {
    expect(tagDeletionError({ tags: new Map() }, 'phone', refused)).toBeNull();
  });

  test("says why a tag that is still there wasn't deleted", () => {
    expect(tagDeletionError({ tags: new Map([['phone', phone]]) }, 'phone', refused)).toBe(
      'errors.forbidden',
    );
  });
});
