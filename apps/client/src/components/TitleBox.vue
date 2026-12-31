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
          @mouseup="onLetGo"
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
import { oneLine } from '@/forms/title-draft.ts';
import { editAction, keyAction, selectsAll, typingKind } from '@/forms/title-keys.ts';
import {
  cellAt,
  drawRuns,
  indexAt,
  replaceSelected,
  selectedIn,
  selectIn,
  showCaret,
  textOf,
  type Selected,
} from '@/shell/editable-text.ts';
import { watchPresses, type PressWatch } from '@/shell/press.ts';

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
/** Presses anywhere on the page. */
let presses: PressWatch | null = null;
/** The cell the last press ended in, by its place among them; -1 for none. */
let pressedCell = -1;
/** Text from the box is being dragged. */
let dragging = false;
/** What's selected when the box gets focus other than by a press; null for the caret at the end. */
let left: Selected | null = null;

const hasFocus = (): boolean => document.activeElement === box.value;
const caretAt = (at: number): Selected => ({ anchor: at, focus: at });

/** Tells `details` where the caret is, for the menu. */
function reportCaret(): number | null {
  const selected = box.value !== null && hasFocus() ? selectedIn(box.value) : null;
  if (selected !== null) left = selected;
  const at = selected !== null && selected.anchor === selected.focus ? selected.focus : null;
  // A press moves the caret, or takes the focus. The menu stays as it is until the press ends: as
  // it opens or closes, the dialog moves, and what's pressed would never be clicked.
  if (presses?.held() !== true) props.details.moveCaret(at);
  return at;
}

/** Draws the text and its cells, with the caret at `caret`, or where it was. */
function draw(caret: number | null): void {
  if (box.value === null) return;
  const selected = hasFocus() ? selectedIn(box.value) : null;
  const drew = drawRuns(box.value, runs.value);
  if (!hasFocus()) {
    if (caret !== null) left = caretAt(caret);
    return;
  }
  if (caret !== null) selectIn(box.value, caretAt(caret));
  else if (drew && selected !== null) selectIn(box.value, selected);
  showCaret(box.value);
  reportCaret();
}

/** Drawing takes away the word being composed, and then the browser doesn't always say it ended. */
function stopComposing(): void {
  if (!composing) return;
  composing = false;
  props.details.endComposition();
}

// At once, so the browser never sees a state between the two. Drawing would break off a word being
// composed, so then typing waits for its end; what the app changes doesn't.
watch(
  props.details.change,
  ({ byApp, caret }) => {
    if (byApp) stopComposing();
    if (!composing) draw(caret);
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
  presses = watchPresses(window, reportCaret);
});
onBeforeUnmount(() => {
  document.removeEventListener('selectionchange', reportCaret);
  presses?.stop();
});

function onInput(event: InputEvent): void {
  if (box.value === null) return;
  if (event.isComposing) composing = true;
  else stopComposing();
  props.details.type(textOf(box.value), reportCaret(), typingKind(event));
}

function onCompositionStart(): void {
  composing = true;
}

function onCompositionEnd(): void {
  if (!composing || box.value === null) return;
  props.details.type(textOf(box.value), reportCaret(), 'compose');
  stopComposing();
  draw(null);
}

function onBeforeInput(event: InputEvent): void {
  const action = editAction(event, parts.value, reportCaret());
  if (action === null) return;
  event.preventDefault();
  if (action.kind === 'undo') props.details.undo();
  else if (action.kind === 'redo') props.details.redo();
  else if (action.kind === 'dismiss') props.details.dismiss(action.part);
}

function onKeydown(event: KeyboardEvent): void {
  if (props.readonly) {
    if (!selectsAll(event) || box.value === null) return;
    event.preventDefault();
    selectIn(box.value, { anchor: 0, focus: props.details.text.value.length });
    return;
  }
  if (event.isComposing) return;
  const { details } = props;
  const row = menu.value?.row ?? null;
  const action = keyAction(event, menu.value === null ? null : { row, enter: details.enter() });
  if (action === null) return;
  event.preventDefault();
  if (action === 'enter') {
    emit('enter', event);
    return;
  }
  // Not for the dialog (Escape), nor for the app (undo) either.
  event.stopPropagation();
  if (action === 'undo') details.undo();
  else if (action === 'redo') details.redo();
  else if (action === 'next') details.move(1);
  else if (action === 'previous') details.move(-1);
  else if (action === 'leaveMenu') details.leaveMenu();
  else if (action === 'pick' && row !== null) details.pick(row);
}

/** The label and the padding are the box's too: Quasar's wrapper would take the focus. */
function onFieldPress(event: MouseEvent): void {
  const target = event.target as Element;
  if (box.value?.contains(target) === true || target.closest('.q-field__bottom') !== null) return;
  event.preventDefault();
  focusAt(props.details.text.value.length);
}

/** The click comes once the press is over, when the menu may have moved the box. */
function onLetGo(event: MouseEvent): void {
  pressedCell = box.value === null ? -1 : cellAt(box.value, event);
}

/** A click dismisses the cell it's in. */
function onClick(): void {
  const part = parts.value[pressedCell];
  pressedCell = -1;
  if (props.readonly || reportCaret() === null) return;
  if (part !== undefined) props.details.dismiss(part);
}

function onFocus(): void {
  // A press places the caret itself. What's selected here already stays too: the window got its
  // focus back, or a long press chose a word.
  const selected = box.value === null ? null : selectedIn(box.value);
  const isRange = selected !== null && selected.anchor !== selected.focus;
  if (box.value !== null && presses?.held() !== true && !isRange) {
    selectIn(box.value, left ?? caretAt(props.details.text.value.length));
    showCaret(box.value);
  }
  reportCaret();
}

function onBlur(): void {
  // Another window can take the focus, and then this box is still the page's.
  if (presses?.held() !== true) props.details.moveCaret(null);
}

/** Puts text in place of what's selected, or moves it to `to`, as one undo step. */
function put(typed: string, to: number | null = null): void {
  const selected = box.value === null ? null : selectedIn(box.value);
  if (selected === null) return;
  const next = replaceSelected(props.details.text.value, selected, oneLine(typed), to);
  stopComposing();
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
  focusOn(caretAt(at));
}

function focusOn(selected: Selected): void {
  if (box.value === null) return;
  if (!hasFocus()) {
    left = selected;
    box.value.focus({ preventScroll: true });
  }
  selectIn(box.value, selected);
  showCaret(box.value);
  reportCaret();
}

defineExpose({
  /** Puts focus in the box, with what was selected when it was left, or the caret at the end. */
  focus(): void {
    // Focusing it again would lose what a phone's keyboard is composing.
    if (!hasFocus()) focusOn(left ?? caretAt(props.details.text.value.length));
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
  /* Lines are broken without counting the padding a cell gets there, so it needs room at the edge.
  Nor may a space hang past it, as `pre-wrap` lets it. */
  padding-right: 8px;
  white-space: break-spaces;
  overflow-wrap: anywhere;
  outline: 0;
  cursor: text;
}

/* At most three lines, then it scrolls. Not in `em`, which Android's font size doesn't enlarge. */
.editable.filled {
  max-height: 3lh;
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

/* The heading of the task, as in the wireframes. */
.labeled .editable {
  font-weight: 600;
}

/* Under the label, which floats over the text. */
.labeled :deep(.q-field__control-container) {
  padding: 24px 0 4px;
}
</style>
