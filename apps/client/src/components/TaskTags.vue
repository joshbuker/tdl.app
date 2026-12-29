<template>
  <!-- Wide screens: a row under List, its value opening the picker. -->
  <div v-if="!phone" class="row items-start no-wrap attribute">
    <span class="muted label">{{ $t('tags.title') }}</span>
    <q-btn
      v-if="editable"
      ref="button"
      flat
      dense
      no-caps
      align="right"
      class="col value"
      aria-haspopup="dialog"
      :aria-label="`${$t('tags.title')}: ${names}`"
      @click="open"
    >
      <TagChips v-if="tags.length > 0" :tags="tags" class="justify-end" />
      <span v-else class="muted">
        <q-icon name="add" size="16px" aria-hidden="true" />{{ $t('task.addAttribute') }}
      </span>
    </q-btn>
    <!-- Read-only (a viewer, or in the Trash): the tags alone. -->
    <TagChips v-else-if="tags.length > 0" :tags="tags" class="col justify-end read-only" />
    <span v-else class="col text-right muted">{{ $t('task.dateNotSet') }}</span>
  </div>

  <!-- Phones: chips beside the list's, then Tags to add more, each opening the picker. -->
  <template v-else>
    <q-chip
      v-for="tag in tags"
      :key="tag.id"
      :ref="(el) => keepChip(tag.id, el as QChip | null)"
      :clickable="editable"
      :style="{ background: tag.color, color: tag.textColor }"
      :icon="tag.icon"
      :label="tag.title"
      :aria-label="`${$t('tags.title')}: ${tag.title}`"
      :aria-haspopup="editable ? 'dialog' : undefined"
      @click="editable && open($event)"
    />
    <q-chip
      v-if="editable"
      ref="addChip"
      outline
      clickable
      icon="add"
      :label="$t('tags.title')"
      aria-haspopup="dialog"
      @click="open"
    />
  </template>
</template>

<script setup lang="ts">
import type { QBtn, QChip } from 'quasar';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import TagChips from '@/components/TagChips.vue';
import type { TagChip } from '@/display/task-display.ts';

// A task's tags in task detail. Changing them opens the picker, which the dialog holds.
const props = defineProps<{ tags: TagChip[]; editable: boolean; phone: boolean }>();
const emit = defineEmits<{ open: [anchor: HTMLElement] }>();
const { t } = useI18n();

const names = computed(() =>
  props.tags.length === 0 ? t('task.dateNotSet') : props.tags.map((tag) => tag.title).join(', '),
);

function open(event: Event): void {
  emit('open', event.currentTarget as HTMLElement);
}

const button = ref<QBtn | null>(null);
const addChip = ref<QChip | null>(null);

// By tag: when the first tag goes, Vue updates the next chip before it lets go of the removed one,
// so one ref for "the first chip" would end up empty.
const chips = new Map<string, QChip>();
function keepChip(tagId: string, chip: QChip | null): void {
  if (chip === null) chips.delete(tagId);
  else chips.set(tagId, chip);
}

/** Focuses what opens the picker: a phone's chip that did so may have gone, its tag unticked. Nothing when the tags can't be changed. */
function focus(): void {
  const first = props.tags[0];
  const firstChip = first === undefined ? undefined : chips.get(first.id);
  const opener = button.value ?? firstChip ?? addChip.value;
  (opener?.$el as HTMLElement | undefined)?.focus();
}
defineExpose({ focus });
</script>

<style scoped>
.attribute {
  border-bottom: 1px solid rgba(128, 128, 128, 0.2);
  padding: 2px 0;
}

.label {
  padding: 4px 8px 4px 0;
}

.value {
  min-width: 0;
}

.read-only {
  padding: 5px 4px;
}
</style>
