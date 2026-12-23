import type { Id } from '@tdl/domain';
import { computed, nextTick, onScopeDispose, ref, watch, type ComputedRef, type Ref } from 'vue';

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
    focused = true;
    editing.value = true;
  }

  // Leaving the box shows the notes formatted, which makes them shorter and moves what's below.
  // A click leaves the box on mousedown, so the switch waits until the click has landed;
  // otherwise its target moves away before mouseup, and the click is lost.
  let focused = false;
  let pointerDown = false;
  const pointerPressed = (): void => {
    pointerDown = true;
  };
  const pointerReleased = (): void => {
    pointerDown = false;
  };
  window.addEventListener('pointerdown', pointerPressed, true);
  window.addEventListener('pointerup', pointerReleased, true);
  window.addEventListener('pointercancel', pointerReleased, true);
  onScopeDispose(() => {
    window.removeEventListener('pointerdown', pointerPressed, true);
    window.removeEventListener('pointerup', pointerReleased, true);
    window.removeEventListener('pointercancel', pointerReleased, true);
  });

  /** Shows the notes formatted, unless the box has taken focus again meanwhile. */
  function collapse(): void {
    if (!focused) editing.value = false;
  }

  /** After the click under way, if any: mouseup and click come in the same task as pointerup. */
  function collapseAfterClick(): void {
    if (!pointerDown) {
      setTimeout(collapse, 0);
      return;
    }
    const released = (): void => {
      window.removeEventListener('pointerup', released, true);
      window.removeEventListener('pointercancel', released, true);
      setTimeout(collapse, 0);
    };
    window.addEventListener('pointerup', released, true);
    window.addEventListener('pointercancel', released, true);
  }

  /** Leaving the box shows the notes formatted; switching to another window doesn't. */
  function notesBlurred(): void {
    focused = false;
    if (document.hasFocus()) collapseAfterClick();
  }

  return { notesEditor, showEditor, editNotes, editNotesFromClick, notesFocused, notesBlurred };
}
