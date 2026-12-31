import { ApiError, type HeldRequest } from '@tdl/app-core';
import { NetworkError } from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import { ErrorNotices, errorNoticeOf, noticeOf, notices } from './notices.ts';

describe('noticeOf', () => {
  test("a held edit's notice", () => {
    const notice = notices.completed('Buy milk');
    expect(noticeOf({ kind: 'edit', action: 'a1', notice })).toEqual({
      key: 'undo.completed',
      params: { title: 'Buy milk' },
    });
  });

  test("a held request's notice", () => {
    const notice = notices.invited('bob');
    const request: HeldRequest = { kind: 'removeGrants', grantIds: [] };
    expect(noticeOf({ kind: 'request', request, notice })).toEqual({
      key: 'undo.invited',
      params: { username: 'bob' },
    });
  });
});

describe('notices', () => {
  test('a deleted task, and a deleted list with how many tasks went with it', () => {
    expect(notices.taskDeleted('Buy milk')).toEqual({
      key: 'undo.taskDeleted',
      params: { title: 'Buy milk' },
    });
    expect(notices.listDeleted('Groceries', 3)).toEqual({
      key: 'undo.listDeleted',
      params: { title: 'Groceries', count: '3' },
    });
  });

  test('details typed in a title, saved, or refused as the dialog closed, with the reason', () => {
    expect(notices.taskChanged('Buy milk')).toEqual({
      key: 'undo.taskChanged',
      params: { title: 'Buy milk' },
    });
    expect(notices.titleNotSaved('Buy milk', 'errors.linked')).toEqual({
      key: 'notices.titleNotSaved',
      params: { title: 'Buy milk' },
      more: 'errors.linked',
    });
  });

  test("the default list can't be deleted: an error notice naming it", () => {
    expect(notices.defaultListNotDeleted('Inbox')).toEqual({
      key: 'notices.defaultListNotDeleted',
      params: { title: 'Inbox' },
    });
  });

  test('restoring from the Trash: one item by its title, several by how many', () => {
    expect(notices.restored('Buy milk')).toEqual({
      key: 'notices.restored',
      params: { title: 'Buy milk' },
    });
    expect(notices.restoredWithList('Buy milk', 'Groceries')).toEqual({
      key: 'notices.restoredWithList',
      params: { title: 'Buy milk', list: 'Groceries' },
    });
    expect(notices.restoredCount(2)).toEqual({
      key: 'notices.restoredCount',
      params: { count: '2' },
    });
  });
});

describe('errorNoticeOf', () => {
  test('an invite to an unknown username says there is no such account', () => {
    const error = new ApiError(422, 'invalid', [{ field: 'username', code: 'invalid' }]);
    expect(errorNoticeOf(error)).toEqual({ key: 'notices.noAccount' });
  });

  test("a field error's code, then the error's own code", () => {
    const shared = new ApiError(422, 'invalid', [{ field: 'username', code: 'already-shared' }]);
    expect(errorNoticeOf(shared)).toEqual({ key: 'errors.already-shared' });
    expect(errorNoticeOf(new ApiError(403, 'forbidden'))).toEqual({ key: 'errors.forbidden' });
    expect(errorNoticeOf(new ApiError(500, 'made-up'))).toEqual({ key: 'errors.unknown' });
  });

  test("the server can't be reached", () => {
    expect(errorNoticeOf(new NetworkError('offline'))).toEqual({ key: 'errors.network' });
  });

  test('anything else went wrong', () => {
    expect(errorNoticeOf(new Error('disk full'))).toEqual({ key: 'errors.unknown' });
  });
});

describe('ErrorNotices', () => {
  test('shows each error to the listener', () => {
    const errors = new ErrorNotices();
    const shown: string[] = [];
    errors.subscribe((text) => shown.push(text.key));
    errors.show({ key: 'errors.network' });
    expect(shown).toEqual(['errors.network']);
  });

  test('keeps errors shown before anything listens, until something does', () => {
    const errors = new ErrorNotices();
    errors.show({ key: 'errors.network' });
    const shown: string[] = [];
    const stop = errors.subscribe((text) => shown.push(text.key));
    expect(shown).toEqual(['errors.network']);
    stop();
    errors.show({ key: 'errors.unknown' });
    expect(shown).toEqual(['errors.network']);
    errors.subscribe((text) => shown.push(text.key));
    expect(shown).toEqual(['errors.network', 'errors.unknown']);
  });

  test('a plain notice is passed on as one, and an error by default as an error', () => {
    const errors = new ErrorNotices();
    errors.show({ key: 'trash.restored' }, 'plain');
    const shown: [string, string][] = [];
    errors.subscribe((text, kind) => shown.push([text.key, kind]));
    errors.show({ key: 'errors.network' });
    expect(shown).toEqual([
      ['trash.restored', 'plain'],
      ['errors.network', 'error'],
    ]);
  });
});
