<template>
  <!-- The advanced filter's builder: a popover at its chip on wide screens, a sheet from the bottom
  on phones. A change applies at once. As with the filters' menus, the row gives focus back as it
  closes (`closing`). -->
  <component
    :is="phone ? QDialog : QMenu"
    v-model="shown"
    v-bind="
      phone
        ? { position: 'bottom', 'aria-label': $t('advancedFilter.title') }
        : {
            target,
            noParentEvent: true,
            offset: [0, 4],
            maxHeight,
            role: 'dialog',
            'aria-label': $t('advancedFilter.title'),
          }
    "
    no-refocus
    @before-hide="finish"
  >
    <q-card
      class="advanced-filter column no-wrap"
      :class="phone ? 'sheet full-width' : 'popover'"
      :style="phone ? undefined : { maxHeight }"
    >
      <q-card-section v-if="phone" class="text-subtitle1 q-pb-none" aria-hidden="true">
        {{ $t('advancedFilter.title') }}
      </q-card-section>
      <div class="builder-body">
        <FilterBuilder :model-value="draft" :heading="!phone" @update:model-value="onChange" />
      </div>
      <!-- Another device's change moves no focus, so it's read out. -->
      <div class="visually-hidden" aria-live="polite">{{ said }}</div>
      <!-- Here rather than under the header, which a phone's sheet covers. -->
      <div v-if="error !== null" role="alert" class="error text-negative">{{ $t(error) }}</div>
      <!-- A way to close it that needs no gesture or Escape key. -->
      <q-card-actions v-if="phone" align="right">
        <q-btn flat no-caps :label="$t('advancedFilter.done')" @click="close" />
      </q-card-actions>
    </q-card>
  </component>
</template>

<script setup lang="ts">
import type { FilterRecords, PresetId } from '@tdl/domain';
import { QDialog, QMenu, useQuasar } from 'quasar';
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import FilterBuilder from '@/components/filter/FilterBuilder.vue';
import { useDevice, useSettings } from '@/composables/useApp.ts';
import { useMenuChanges } from '@/composables/useMenuChanges.ts';
import { useSaveWhenHidden } from '@/composables/useSaveWhenHidden.ts';
import {
  filterShown,
  followFilter,
  isTyping,
  startDraft,
  type DraftGroup,
} from '@/forms/filter-builder.ts';
import { createPendingSave } from '@/forms/pending-save.ts';
import { builderUpdate, type SettingUpdate } from '@/forms/setting-changes.ts';

const props = defineProps<{
  preset: PresetId;
  /** Stores a change, in turn. Gives why it couldn't (a translation key), or null. */
  store: (update: SettingUpdate) => Promise<string | null>;
}>();
const emit = defineEmits<{
  closing: [];
  /** Why a change couldn't be saved, when the builder has closed since. */
  error: [key: string];
}>();

/** How long typing pauses before it is stored. */
const PAUSE_MS = 600;

const $q = useQuasar();
const { t } = useI18n();
const device = useDevice();
const settings = useSettings();
const phone = computed(() => $q.screen.lt.sm);

const shown = ref(false);
const target = ref<HTMLElement | undefined>(undefined);
const { error, change, opened } = useMenuChanges(
  shown,
  (update) => props.store(update),
  (key) => emit('error', key),
);

const draft = shallowRef<DraftGroup>(startDraft(null));
/** The preset it was opened on, which its changes go to however late they are stored. */
const preset = ref(props.preset);
const records = (): FilterRecords => device.value ?? { lists: new Map(), tags: new Map() };
const filter = computed(() => filterShown(settings.value, preset.value, records()));

/** One for each opening, so that a change refused as it closed isn't tried again in the next. */
function newSave() {
  const at = preset.value;
  return createPendingSave<DraftGroup>(async (now) => {
    const stored = await change((current) => builderUpdate(at, now, records())(current));
    // Once this no longer counts as waiting: another device may have changed the filter meanwhile.
    setTimeout(follow);
    if (!stored) throw new Error("the advanced filter couldn't be saved");
  }, PAUSE_MS);
}
let save = newSave();

/** Stores what is waiting. Why it couldn't is already said. */
async function flush(): Promise<void> {
  await save.flush().catch(() => undefined);
}
useSaveWhenHidden(() => save.flush());

function onChange(now: DraftGroup): void {
  const typing = isTyping(draft.value, now);
  draft.value = now;
  save.schedule(now);
  // A choice is stored at once, with any typing before it.
  if (!typing) void flush();
}

// Another device's change to the same filter shows here too, unless this one is in the middle of
// something.
const said = ref('');
function follow(): void {
  if (!shown.value) return;
  const now = followFilter(draft.value, filter.value, save.busy());
  if (now === draft.value) return;
  draft.value = now;
  said.value = '';
  void nextTick(() => {
    said.value = t('advancedFilter.changedElsewhere');
  });
}
watch(filter, follow);

/** Opens it at `anchor`, or closes it if it's open. */
function open(anchor: HTMLElement): void {
  if (shown.value) {
    close();
    return;
  }
  opened();
  preset.value = props.preset;
  save = newSave();
  draft.value = startDraft(filter.value);
  said.value = '';
  target.value = anchor;
  shown.value = true;
  finished = false;
}

/** It is closing: what is typed is stored, and what isn't finished goes with it. */
let finished = true;
function finish(): void {
  if (finished) return;
  finished = true;
  void flush();
  emit('closing');
}

/** Closes it. A window resized across the phone's width swaps it for the other kind, which says nothing itself. */
function close(): void {
  shown.value = false;
  finish();
}
defineExpose({ open, close });
onBeforeUnmount(finish);

/** As tall as there is room for under the chip, so it stays there however much it holds. */
const maxHeight = computed(() => {
  const below = target.value?.getBoundingClientRect().bottom ?? 0;
  return `${String(Math.max($q.screen.height - below - 12, 160))}px`;
});
</script>

<style scoped>
.popover {
  width: min(640px, calc(100vw - 24px));
}

.sheet {
  max-height: calc(100dvh - 48px);
}

/* Room at the sides for the rings around its boxes. */
.builder-body {
  flex: 0 1 auto;
  min-height: 0;
  padding: 12px;
  overflow-y: auto;
}

.error {
  flex: none;
  padding: 2px 12px 12px;
}
</style>
