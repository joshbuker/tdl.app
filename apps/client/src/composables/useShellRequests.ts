import type { Id } from '@tdl/domain';
import { shallowRef } from 'vue';
import type { TaskAction } from '../shell/commands.ts';

// Requests from the command palette to parts of the shell that own the state they act on: task
// detail (its Complete, list picker, + Add prerequisite and Copy link) and the Lists heading's
// "New list" field. Each request is a new object, so asking twice in a row is seen twice.

/** What the palette asked task detail to do, for the task it shows. */
export const taskDetailRequest = shallowRef<{ action: TaskAction; taskId: Id } | null>(null);

/** Asked for the new-list field (the sidebar's, or Browse's on phones). */
export const newListRequest = shallowRef<{ at: number } | null>(null);
