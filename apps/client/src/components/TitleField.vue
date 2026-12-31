<template>
  <div class="title-field" @focusout="onFocusOut" @keydown.esc="dropTyping">
    <TitleBox
      ref="box"
      :details="details"
      :label="label"
      floating-label
      :readonly="readonly"
      :error="edit.error === null ? null : $t(edit.error)"
      :menu-id="menuId"
      @enter="commit"
    />
    <NameMenu
      v-if="details.menu.value !== null && !readonly"
      :id="menuId"
      :menu="details.menu.value"
      class="title-menu"
      @pick="details.pick"
      @close="details.leaveMenu"
    />
    <!-- What saving will change, while anything is recognized. A press on it leaves the focus in the
    title, so nothing is saved by it. -->
    <div
      v-if="labels.length > 0"
      role="group"
      :aria-labelledby="savingId"
      class="saving row items-center"
      @mousedown.prevent
    >
      <span :id="savingId" class="muted">{{ $t('titleParts.onSaving') }}</span>
      <TypedChip
        v-for="(part, index) in details.reading.value.parts"
        :key="part.start"
        :typed="part"
        :text="details.text.value"
        class="saving-chip"
        @keep="keepAsText"
      >
        <span class="row items-center no-wrap">
          <q-icon :name="partIcon(part.kind)" size="18px" class="q-mr-xs" aria-hidden="true" />
          <span class="ellipsis">{{ renderText($t, labels[index] ?? null) }}</span>
        </span>
      </TypedChip>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { Id, Person, TitlePart } from '@tdl/domain';
import { onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import NameMenu from '@/components/NameMenu.vue';
import TitleBox from '@/components/TitleBox.vue';
import TypedChip from '@/components/TypedChip.vue';
import { useNotices } from '@/composables/useNotices.ts';
import { useSaveWhenHidden } from '@/composables/useSaveWhenHidden.ts';
import { useTitleEditing } from '@/composables/useTitleEditing.ts';
import { renderText } from '@/display/date-text.ts';
import { partIcon } from '@/display/title-parts.ts';
import type { TitleSaves } from '@/forms/title-saves.ts';
import { errorNoticeOf, notices } from '@/shell/notices.ts';
import { watchPresses, type PressWatch } from '@/shell/press.ts';

// A task's title in task detail (see forms/title-edit.ts): typed here, with details that saving
// takes out of it, and saved once, held with an Undo notice, on Enter, on leaving the field, or when
// the page goes away: another page, or the tab being hidden, closed or reloaded. A held change is
// kept across closing the app (Undo spec). It's for one task: the dialog gives each its own.
const props = defineProps<{
  taskId: Id;
  title: string;
  label: string;
  readonly?: boolean;
  /** Who owns the shared lists the task can move to. */
  people: ReadonlyMap<Id, Person>;
  /** Told of each save, for what goes by the task and is pressed meanwhile. */
  saves: TitleSaves;
}>();

const showNotice = useNotices();
const box = ref<InstanceType<typeof TitleBox> | null>(null);
const menuId = useId();
const savingId = useId();
const { edit, details, save, labels } = useTitleEditing(
  props.taskId,
  props.title,
  () => props.people,
);

watch(
  () => props.title,
  (title) => {
    edit.follow(title);
  },
);

/** Enter saves, unless several lists or tags have a name typed: then the menu opens there. */
async function commit(): Promise<void> {
  if (details.askWhich()) return;
  await props.saves.track(edit.commit(save));
}

/** Presses anywhere on the page. */
let presses: PressWatch | null = null;
onMounted(() => {
  presses = watchPresses(window);
});

/**
 * The box, its menu and the line under it are left together, so the ✕ can be reached with Tab. A
 * press outside them takes the focus before its click: saving takes away the line, so it waits, or
 * the click would be on what moved there.
 */
async function onFocusOut(event: FocusEvent): Promise<void> {
  const field = event.currentTarget as HTMLElement;
  if (event.relatedTarget instanceof Node && field.contains(event.relatedTarget)) return;
  const leave = (): Promise<void> => props.saves.track(edit.blur(save));
  if (presses?.held() !== true) return leave();
  return new Promise((resolve, reject) => {
    presses?.afterPress(() => {
      // The press may have put it back.
      if (field.contains(document.activeElement)) resolve();
      else leave().then(resolve, reject);
    });
  });
}

/** Escape, once the menu is closed: drops the typing, and without any it's the dialog's. */
function dropTyping(event: KeyboardEvent): void {
  if (!edit.dirty || event.isComposing) return;
  event.preventDefault();
  event.stopPropagation();
  // The ✕ that may have the focus goes with the typing.
  box.value?.focus();
  edit.cancel();
}

/** A part's ✕. The focus goes first: with the chip it would leave the field, which saves. */
function keepAsText(part: TitlePart): void {
  box.value?.focus();
  details.dismiss(part);
}

// Read-only can't be typed in; typing from before it turned read-only still saves (TitleEdit).
useSaveWhenHidden(() => props.saves.track(edit.commitOrFail(save)));
onBeforeUnmount(() => {
  presses?.stop();
  const { title } = props;
  edit
    .close(save)
    .then((why) => {
      if (why !== null) showNotice.error(notices.titleNotSaved(title, why));
    })
    .catch((failure: unknown) => {
      console.error(failure);
      showNotice.error(errorNoticeOf(failure));
    });
});
</script>

<style scoped>
.title-menu {
  max-width: 340px;
  border: 1px solid rgb(128 128 128 / 40%);
  border-radius: 8px;
}

/* Wraps, as on phones there's seldom room for more than one beside the label. */
.saving {
  gap: 4px 8px;
  padding-top: 8px;
}

.saving-chip {
  max-width: 100%;
  min-height: 28px;
  padding-left: 10px;
}

/* On phones the task's own chips come next, which are what it has now. */
@media (max-width: 599.98px) {
  .saving {
    padding-bottom: 8px;
    border-bottom: 1px solid rgb(128 128 128 / 40%);
  }
}
</style>
