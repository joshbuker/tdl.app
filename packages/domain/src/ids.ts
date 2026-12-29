import { v7 } from 'uuid';
import type { Id } from './model.ts';

/** A new UUIDv7: generated on the device, and sorts in creation order. */
export function newId(): Id {
  return v7();
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Whether `v` has the form of an ID: a UUID in lower case, as `newId` makes and the server accepts. */
export function isId(v: unknown): v is Id {
  return typeof v === 'string' && ID.test(v);
}

/** Whether `v` is a list of IDs, none of them twice. */
export function isIdList(v: unknown): v is Id[] {
  return Array.isArray(v) && v.every(isId) && new Set(v).size === v.length;
}
