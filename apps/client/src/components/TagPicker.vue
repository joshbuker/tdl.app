<template>
  <!-- The tag picker (Tags spec): a menu on wide screens, a sheet from the bottom on phones.
  However it closes, the ticks are saved then: Quasar says so before it hides either. -->
  <component
    :is="phone ? QDialog : QMenu"
    v-model="shown"
    v-bind="
      phone
        ? { position: 'bottom', 'aria-label': $t('tags.title') }
        : {
            target,
            noParentEvent: true,
            anchor: `bottom ${align}`,
            self: `top ${align}`,
            offset: [0, 4],
            role: 'dialog',
            'aria-label': $t('tags.title'),
          }
    "
    @before-hide="finish"
    @hide="emit('hidden')"
  >
    <q-card
      class="tag-picker column no-wrap"
      :class="phone ? 'full-width' : 'popover'"
      @keydown="onKeydown"
    >
      <!-- Focus starts here; the arrow keys move from it through the rows. -->
      <q-input
        ref="box"
        :model-value="query"
        class="search"
        dense
        outlined
        autofocus
        autocomplete="off"
        enterkeyhint="done"
        hide-bottom-space
        :error="tooLong !== null"
        :error-message="tooLong === null ? undefined : $t(tooLong)"
        :placeholder="$t('tags.search')"
        :aria-label="$t('tags.search')"
        @update:model-value="type"
        @focus="inBox = true"
        @blur="inBox = false"
        @keydown.enter.prevent="onEnter"
      />
      <q-list
        ref="list"
        :dense="!phone"
        role="group"
        :aria-label="$t('tags.title')"
        class="rows scroll"
      >
        <!-- The one Enter picks from the box is highlighted. A press leaves focus where it is, so
        the phone's keyboard stays. -->
        <q-item
          v-for="(row, index) in rows"
          :key="row.key"
          clickable
          :dense="!phone"
          :data-row="index"
          :tabindex="index === reachable ? 0 : -1"
          :focused="inBox && row.key === picked?.key"
          :role="row.kind === 'create' ? 'button' : 'checkbox'"
          :aria-checked="row.kind === 'create' ? undefined : String(isTicked(row))"
          :aria-label="row.kind === 'tag' && row.place !== null ? spoken(row) : undefined"
          @mousedown.prevent
          @click="choose(row)"
        >
          <template v-if="row.kind === 'create'">
            <q-item-section side class="mark">
              <q-icon name="add" size="20px" aria-hidden="true" />
            </q-item-section>
            <q-item-section class="title">
              {{ $t('tags.create', { title: row.title }) }}
            </q-item-section>
          </template>
          <template v-else>
            <q-item-section side class="mark">
              <q-icon
                :name="isTicked(row) ? 'check_box' : 'check_box_outline_blank'"
                :color="isTicked(row) ? 'primary' : undefined"
                size="20px"
                aria-hidden="true"
              />
            </q-item-section>
            <q-item-section side class="mark">
              <q-icon
                :name="row.kind === 'tag' ? row.tag.icon : tagIcon('')"
                :style="row.kind === 'tag' ? { color: row.tag.color } : undefined"
                size="18px"
                aria-hidden="true"
              />
            </q-item-section>
            <q-item-section class="title">
              {{ row.kind === 'tag' ? row.tag.title : row.title }}
            </q-item-section>
          </template>
        </q-item>
      </q-list>
      <!-- Read out as it changes; shown only when it says more than the rows do. -->
      <div aria-live="polite" :class="hint === null ? 'visually-hidden' : 'hint text-caption'">
        {{ hint ?? said }}
      </div>
      <!-- A way to close it that needs no gesture or Escape key. -->
      <q-card-actions v-if="phone" align="right">
        <q-btn v-close-popup flat no-caps :label="$t('tags.done')" />
      </q-card-actions>
    </q-card>
  </component>
</template>

<script setup lang="ts">
import { QDialog, QMenu, useQuasar, type QInput, type QList } from 'quasar';
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, triggerRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useDevice, useSettings } from '@/composables/useApp.ts';
import { useSaveWhenHidden } from '@/composables/useSaveWhenHidden.ts';
import { allTagChips } from '@/display/task-display.ts';
import {
  enterRow,
  movePick,
  pickerRows,
  TagSelection,
  titleError,
  type PickerRow,
  type TagEdit,
} from '@/forms/tag-picker.ts';
import { tagIcon } from '@/shell/list-icons.ts';

// `open` shows it for one task, or the create dialog's next one. What the rows are and what the
// keys do is in forms/tag-picker.ts.
withDefaults(
  defineProps<{
    /** The side of the anchor the menu lines up with. */
    align?: 'left' | 'right';
  }>(),
  { align: 'left' },
);
const emit = defineEmits<{
  /** It has closed, and focus is back where it was, if that's still on the page. */
  hidden: [];
}>();

const $q = useQuasar();
const { t } = useI18n();
const device = useDevice();
const settings = useSettings();
const phone = computed(() => $q.screen.lt.sm);

const shown = ref(false);
const target = ref<HTMLElement | undefined>(undefined);
const query = ref('');
// It stays while the picker closes, so its rows don't change as it fades.
const selection = shallowRef(new TagSelection(new Set()));
/** Where the ticks go; null once they're on their way, so they're saved once. */
const edit = shallowRef<TagEdit | null>(null);
/** The save under way, so logging out right after closing the picker waits for it. */
let saving: Promise<boolean> | null = null;

/**
 * Opens it, or, if it's open already, closes it and saves: a menu leaves a second click on what
 * opened it to us.
 */
function open(anchor: HTMLElement, opened: TagEdit): void {
  if (edit.value !== null) {
    void finish();
    return;
  }
  edit.value = opened;
  selection.value = opened.selection;
  target.value = anchor;
  query.value = '';
  chosen.value = '';
  reachable.value = 0;
  shown.value = true;
}
defineExpose({ open });

/** Saves the ticks, closing the picker if it's open. False if they couldn't be saved. */
async function finish(): Promise<boolean> {
  const current = edit.value;
  if (current === null) return saving ?? true;
  edit.value = null;
  shown.value = false;
  const save = current.save(selection.value.changes());
  saving = save;
  try {
    return await save;
  } finally {
    if (saving === save) saving = null;
  }
}
useSaveWhenHidden(async () => {
  if (!(await finish())) throw new Error('tags-not-saved');
});
onBeforeUnmount(() => void finish());
// Trashed or unshared elsewhere: `save` says so.
watch(
  () => edit.value?.editable?.() === false,
  (gone) => {
    if (gone) void finish();
  },
);

const rows = computed(() => {
  if (device.value === null) return [];
  const tags = allTagChips(device.value, settings.value.tagOrder);
  return pickerRows(tags, selection.value, query.value);
});
const inBox = ref(false);
const tooLong = computed(() => titleError(query.value));
const picked = computed(() => enterRow(rows.value, query.value));

function isTicked(row: PickerRow): boolean {
  return row.kind === 'new' || (row.kind === 'tag' && row.chosen);
}

/** The row's title for a screen reader, numbered when other tags have it too. */
function spoken(row: PickerRow): string {
  if (row.kind !== 'tag') return row.title;
  const { title } = row.tag;
  return row.place === null ? title : t('tags.numbered', { title, ...row.place });
}

function choose(row: PickerRow): void {
  const ticks = selection.value;
  const title = spoken(row);
  const ticked = !isTicked(row);
  if (row.kind === 'tag') ticks.toggle(row.tag.id);
  else if (row.kind === 'new') ticks.drop(row.title);
  else ticks.create(row.title);
  triggerRef(selection);
  chosen.value = ticked ? t('tags.ticked', { title }) : t('tags.unticked', { title });
  // The new tag shows among the others, ticked.
  if (row.kind === 'create') {
    query.value = '';
    reachable.value = 0;
  }
  // This row has gone, so focus on it would be lost.
  if (row.kind !== 'tag') box.value?.focus();
}

function onEnter(event: KeyboardEvent): void {
  if (!event.isComposing && picked.value !== null) choose(picked.value);
}

// Moving through the rows. Tab goes to the row focus was on last, from the box to the first.
const box = ref<QInput | null>(null);
const list = ref<QList | null>(null);
const reachable = ref(0);
function type(value: string | number | null): void {
  query.value = String(value ?? '');
  reachable.value = 0;
  chosen.value = '';
}

function onKeydown(event: KeyboardEvent): void {
  if (event.isComposing) return;
  const row = (event.target as HTMLElement).closest<HTMLElement>('[data-row]');
  const next = movePick(
    row === null ? -1 : Number(row.dataset['row']),
    rows.value.length,
    event.key,
  );
  if (next === null) return;
  event.preventDefault();
  if (next === -1) {
    box.value?.focus();
    return;
  }
  reachable.value = next;
  void nextTick(() => {
    (list.value?.$el as HTMLElement | undefined)
      ?.querySelector<HTMLElement>(`[data-row="${next}"]`)
      ?.focus();
  });
}

/** What was last ticked, for a screen reader: with focus in the box, it doesn't hear the row change. */
const chosen = ref('');
const hint = computed(() => {
  if (rows.value.length === 0) return query.value.trim() === '' ? t('tags.none') : null;
  return rows.value.every((row) => row.kind === 'create') ? t('tags.noMatch') : null;
});
const said = computed(() => {
  if (chosen.value !== '') return chosen.value;
  if (tooLong.value !== null) return '';
  const count = rows.value.filter((row) => row.kind !== 'create').length;
  return query.value.trim() === '' ? '' : t('tags.matches', { count }, count);
});
</script>

<style scoped>
.tag-picker {
  /* For the visually hidden status inside it. */
  position: relative;
}

.popover {
  width: 250px;
}

.search {
  flex: none;
  padding: 10px 10px 6px;
}

.rows {
  max-height: min(320px, 45vh);
  padding-bottom: 6px;
}

.mark {
  padding-right: 8px;
}

.title {
  overflow-wrap: anywhere;
}

.hint {
  padding: 2px 16px 10px;
}
</style>
