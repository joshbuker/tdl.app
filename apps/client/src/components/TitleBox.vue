<template>
  <div class="title-box" @mousedown="onFieldPress">
    <q-field
      :model-value="details.text.value"
      :filled="!floatingLabel"
      :dense="!floatingLabel"
      :label="floatingLabel ? label : undefined"
      :readonly="readonly"
      hide-bottom-space
      :error="error !== null"
      :error-message="error ?? undefined"
      :class="{ labeled: floatingLabel }"
    >
      <template #control="{ id, ariaDescribedby }">
        <!-- Vue renders this once, empty: what's in it is drawn by shell/editable-text.ts. -->
        <div
          :id="id"
          ref="box"
          class="editable text-h6"
          :class="{ empty: details.text.value === '', filled: !floatingLabel }"
          :contenteditable="readonly ? undefined : 'plaintext-only'"
          role="textbox"
          tabindex="0"
          :aria-label="label"
          :aria-placeholder="placeholder"
          :aria-readonly="readonly || undefined"
          :aria-invalid="error !== null"
          :aria-describedby="ariaDescribedby"
          :aria-autocomplete="readonly ? undefined : 'list'"
          :aria-controls="menu === null ? undefined : menuId"
          :aria-activedescendant="
            menu === null || menu.row === null ? undefined : nameRowId(menuId, menu.row)
          "
          :data-placeholder="placeholder"
          spellcheck="true"
          autocapitalize="sentences"
          enterkeyhint="done"
          @beforeinput="onBeforeInput($event as InputEvent)"
          @input="onInput($event as InputEvent)"
          @compositionstart="onCompositionStart"
          @compositionend="onCompositionEnd"
          @keydown="onKeydown"
          @mousedown="onPress"
          @click="onClick"
          @focus="onFocus"
          @blur="onBlur"
          @paste.prevent="onPaste"
          @copy="copy"
          @cut="onCut"
          @dragstart="onDrag(true)"
          @dragend="onDrag(false)"
          @drop.prevent="onDrop"
        />
      </template>
    </q-field>
    <!-- Here before the menu is, or screen readers wouldn't read it out. -->
    <div role="status" class="visually-hidden">
      {{
        menu === null
          ? ''
          : menu.kind === 'list'
            ? $t('titleParts.listMatches', menu.rows.length)
            : $t('titleParts.tagMatches', menu.rows.length)
      }}
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { TitleDetails } from '@/composables/useTitleDetails.ts';
import { titleRuns } from '@/display/title-parts.ts';
import { nameRowId } from '@/forms/name-menu.ts';
import { oneLine, partToDismiss, type TypingKind } from '@/forms/title-draft.ts';
import {
  cellAt,
  drawRuns,
  indexAt,
  replaceSelected,
  selectedIn,
  selectIn,
  showCaret,
  textOf,
} from '@/shell/editable-text.ts';

// A task's title, with the details recognized in it as cells (Natural-language entry spec). It's an
// editable element of our own, as a text box can't draw cells: it hands the typing to `details` and
// draws what they say. A copy of what's typed is never kept here.
const props = defineProps<{
  details: TitleDetails;
  /** The box's name, for screen readers, and on it with `floatingLabel`. */
  label: string;
  placeholder?: string;
  /** Task detail's look, with the label over the title; else the create dialog's, filled. */
  floatingLabel?: boolean;
  readonly?: boolean;
  error: string | null;
  /** The id of the NameMenu showing this title's menu. */
  menuId: string;
}>();
const emit = defineEmits<{
  /** Enter, with or without Shift, unless it picked from the menu or waits for a choice there. */
  enter: [event: KeyboardEvent];
}>();

const box = ref<HTMLElement | null>(null);
const menu = computed(() => props.details.menu.value);
const parts = computed(() => props.details.reading.value.parts);
const runs = computed(() =>
  titleRuns(props.details.text.value, parts.value).map(({ text, part }) => ({
    text,
    cell: part !== null,
  })),
);

/** A phone's keyboard, or an input method, is still making up its mind about a word. */
let composing = false;
/** The box is being pressed, which puts the caret itself. */
let pressing = false;
/** Text from the box is being dragged. */
let dragging = false;
/** Where the caret goes when the box gets focus other than by a press; null for the end. */
let leftAt: number | null = null;

const hasFocus = (): boolean => document.activeElement === box.value;

/** Tells `details` where the caret is, for the menu. */
function reportCaret(): number | null {
  const selected = box.value !== null && hasFocus() ? selectedIn(box.value) : null;
  const at = selected !== null && selected.anchor === selected.focus ? selected.focus : null;
  props.details.moveCaret(at);
  return at;
}

/** Draws the text and its cells, with the caret at `caret`, or where it was. */
function draw(caret: number | null): void {
  if (box.value === null) return;
  const selected = hasFocus() ? selectedIn(box.value) : null;
  const drew = drawRuns(box.value, runs.value);
  if (!hasFocus()) {
    leftAt = caret ?? leftAt;
    return;
  }
  if (caret !== null) selectIn(box.value, { anchor: caret, focus: caret });
  else if (drew && selected !== null) selectIn(box.value, selected);
  showCaret(box.value);
  reportCaret();
}

// At once, so the browser never sees a state between the two. Drawing would break off a word being
// composed, so then typing waits for its end; what the app changes doesn't.
watch(
  props.details.change,
  ({ byApp, caret }) => {
    if (byApp || !composing) draw(caret);
  },
  { flush: 'sync' },
);
// A list that arrives from another device, or a new day.
watch(runs, () => {
  if (!composing) draw(null);
});
onMounted(() => {
  draw(null);
  document.addEventListener('selectionchange', reportCaret);
});
onBeforeUnmount(() => {
  document.removeEventListener('selectionchange', reportCaret);
});

function kindOf(event: InputEvent): TypingKind {
  if (composing || event.isComposing) return 'compose';
  if (event.inputType === 'insertText') return 'insert';
  return event.inputType.startsWith('delete') ? 'delete' : 'other';
}

function onInput(event: InputEvent): void {
  if (box.value === null) return;
  props.details.type(textOf(box.value), reportCaret(), kindOf(event));
}

function onCompositionStart(): void {
  composing = true;
}

function onCompositionEnd(): void {
  if (box.value !== null) props.details.type(textOf(box.value), reportCaret(), 'compose');
  props.details.endComposition();
  composing = false;
  draw(null);
}

function onBeforeInput(event: InputEvent): void {
  const { inputType, cancelable } = event;
  if (inputType === 'historyUndo' || inputType === 'historyRedo') {
    event.preventDefault();
    if (inputType === 'historyUndo') props.details.undo();
    else props.details.redo();
  } else if (inputType === 'insertLineBreak' || inputType === 'insertParagraph') {
    event.preventDefault();
  } else if (
    // The first Backspace or Delete at a cell only dismisses it. Android's keyboard selects a word
    // before it replaces it, and can't always be stopped: that's an ordinary edit.
    cancelable &&
    (inputType === 'deleteContentBackward' || inputType === 'deleteContentForward')
  ) {
    const caret = reportCaret();
    const back = inputType === 'deleteContentBackward';
    const part = caret === null ? null : partToDismiss(parts.value, caret, back);
    if (part === null) return;
    event.preventDefault();
    props.details.dismiss(part);
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (event.isComposing || props.readonly) return;
  if (onUndoKey(event) || onMenuKey(event)) {
    // Not for the dialog (Escape), nor for the app (undo) either.
    event.preventDefault();
    event.stopPropagation();
  } else if (event.key === 'Enter') {
    event.preventDefault();
    emit('enter', event);
  }
}

/** The browser asks for no undo once its own list is empty, which drawing makes it. */
function onUndoKey(event: KeyboardEvent): boolean {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return false;
  const key = event.key.toLowerCase();
  if (key !== 'z' && key !== 'y') return false;
  if (key === 'z' && !event.shiftKey) props.details.undo();
  else props.details.redo();
  return true;
}

function onMenuKey(event: KeyboardEvent): boolean {
  if (menu.value === null || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) {
    return false;
  }
  const { row } = menu.value;
  switch (event.key) {
    case 'ArrowDown':
    case 'ArrowUp':
      props.details.move(event.key === 'ArrowDown' ? 1 : -1);
      return true;
    case 'Escape':
      props.details.leaveMenu();
      return true;
    case 'Tab':
      if (row === null) return false;
      props.details.pick(row);
      return true;
    case 'Enter':
      if (props.details.enter() === 'submit') return false;
      if (row !== null) props.details.pick(row);
      return true;
    default:
      return false;
  }
}

/** The label and the padding are the box's too: Quasar's wrapper would take the focus. */
function onFieldPress(event: MouseEvent): void {
  const target = event.target as Element;
  if (box.value?.contains(target) === true || target.closest('.q-field__bottom') !== null) return;
  event.preventDefault();
  focusAt(props.details.text.value.length);
}

function onPress(): void {
  pressing = true;
  // The focus comes right after this event.
  setTimeout(() => {
    pressing = false;
  });
}

/** A click dismisses the cell it's in. */
function onClick(event: MouseEvent): void {
  if (props.readonly || box.value === null || reportCaret() === null) return;
  const part = parts.value[cellAt(box.value, event)];
  if (part !== undefined) props.details.dismiss(part);
}

function onFocus(): void {
  if (!pressing && box.value !== null) {
    const at = leftAt ?? props.details.text.value.length;
    selectIn(box.value, { anchor: at, focus: at });
    showCaret(box.value);
  }
  reportCaret();
}

function onBlur(): void {
  leftAt = props.details.caret.value ?? leftAt;
  props.details.moveCaret(null);
}

/** Puts text in place of what's selected, or moves it to `to`, as one undo step. */
function put(typed: string, to: number | null = null): void {
  const selected = box.value === null ? null : selectedIn(box.value);
  if (selected === null) return;
  const next = replaceSelected(props.details.text.value, selected, oneLine(typed), to);
  props.details.type(next.text, next.caret, 'other');
  focusAt(next.caret);
}

function onPaste(event: ClipboardEvent): void {
  const typed = event.clipboardData?.getData('text/plain') ?? '';
  if (!props.readonly && typed !== '') put(typed);
}

/** The text alone: a browser would copy how the cells look too. Says whether any was selected. */
function copy(event: ClipboardEvent): boolean {
  const selected = box.value === null ? null : selectedIn(box.value);
  if (selected === null || selected.anchor === selected.focus) return false;
  const [start, end] = [selected.anchor, selected.focus].sort((a, b) => a - b);
  event.clipboardData?.setData('text/plain', props.details.text.value.slice(start, end));
  event.preventDefault();
  return true;
}

function onCut(event: ClipboardEvent): void {
  if (copy(event) && !props.readonly) put('');
}

function onDrag(isDragging: boolean): void {
  dragging = isDragging;
}

function onDrop(event: DragEvent): void {
  const typed = event.dataTransfer?.getData('text/plain') ?? '';
  const at = box.value === null ? null : indexAt(box.value, event);
  const isMoved = dragging;
  // Drawing takes away what was dragged, and with it the end of the drag.
  dragging = false;
  if (props.readonly || typed === '' || at === null) return;
  if (!isMoved) focusAt(at);
  put(typed, isMoved ? at : null);
}

function focusAt(at: number): void {
  if (box.value === null) return;
  if (!hasFocus()) {
    leftAt = at;
    box.value.focus({ preventScroll: true });
  }
  selectIn(box.value, { anchor: at, focus: at });
  showCaret(box.value);
  reportCaret();
}

defineExpose({
  /** Puts focus in the box, with the caret where it was left, or at the end. */
  focus(): void {
    // Focusing it again would lose what a phone's keyboard is composing.
    if (!hasFocus()) focusAt(leftAt ?? props.details.text.value.length);
  },
});
</script>

<style scoped>
.title-box {
  position: relative;
}

.editable {
  width: 100%;
  /* Room for the cells of one line above those of the next. Without cells too, so nothing moves. */
  line-height: 1.95;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  outline: 0;
  cursor: text;
}

/* At most three lines, then it scrolls. */
.editable.filled {
  max-height: calc(3 * 1.95em);
  overflow-y: auto;
}

/* Not `:empty`: browsers leave a line break in a box that was emptied. */
.empty::before {
  content: attr(data-placeholder);
  /* Out of the way of the caret, which would be after it. */
  float: left;
  height: 0;
  pointer-events: none;
  color: #616161;
}

.body--dark .empty::before {
  color: #bdbdbd;
}

/* The cells. Padding and margin push the letters apart, so each is easy to see and to press. */
.editable :deep(mark) {
  padding: 4px 7px;
  margin: 0 1px;
  border-radius: 5px;
  background: #a6c0ff;
  color: inherit;
  cursor: pointer;
  -webkit-box-decoration-break: clone;
  box-decoration-break: clone;
}

.body--dark .editable :deep(mark) {
  background: #3b4d7c;
}

/* As high as the text. The padding is the field's, so that a press on it goes to the text's end. */
.title-box :deep(.q-field__control) {
  height: auto;
  min-height: 0;
}

.title-box :deep(.q-field--filled .q-field__control) {
  padding: 7px 12px;
}

.title-box :deep(.q-field__native) {
  padding: 0;
}

/* Under the label, which floats over the text. */
.labeled :deep(.q-field__control-container) {
  padding: 24px 0 4px;
}
</style>
