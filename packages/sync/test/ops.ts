import type { Id } from '@tdl/domain';
import type { Operation, RecordRef } from '../src/operations.ts';

export type TestOp = Operation & { authorId: Id };

let counter = 0;

/** An HLC for test time `n`: wall-clock ms = n, from device `node`. */
export const at = (n: number, node = 'a'): string => `${String(n).padStart(15, '0')}:000000:${node}`;

/** What tests can set on an operation: by default it's an action of its own and replaces nothing. */
interface Extra {
  action?: Id;
}
interface ChainExtra extends Extra {
  replaces?: Id | null;
}

function op(record: RecordRef, hlc: string, authorId: Id, part: Pick<Operation, 'meta' | 'content'>, { action }: Extra): TestOp {
  counter += 1;
  return { id: `op-${String(counter)}`, action: action ?? `action-${String(counter)}`, hlc, record, authorId, ...part };
}

export const createList = (id: Id, hlc: string, authorId: Id, extra: Extra = {}): TestOp =>
  op({ type: 'list', id }, hlc, authorId, { meta: { kind: 'createList' }, content: null }, extra);

export const createTask = (id: Id, listId: Id, hlc: string, authorId: Id, extra: Extra = {}): TestOp =>
  op({ type: 'task', id }, hlc, authorId, { meta: { kind: 'createTask', listId }, content: null }, extra);

export const moveTask = (id: Id, listId: Id, hlc: string, authorId: Id, extra: ChainExtra = {}): TestOp =>
  op({ type: 'task', id }, hlc, authorId, { meta: { kind: 'moveTask', listId, replaces: extra.replaces ?? null }, content: null }, extra);

export const createLink = (id: Id, prerequisiteId: Id, postrequisiteId: Id, hlc: string, authorId: Id, extra: Extra = {}): TestOp =>
  op({ type: 'link', id }, hlc, authorId, {
    meta: { kind: 'createLink', prerequisiteId, postrequisiteId },
    content: null,
  }, extra);

export const removeLink = (id: Id, hlc: string, authorId: Id, extra: Extra = {}): TestOp =>
  op({ type: 'link', id }, hlc, authorId, { meta: { kind: 'removeLink' }, content: null }, extra);

export const grant = (
  id: Id,
  userId: Id,
  target: { kind: 'list' | 'task'; id: Id },
  role: 'editor' | 'commenter' | 'viewer',
  hlc: string,
  authorId: Id,
  extra: Extra = {},
): TestOp => op({ type: 'grant', id }, hlc, authorId, { meta: { kind: 'grant', userId, target, role }, content: null }, extra);

export const revokeGrant = (id: Id, hlc: string, authorId: Id, extra: Extra = {}): TestOp =>
  op({ type: 'grant', id }, hlc, authorId, { meta: { kind: 'revokeGrant' }, content: null }, extra);

export const setField = (
  type: RecordRef['type'],
  id: Id,
  field: string,
  value: Operation['content'] extends infer C ? (C extends { value: infer V } ? V : never) : never,
  hlc: string,
  authorId: Id,
  extra: ChainExtra = {},
): TestOp => op({ type, id }, hlc, authorId, { meta: null, content: { field, value, replaces: extra.replaces ?? null } }, extra);

export const createSubtask = (id: Id, taskId: Id, hlc: string, authorId: Id, extra: Extra = {}): TestOp =>
  op({ type: 'subtask', id }, hlc, authorId, { meta: { kind: 'createSubtask', taskId }, content: null }, extra);

export const removeSubtask = (id: Id, hlc: string, authorId: Id, extra: Extra = {}): TestOp =>
  op({ type: 'subtask', id }, hlc, authorId, { meta: { kind: 'removeSubtask' }, content: null }, extra);

export const createTag = (id: Id, hlc: string, authorId: Id, extra: Extra = {}): TestOp =>
  op({ type: 'tag', id }, hlc, authorId, { meta: { kind: 'createTag' }, content: null }, extra);

export const deleteTag = (id: Id, hlc: string, authorId: Id, extra: Extra = {}): TestOp =>
  op({ type: 'tag', id }, hlc, authorId, { meta: { kind: 'deleteTag' }, content: null }, extra);

export const createTagging = (id: Id, taskId: Id, tagId: Id, hlc: string, authorId: Id, extra: Extra = {}): TestOp =>
  op({ type: 'tagging', id }, hlc, authorId, { meta: { kind: 'createTagging', taskId, tagId }, content: null }, extra);

export const removeTagging = (id: Id, hlc: string, authorId: Id, extra: Extra = {}): TestOp =>
  op({ type: 'tagging', id }, hlc, authorId, { meta: { kind: 'removeTagging' }, content: null }, extra);

export const trash = (type: 'task' | 'list', id: Id, hlc: string, authorId: Id, extra: ChainExtra = {}): TestOp =>
  op({ type, id }, hlc, authorId, { meta: { kind: 'trash', replaces: extra.replaces ?? null }, content: null }, extra);

export const restore = (type: 'task' | 'list', id: Id, hlc: string, authorId: Id, extra: ChainExtra = {}): TestOp =>
  op({ type, id }, hlc, authorId, { meta: { kind: 'restore', replaces: extra.replaces ?? null }, content: null }, extra);
