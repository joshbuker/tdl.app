<template>
  <!-- A press beside it does nothing: it would throw away what is built. -->
  <q-dialog
    v-model="shown"
    no-backdrop-dismiss
    :position="phone ? 'bottom' : 'standard'"
    aria-labelledby="new-filter-title"
    @hide="focusRowIfLost"
  >
    <q-card class="new-filter full-width">
      <q-form class="column no-wrap form" @submit="create">
        <q-card-section class="q-pb-none">
          <h2 id="new-filter-title" class="text-subtitle1 text-weight-bold q-my-none">
            {{ $t('newFilter.title') }}
          </h2>
        </q-card-section>
        <div class="body q-pa-md">
          <q-input
            ref="nameField"
            v-model="title"
            autofocus
            outlined
            dense
            autocomplete="off"
            :label="$t('newFilter.name')"
            :error="error !== null"
            :error-message="error === null ? undefined : $t(error)"
            @update:model-value="error = null"
          />
          <q-select
            :model-value="base"
            outlined
            dense
            emit-value
            map-options
            behavior="menu"
            class="q-mb-md"
            :options="bases"
            :label="$t('newFilter.base')"
            @update:model-value="chooseBase"
          />
          <!-- Enter in a condition's box would create it, before the rest is built. -->
          <div @keydown.enter="keepEnter">
            <FilterBuilder :model-value="draft" @update:model-value="onBuild" />
          </div>
        </div>
        <q-card-actions align="right">
          <q-btn v-close-popup flat no-caps :label="$t('newFilter.cancel')" />
          <q-btn
            type="submit"
            unelevated
            no-caps
            color="secondary"
            :loading="creating"
            :label="$t('newFilter.create')"
          />
        </q-card-actions>
      </q-form>
    </q-card>
  </q-dialog>
</template>

<script setup lang="ts">
import { isSavedPreset, type BasePreset, type FilterRecords } from '@tdl/domain';
import { useQuasar, type QInput } from 'quasar';
import { computed, nextTick, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import FilterBuilder from '@/components/filter/FilterBuilder.vue';
import {
  useApp,
  useDevice,
  useNavigationLists,
  useNavigationTags,
  usePresetNames,
} from '@/composables/useApp.ts';
import { useMakeSaved } from '@/composables/useSavedFilters.ts';
import { newFilterRequest } from '@/composables/useShellRequests.ts';
import { presetChoiceLabel, presetOptions } from '@/display/settings-display.ts';
import { defaultFilterOf, filterOf, startDraft, type DraftGroup } from '@/forms/filter-builder.ts';
import { createSaved, newSavedView } from '@/forms/saved-presets.ts';
import { focusRowIfLost } from '@/shell/focus-row.ts';

// Makes a saved preset from nothing (Filtering and sorting): a name, what it takes its tasks from,
// and the advanced filter's builder. Nothing is stored until Create, which opens it.
const { controller } = useApp();
const device = useDevice();
const lists = useNavigationLists();
const tags = useNavigationTags();
const names = usePresetNames();
const makeSaved = useMakeSaved();
const $q = useQuasar();
const { t } = useI18n();
const phone = computed(() => $q.screen.lt.sm);

const shown = ref(false);
const nameField = ref<QInput | null>(null);
const title = ref('');
const base = ref<BasePreset>('all');
const draft = shallowRef<DraftGroup>(startDraft(null));
/** Whether the user has built something, which another base then leaves as it is. */
const built = ref(false);
const error = ref<string | null>(null);
const creating = ref(false);

const records = (): FilterRecords => device.value ?? { lists: new Map(), tags: new Map() };

// Not the saved ones: what they filter by wouldn't come along.
const bases = computed(() =>
  presetOptions([], lists.value, tags.value).map((preset) => {
    const label = presetChoiceLabel(preset, names.value);
    return { value: preset, label: 'text' in label ? label.text : t(label.key, label.params) };
  }),
);

watch(newFilterRequest, (request) => {
  if (request === null) return;
  newFilterRequest.value = null;
  title.value = '';
  error.value = null;
  built.value = false;
  chooseBase('all');
  shown.value = true;
});

function chooseBase(chosen: (typeof bases.value)[number]['value']): void {
  if (isSavedPreset(chosen)) return;
  base.value = chosen;
  if (!built.value) draft.value = startDraft(defaultFilterOf(chosen, records()));
}

function onBuild(now: DraftGroup): void {
  draft.value = now;
  built.value = true;
}

function keepEnter(event: KeyboardEvent): void {
  if (event.target instanceof HTMLInputElement) event.preventDefault();
}

async function create(): Promise<void> {
  if (creating.value) return;
  const typed = title.value;
  const view = newSavedView(base.value, filterOf(draft.value), records());
  creating.value = true;
  error.value = await makeSaved(typed, (options) =>
    createSaved(controller, { title: typed, base: base.value, view }, options),
  );
  creating.value = false;
  if (error.value === null) {
    shown.value = false;
    return;
  }
  // Its message is under the name, which may be scrolled away; focus() doesn't scroll to it.
  await nextTick();
  nameField.value?.focus();
  (nameField.value?.$el as HTMLElement | undefined)?.scrollIntoView({ block: 'nearest' });
}
</script>

<style scoped>
.new-filter {
  max-width: 640px;
}

.form {
  max-height: calc(100dvh - 48px);
}

.body {
  flex: 0 1 auto;
  min-height: 0;
  overflow-y: auto;
}
</style>
