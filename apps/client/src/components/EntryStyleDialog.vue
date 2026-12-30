<template>
  <q-dialog
    :model-value="modelValue"
    aria-labelledby="entry-style-title"
    @update:model-value="(open: boolean) => emit('update:modelValue', open)"
    @before-show="reset"
  >
    <q-card v-if="record !== null" class="entry-style">
      <q-card-section class="row no-wrap items-center q-gutter-sm">
        <q-icon :name="listIcon(style.icon)" size="24px" :style="{ color: preview }" />
        <div id="entry-style-title" class="text-h6 ellipsis">
          {{ $t('listStyle.title', { title: record.title }) }}
        </div>
      </q-card-section>

      <q-form @submit="save">
        <q-card-section class="q-pt-none">
          <div id="entry-style-color" class="text-subtitle2 q-mb-xs">
            {{ $t('listStyle.color') }}
          </div>
          <div class="swatches" role="group" aria-labelledby="entry-style-color">
            <button
              v-for="color in LIST_PALETTE"
              :key="color"
              type="button"
              class="swatch"
              :class="{ chosen: color === style.color.toLowerCase() }"
              :style="{ background: color, color: contrastText(color) }"
              :aria-label="$t('listStyle.swatch', { color })"
              :aria-pressed="color === style.color.toLowerCase()"
              @click="style.color = color"
            >
              <q-icon v-if="color === style.color.toLowerCase()" name="check" size="18px" />
            </button>
          </div>
          <q-input
            v-model="style.color"
            class="q-mt-sm"
            dense
            outlined
            autocapitalize="off"
            spellcheck="false"
            :label="$t('listStyle.hex')"
            :error="error !== null"
            :error-message="error === null ? undefined : $t(error)"
          >
            <template #prepend>
              <span class="hex-preview" :style="{ background: preview }" />
            </template>
          </q-input>
        </q-card-section>

        <q-card-section class="q-pt-none">
          <div id="entry-style-icon" class="text-subtitle2 q-mb-xs">{{ $t('listStyle.icon') }}</div>
          <div class="icons" role="group" aria-labelledby="entry-style-icon">
            <q-btn
              v-for="name in LIST_ICONS"
              :key="name"
              flat
              round
              dense
              :icon="listIcon(name)"
              :style="name === style.icon ? { color: preview } : undefined"
              :class="{ chosen: name === style.icon }"
              :aria-label="$t('listStyle.iconName', { name: iconLabel(name) })"
              :aria-pressed="name === style.icon"
              @click="style.icon = name"
            />
          </div>
        </q-card-section>

        <q-card-section v-if="saveError !== null" role="alert" class="text-negative q-pt-none">
          {{ $t(saveError) }}
        </q-card-section>

        <q-card-actions align="right">
          <q-btn v-close-popup flat no-caps :label="$t('listStyle.cancel')" />
          <q-btn
            type="submit"
            color="primary"
            no-caps
            :label="$t('listStyle.save')"
            :disable="error !== null"
          />
        </q-card-actions>
      </q-form>
    </q-card>
  </q-dialog>
</template>

<script setup lang="ts">
import { contrastText, LIST_ICONS, LIST_PALETTE, type Id } from '@tdl/domain';
import { computed, reactive, ref, watch } from 'vue';
import { useApp, useDevice } from '@/composables/useApp.ts';
import { errorKey } from '@/forms/account-forms.ts';
import {
  colorError,
  initialStyle,
  previewColor,
  saveStyle,
  styleChanges,
} from '@/forms/list-style.ts';
import { ENTRY_KINDS, type RecordKindName } from '@/shell/entry-kinds.ts';
import { iconLabel, listIcon } from '@/shell/list-icons.ts';

// A list's or tag's colour and icon (from its ⋮ menu): a palette or a hex code, and an icon from
// the set. Save changes both as one change, held with an Undo notice.
const props = defineProps<{ modelValue: boolean; kind: RecordKindName; entryId: Id }>();
const emit = defineEmits<{ 'update:modelValue': [open: boolean] }>();
const { state } = useApp();
const device = useDevice();

const kinds = computed(() => ENTRY_KINDS[props.kind]);
const record = computed(() =>
  device.value === null ? null : kinds.value.find(device.value, props.entryId),
);

// Deleted meanwhile, e.g. on another device: there's nothing left to change.
watch(record, (now) => {
  if (now === null) emit('update:modelValue', false);
});

const style = reactive({ color: '', icon: '' });
const saveError = ref<string | null>(null);

/** Opening starts from the list or tag as it is now. */
function reset(): void {
  if (record.value === null) return;
  Object.assign(style, initialStyle(record.value, kinds.value.defaultIcon));
  saveError.value = null;
}

const error = computed(() => colorError(style.color));
const preview = computed(() => (record.value === null ? '' : previewColor(record.value, style)));

async function save(): Promise<void> {
  const current = state.value;
  if (current.kind !== 'ready' || record.value === null) return;
  const changes = styleChanges(record.value, style, kinds.value.defaultIcon);
  if (changes === null) return;
  if (changes.length > 0) {
    const { id, title } = record.value;
    const result = await current.undo.edit(kinds.value.notices.styled(title), (options) =>
      saveStyle(changes, (field, value) =>
        kinds.value.setField(current.replica, id, field, value, options),
      ),
    );
    if (!result.ok) {
      saveError.value = errorKey(result.errors[0]?.code ?? 'unknown');
      return;
    }
  }
  emit('update:modelValue', false);
}
</script>

<style scoped>
.entry-style {
  width: 360px;
  max-width: 100%;
}

.swatches,
.icons {
  display: grid;
  gap: 6px;
}

.swatches {
  grid-template-columns: repeat(6, 32px);
}

.icons {
  grid-template-columns: repeat(auto-fill, minmax(36px, 1fr));
}

.swatch {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  border: 2px solid transparent;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
}

.swatch.chosen {
  border-color: currentColor;
}

.icons .chosen {
  background: rgba(127, 127, 127, 0.25);
}

.hex-preview {
  display: inline-block;
  width: 18px;
  height: 18px;
  border-radius: 50%;
}
</style>
