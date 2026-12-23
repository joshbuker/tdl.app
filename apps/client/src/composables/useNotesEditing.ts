import type { Id } from '@tdl/domain';
import { computed, nextTick, ref, watch, type ComputedRef, type Ref } from 'vue';

/** A click inside formatted notes edits them, unless it was on a link or button, or selected text. */
export function clickEditsNotes(event: MouseEvent): boolean {
  const target = event.target;
  if (target instanceof Element && target.closest('a, button') !== null) return false;
  return (window.getSelection()?.toString() ?? '') === '';
}

/**
 * Task detail's notes: shown formatted, edited as text (Edit a task spec). The text box shows
 * while the user edits, and for empty notes, which have nothing to show formatted; a read-only
 * task only ever shows them formatted. Saving is task detail's own (it saves as the user types),
 * so switching between the two never loses typing.
 */
export function useNotesEditing(
  taskId: Ref<Id | null>,
  notes: Ref<string>,
  editable: ComputedRef<boolean>,
) {
  const editing = ref(false);
  /** The text box, to focus when editing starts. */
  const notesEditor = ref<{ focus: () => void } | null>(null);
  const showEditor = computed(() => editable.value && (editing.value || notes.value === ''));

  // Another task shows its notes formatted.
  watch(taskId, () => {
    editing.value = false;
  });

  async function editNotes(): Promise<void> {
    if (!editable.value) return;
    editing.value = true;
    await nextTick();
    notesEditor.value?.focus();
  }

  function editNotesFromClick(event: MouseEvent): void {
    if (clickEditsNotes(event)) void editNotes();
  }

  /** Typing into empty notes keeps the text box, as clicking into it starts editing. */
  function notesFocused(): void {
    editing.value = true;
  }

  /** Leaving the box shows the notes formatted; switching to another window doesn't. */
  function notesBlurred(): void {
    if (document.hasFocus()) editing.value = false;
  }

  return { notesEditor, showEditor, editNotes, editNotesFromClick, notesFocused, notesBlurred };
}
