import type { Id } from '@tdl/domain';
import {
  materialize,
  type DeviceState,
  type Operation,
  type RejectedOp,
  type ReplicaStatus,
} from '@tdl/sync';
import { describe, expect, test } from 'vitest';
import { pageContent, rejectedRows, syncStatusView } from './sync-display.ts';

const hlc = '2026-11-13T00:00:00.000Z-0000-device';

function op(id: Id, record: Operation['record']): Operation {
  return {
    id,
    action: 'action',
    hlc,
    record,
    meta: null,
    content: { field: 'title', value: 'x', replaces: null },
  };
}

function replicaWith(
  status: ReplicaStatus,
  reason: string | null = null,
  pending = 0,
  rejected = 0,
) {
  return {
    status: () => status,
    statusReason: () => reason,
    userPending: () =>
      Array.from({ length: pending }, (_, i) => op(`p${String(i)}`, { type: 'task', id: 't' })),
    rejected: () =>
      Array.from({ length: rejected }, (_, i) => ({
        op: op(`r${String(i)}`, { type: 'task', id: 't' }),
        code: 'forbidden' as const,
        at: hlc,
      })),
  };
}

function stateWith(lists: [Id, string][], tasks: [Id, string][] = []): DeviceState {
  const state = materialize([]);
  for (const [id, title] of lists) {
    state.lists.set(id, { id, title } as never);
  }
  for (const [id, title] of tasks) {
    state.tasks.set(id, { id, title } as never);
  }
  return state;
}

describe('syncStatusView', () => {
  test('synced, with nothing waiting', () => {
    expect(syncStatusView(replicaWith('ok'))).toEqual({
      textKey: 'status.ok',
      icon: 'cloud_done',
      color: 'positive',
      reasonKey: null,
      pending: 0,
      rejected: 0,
      reload: false,
    });
  });

  test('counts the changes waiting and those that could not sync', () => {
    const view = syncStatusView(replicaWith('offline', null, 2, 1));
    expect(view).toMatchObject({ textKey: 'status.offline', pending: 2, rejected: 1 });
  });

  test('stuck says why, through the error translations', () => {
    expect(syncStatusView(replicaWith('stuck', 'forbidden')).reasonKey).toBe('errors.forbidden');
    expect(syncStatusView(replicaWith('stuck', 'some-new-code')).reasonKey).toBe('errors.unknown');
  });

  test("stuck on a reply the app can't read, or on an unexpected failure, says so", () => {
    expect(syncStatusView(replicaWith('stuck', 'invalid-reply')).reasonKey).toBe(
      'errors.invalid-reply',
    );
    expect(syncStatusView(replicaWith('stuck', 'unknown')).reasonKey).toBe('errors.unknown');
  });

  test('an outdated app offers to reload, to update it', () => {
    expect(syncStatusView(replicaWith('app-outdated'))).toMatchObject({
      textKey: 'status.app-outdated',
      reload: true,
    });
  });

  test.each<ReplicaStatus>(['logged-out', 'revoked', 'stuck', 'app-outdated', 'server-outdated'])(
    '%s is shown as a problem',
    (status) => {
      expect(syncStatusView(replicaWith(status)).color).toBe('negative');
    },
  );
});

describe('rejectedRows', () => {
  test("a trashed task is named by its title, and a subtask by its own, else its task's", () => {
    const state = stateWith([], [['task-1', 'Paint fence']]);
    state.trash.tasks.set('task-2', { id: 'task-2', title: 'Buy milk' } as never);
    state.subtasks.set('sub-1', { id: 'sub-1', taskId: 'task-1', title: 'Brush' } as never);
    state.subtasks.set('sub-2', { id: 'sub-2', taskId: 'task-1', title: '' } as never);
    const rejected: RejectedOp[] = ['task-2', 'sub-1', 'sub-2'].map((id, i) => ({
      op: op(`o${String(i)}`, { type: id.startsWith('sub') ? 'subtask' : 'task', id }),
      code: 'not-found',
      at: hlc,
    }));
    expect(rejectedRows(state, rejected).map((row) => row.title)).toEqual([
      'Buy milk',
      'Brush',
      'Paint fence',
    ]);
  });

  test('names each rejected change by its record title, else its ID', () => {
    const state = stateWith([['list-1', 'House']], [['task-1', 'Paint fence']]);
    const rejected: RejectedOp[] = [
      { op: op('a', { type: 'task', id: 'task-1' }), code: 'forbidden', at: hlc },
      { op: op('b', { type: 'list', id: 'list-1' }), code: 'not-found', at: hlc },
      { op: op('c', { type: 'link', id: 'link-1' }), code: 'some-new-code' as never, at: hlc },
    ];
    expect(rejectedRows(state, rejected)).toEqual([
      {
        opId: 'a',
        title: 'Paint fence',
        titleKey: null,
        errorKey: 'errors.forbidden',
        copyable: true,
      },
      { opId: 'b', title: 'House', titleKey: null, errorKey: 'errors.not-found', copyable: false },
      { opId: 'c', title: 'link-1', titleKey: null, errorKey: 'errors.unknown', copyable: false },
    ]);
  });

  test('a record no longer on the device is named by its title last known', () => {
    const rejected: RejectedOp[] = [
      {
        op: {
          ...op('a', { type: 'task', id: 'task-1' }),
          content: { field: 'notes', value: 'x', replaces: null },
        },
        code: 'not-found',
        at: hlc,
        title: 'Paint fence',
      },
      {
        op: {
          ...op('b', { type: 'task', id: 'task-2' }),
          content: { field: 'notes', value: 'x', replaces: null },
        },
        code: 'not-found',
        at: hlc,
      },
    ];
    expect(rejectedRows(stateWith([]), rejected)).toEqual([
      {
        opId: 'a',
        title: 'Paint fence',
        titleKey: null,
        errorKey: 'errors.not-found',
        copyable: true,
      },
      { opId: 'b', title: 'task-2', titleKey: null, errorKey: 'errors.not-found', copyable: false },
    ]);
  });

  test('a refused settings change is named "A setting", not by the user ID', () => {
    const rejected: RejectedOp[] = [
      {
        op: op('a', { type: 'settings', id: 'user-1' }),
        code: 'invalid',
        errors: [{ field: 'theme', code: 'invalid' }],
        at: hlc,
      },
    ];
    expect(rejectedRows(stateWith([]), rejected)).toEqual([
      {
        opId: 'a',
        title: '',
        titleKey: 'couldntSync.setting',
        errorKey: 'errors.invalid',
        copyable: false,
      },
    ]);
  });

  test('a refused field says what was wrong with it', () => {
    const state = stateWith([], [['task-1', 'Paint fence']]);
    const rejected: RejectedOp[] = [
      {
        op: op('a', { type: 'task', id: 'task-1' }),
        code: 'invalid',
        errors: [{ field: 'title', code: 'too-long' }],
        at: hlc,
      },
    ];
    expect(rejectedRows(state, rejected)[0]?.errorKey).toBe('errors.too-long');
  });
});

describe('pageContent', () => {
  test('a record on the device is shown', () => {
    expect(pageContent(true, stateWith([['inbox', 'Inbox']]), 'inbox')).toBe('found');
  });

  test('before the first sync brings the default list, a missing record is loading', () => {
    expect(pageContent(false, stateWith([]), 'inbox')).toBe('loading');
  });

  test('once the default list is on the device, a missing record is not found', () => {
    expect(pageContent(false, stateWith([['inbox', 'Inbox']]), 'inbox')).toBe('not-found');
  });
});
