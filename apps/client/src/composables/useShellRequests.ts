import type { Id, PresetId } from '@tdl/domain';
import { shallowRef } from 'vue';
import type { TaskAction } from '../shell/commands.ts';
import type { RecordKindName } from '../shell/entry-kinds.ts';

// Requests from the command palette to parts of the shell that own the state they act on: task
// detail (its Complete, list picker, + Add prerequisite and Copy link), the Lists and Tags
// headings' "New list" and "New tag" fields, and the advanced filter's builder on the page's row.
// Each request is a new object, so asking twice in a row is seen twice.

/** What the palette asked task detail to do, for the task it shows. */
export const taskDetailRequest = shallowRef<{ action: TaskAction; taskId: Id } | null>(null);

/** No request, but news for the page under task detail: that has closed, and faded out. */
export const taskDetailHidden = shallowRef<{ at: number } | null>(null);

/** Asked for the new-list or new-tag field (the sidebar's, or Browse's on phones). */
export const newEntryRequest = shallowRef<{ kind: RecordKindName; at: number } | null>(null);

/** Asked for the advanced filter's builder. */
export const advancedFilterRequest = shallowRef<{ at: number } | null>(null);

/** Asked for a name to keep a preset's filters and sorts under (its row's Save, ⋯, or the palette). */
export const saveFilterRequest = shallowRef<{ preset: PresetId } | null>(null);

/** Asked for the New filter dialog (Saved filters' +, or the palette). */
export const newFilterRequest = shallowRef<{ at: number } | null>(null);
