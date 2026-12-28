import type { FieldError, Id } from '@tdl/domain';
import { z } from 'zod';
import { compareHlc, HLC_PATTERN } from './hlc.ts';

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(jsonValueSchema), z.record(z.string(), jsonValueSchema)]),
);

// Any RFC 9562 UUID (lowercase hex, 8-4-4-4-12); ids are UUIDv7 in practice.
const uuidSchema: z.ZodType<Id> = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

const hlcSchema = z.string().regex(HLC_PATTERN);

export const recordRefSchema = z.object({
  type: z.enum(['list', 'task', 'link', 'grant', 'settings', 'subtask', 'tag', 'tagging']),
  id: uuidSchema,
});
export type RecordRef = z.infer<typeof recordRefSchema>;

/** The operation that gave what this one changes the value its author was looking at; null if nothing had. */
const replacesSchema = uuidSchema.nullable();

export const metaChangeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('createList') }),
  z.object({ kind: z.literal('createTask'), listId: uuidSchema }),
  z.object({ kind: z.literal('moveTask'), listId: uuidSchema, replaces: replacesSchema }),
  z.object({ kind: z.literal('createLink'), prerequisiteId: uuidSchema, postrequisiteId: uuidSchema }),
  z.object({ kind: z.literal('removeLink') }),
  z.object({ kind: z.literal('createSubtask'), taskId: uuidSchema }),
  z.object({ kind: z.literal('removeSubtask') }),
  z.object({ kind: z.literal('createTag') }),
  z.object({ kind: z.literal('deleteTag') }),
  z.object({ kind: z.literal('createTagging'), taskId: uuidSchema, tagId: uuidSchema }),
  z.object({ kind: z.literal('removeTagging') }),
  z.object({
    kind: z.literal('grant'),
    userId: uuidSchema,
    target: z.object({ kind: z.enum(['list', 'task']), id: uuidSchema }),
    role: z.enum(['editor', 'commenter', 'viewer']),
  }),
  z.object({ kind: z.literal('revokeGrant') }),
  // On a task or a list. Who and when come from the operation's author and HLC.
  z.object({ kind: z.literal('trash'), replaces: replacesSchema }),
  z.object({ kind: z.literal('restore'), replaces: replacesSchema }),
  z.object({ kind: z.literal('deletePermanently') }),
]);
export type MetaChange = z.infer<typeof metaChangeSchema>;

export const contentChangeSchema = z.object({ field: z.string(), value: jsonValueSchema, replaces: replacesSchema });
export type ContentChange = z.infer<typeof contentChangeSchema>;

const operationShape = z.object({
  id: uuidSchema,
  /** Shared by all the operations of one user action. */
  action: uuidSchema,
  hlc: hlcSchema,
  record: recordRefSchema,
  meta: metaChangeSchema.nullable(),
  content: contentChangeSchema.nullable(),
});

const exactlyOne = (op: { meta: unknown; content: unknown }): boolean => (op.meta === null) !== (op.content === null);
const exactlyOneMessage = { message: 'exactly one of meta and content must be set' };

export const operationSchema = operationShape.refine(exactlyOne, exactlyOneMessage);
export type Operation = z.infer<typeof operationSchema>;

/** HLC order, with ties (which should not happen) broken by operation id. */
export function byHlc(a: Pick<Operation, 'id' | 'hlc'>, b: Pick<Operation, 'id' | 'hlc'>): number {
  return compareHlc(a.hlc, b.hlc) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** What a chain of edits is about: `${type}:${id}:${field}`, where `field` is a content field, `@list` or `@trash`. */
export type ChainKey = string;

/** The chain an operation belongs to, in which each edit replaces an earlier one; null for changes that replace nothing. */
export function chainOf({ record, meta, content }: Pick<Operation, 'record' | 'meta' | 'content'>): ChainKey | null {
  const field = content !== null ? content.field : meta?.kind === 'moveTask' ? '@list' : meta?.kind === 'trash' || meta?.kind === 'restore' ? '@trash' : null;
  return field === null ? null : chainKey(record, field);
}

export const chainKey = ({ type, id }: RecordRef, field: string): ChainKey => `${type}:${id}:${field}`;

/** The operation this one replaced, null if nothing was there to replace, or undefined for one in no chain. */
export function replacesOf({ meta, content }: Pick<Operation, 'meta' | 'content'>): Id | null | undefined {
  if (content !== null) return content.replaces;
  return meta !== null && 'replaces' in meta ? meta.replaces : undefined;
}

/** Elements are parsed one by one with `operationSchema`, so one malformed operation doesn't fail the others. */
export const pushRequestSchema = z.object({ ops: z.array(z.unknown()).max(500) });
export type PushRequest = z.infer<typeof pushRequestSchema>;

const fieldErrorSchema: z.ZodType<FieldError> = z.object({
  field: z.string(),
  code: z.enum([
    'required',
    'invalid',
    'unknown-field',
    'too-short',
    'too-long',
    'whitespace',
    'uppercase',
    'taken',
    'already-shared',
    'forbidden',
  ]),
});

export const pushResultSchema = z.discriminatedUnion('status', [
  z.object({ id: uuidSchema, status: z.literal('accepted'), seq: z.number().int() }),
  z.object({
    id: uuidSchema,
    status: z.literal('rejected'),
    code: z.enum(['not-found', 'forbidden', 'invalid', 'duplicate-link']),
    errors: z.array(fieldErrorSchema).optional(),
    existingLinkId: uuidSchema.optional(),
  }),
]);
export type PushResult = z.infer<typeof pushResultSchema>;

export const pushResponseSchema = z.object({ results: z.array(pushResultSchema) });
export type PushResponse = z.infer<typeof pushResponseSchema>;

export const feedEntrySchema = z.discriminatedUnion('kind', [
  z.object({
    id: z.number().int(),
    kind: z.literal('op'),
    op: operationShape.extend({ seq: z.number().int(), authorId: uuidSchema }).refine(exactlyOne, exactlyOneMessage),
  }),
  z.object({ id: z.number().int(), kind: z.literal('forget'), record: recordRefSchema }),
  // Permanent deletion: drops the record, its subtasks and its taggings, as `forget` does, but keeps its links' operations.
  z.object({ id: z.number().int(), kind: z.literal('purge'), record: recordRefSchema }),
]);
export type FeedEntry = z.infer<typeof feedEntrySchema>;

/** An entry this version's schemas refuse (a newer record type, kind of change or entry kind). `raw` is kept as it came. */
export interface UnknownEntry {
  kind: 'unknown';
  id: number;
  raw: JsonValue;
}

/** Entries are parsed one by one with `parseFeedEntry`, so one entry this version doesn't know doesn't fail the page. */
export const pullPageSchema = z.object({
  entries: z.array(z.unknown()),
  cursor: z.number().int(),
  more: z.boolean(),
});

/** A pulled page, after `parseFeedEntry` has sorted its entries. */
export interface PullPage {
  entries: (FeedEntry | UnknownEntry)[];
  cursor: number;
  more: boolean;
}

const KNOWN_RECORD_TYPES: readonly unknown[] = recordRefSchema.shape.type.options;
const KNOWN_META_KINDS: readonly unknown[] = metaChangeSchema.options.map((option) => option.shape.kind.value);

const isObject = (value: unknown): value is { [key: string]: unknown } =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Whether a refused entry is refused for something a newer version adds: an entry kind, record type or kind of change. */
function mentionsNewerThing(entry: { [key: string]: unknown }): boolean {
  const refType = (record: unknown): boolean => isObject(record) && typeof record.type === 'string' && !KNOWN_RECORD_TYPES.includes(record.type);
  if (entry.kind === 'forget' || entry.kind === 'purge') return refType(entry.record);
  if (entry.kind !== 'op') return true;
  const op = entry.op;
  if (!isObject(op)) return false;
  const meta = op.meta;
  return refType(op.record) || (isObject(meta) && typeof meta.kind === 'string' && !KNOWN_META_KINDS.includes(meta.kind));
}

/**
 * A valid entry; or an unknown entry, for something with an integer `id` that the schema
 * refuses because of an entry kind, record type or kind of change it doesn't know; or null for
 * anything else (no integer `id`, or a known shape with malformed values), a malformed page.
 */
export function parseFeedEntry(raw: unknown): FeedEntry | UnknownEntry | null {
  const entry = feedEntrySchema.safeParse(raw);
  if (entry.success) return entry.data;
  const json = jsonValueSchema.safeParse(raw);
  if (!json.success || !isObject(json.data)) return null;
  const { id } = json.data;
  if (typeof id !== 'number' || !Number.isInteger(id) || !mentionsNewerThing(json.data)) return null;
  return { kind: 'unknown', id, raw: json.data };
}

export const feedNotificationSchema = z.object({ type: z.literal('feed'), id: z.number().int() });
export type FeedNotification = z.infer<typeof feedNotificationSchema>;

export const errorBodySchema = z.object({ code: z.string(), errors: z.array(fieldErrorSchema).optional() });
export type ErrorBody = z.infer<typeof errorBodySchema>;
