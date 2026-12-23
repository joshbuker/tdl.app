<template>
  <!-- A centred alert, with stacked buttons on phones. Not a bottom sheet: Undo notices show near
  the bottom, and would cover its buttons. -->
  <q-dialog
    :model-value="modelValue"
    :persistent="choosing"
    aria-labelledby="complete-blocked-title"
    @update:model-value="(open: boolean) => emit('update:modelValue', open)"
    @before-show="tickEditable"
    @hide="emit('hide')"
  >
    <q-card v-if="warning !== null" class="complete-blocked" :class="{ phone }">
      <q-card-section>
        <div id="complete-blocked-title" class="text-h6">
          {{
            $t(
              'completeBlocked.title',
              { title: warning.title, count: warning.prerequisites.length },
              warning.prerequisites.length,
            )
          }}
        </div>
        <p class="q-mb-none text-grey-5">{{ $t('completeBlocked.message') }}</p>
      </q-card-section>
      <q-list :aria-label="$t('completeBlocked.prerequisites')">
        <q-item v-for="prerequisite in warning.prerequisites" :key="prerequisite.id" dense>
          <q-item-section>
            <q-checkbox
              :model-value="ticked.has(prerequisite.id)"
              :disable="!prerequisite.editable"
              :label="prerequisite.title"
              @update:model-value="(on: boolean) => tick(prerequisite.id, on)"
            />
            <!-- Under the title, past the checkbox. -->
            <q-item-label v-if="!prerequisite.editable" caption class="cant-edit">
              {{ $t('completeBlocked.cantEdit') }}
            </q-item-label>
          </q-item-section>
        </q-item>
      </q-list>
      <q-card-section v-if="error !== null" role="alert" class="text-negative q-py-none">
        {{ $t(error) }}
      </q-card-section>
      <q-card-actions :align="phone ? undefined : 'right'" :vertical="phone">
        <q-btn
          v-close-popup
          flat
          no-caps
          :disable="choosing"
          :label="$t('completeBlocked.cancel')"
        />
        <q-btn
          flat
          no-caps
          :disable="ticked.size === 0 || choosing"
          :label="$t('completeBlocked.unlink', ticked.size)"
          @click="choose({ kind: 'unlink', ids: [...ticked] })"
        />
        <q-btn
          flat
          no-caps
          color="primary"
          :disable="ticked.size === 0 || choosing"
          :label="$t('completeBlocked.completeToo', ticked.size)"
          @click="choose({ kind: 'completeToo', ids: [...ticked] })"
        />
        <q-btn
          unelevated
          no-caps
          color="primary"
          :loading="choosing"
          :label="$t('completeBlocked.completeAlone', { title: warning.title })"
          class="ellipsis complete-alone"
          @click="choose({ kind: 'alone' })"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script setup lang="ts">
import type { Id } from '@tdl/domain';
import { useQuasar } from 'quasar';
import { computed, ref } from 'vue';
import type { BlockedWarning, CompleteChoice } from '@/forms/complete-task.ts';

/**
 * The warning before completing a task with open hard prerequisites (Complete a task spec): each
 * prerequisite with a checkbox, all ticked to start (those the user can't change can't be ticked),
 * and Cancel, Unlink them, Complete them too, and Complete "‹task›" alone. The ticks limit the
 * middle two. The caller makes the choice and closes the warning; while `choosing`, the buttons
 * do nothing more.
 */
const props = defineProps<{
  modelValue: boolean;
  warning: BlockedWarning | null;
  /** Translation key of why the last choice failed, if it did. */
  error: string | null;
  choosing: boolean;
}>();
const emit = defineEmits<{
  'update:modelValue': [open: boolean];
  choose: [choice: CompleteChoice];
  /** It has closed, and handed focus back. */
  hide: [];
}>();

const $q = useQuasar();
const phone = computed(() => $q.screen.lt.sm);

const ticked = ref(new Set<Id>());

function tickEditable(): void {
  ticked.value = new Set(
    (props.warning?.prerequisites ?? []).filter((p) => p.editable).map((p) => p.id),
  );
}

function tick(id: Id, on: boolean): void {
  const next = new Set(ticked.value);
  if (on) next.add(id);
  else next.delete(id);
  ticked.value = next;
}

function choose(choice: CompleteChoice): void {
  if (!props.choosing) emit('choose', choice);
}
</script>

<style scoped>
.complete-blocked:not(.phone) {
  width: 560px;
  max-width: 90vw;
}

.complete-blocked.phone {
  width: 100%;
}

.cant-edit {
  padding-left: 40px;
}

.complete-alone {
  max-width: 100%;
}
</style>
