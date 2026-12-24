<template>
  <!-- A status, so a task trashed on another device while open is announced as it syncs in. -->
  <div role="status" class="trash-notice row items-center q-gutter-x-sm q-px-sm q-py-xs">
    <q-icon name="delete" size="20px" class="col-auto" />
    <div class="col">
      <div class="text-weight-medium">
        {{ $t('task.inTrash', { count: trash.daysLeft }, trash.daysLeft) }}
      </div>
      <div class="text-caption">{{ $t('task.trashedBy', { who, when }) }}</div>
      <div v-if="trash.listTitle !== null" class="text-caption">
        {{ $t('trash.restoresList', { list: trash.listTitle }) }}
      </div>
      <div v-if="!trash.restorable" class="text-caption">{{ $t(cantRestoreKey) }}</div>
    </div>
    <div class="col-auto row no-wrap items-center q-gutter-x-xs">
      <q-btn
        v-if="trash.restorable"
        outline
        dense
        no-caps
        padding="2px 10px"
        :label="$t('trash.restore')"
        @click="emit('restore')"
      />
      <!-- Phones: in task detail's ⋯ menu, which calls askDelete. -->
      <q-btn
        v-if="trash.deletable && !phone"
        outline
        dense
        no-caps
        padding="2px 10px"
        :color="danger"
        :label="$t('trash.deletePermanently')"
        @click="askDelete"
      />
    </div>
  </div>

  <!-- The Trash page's confirmation, for one item. -->
  <q-dialog v-model="confirming" aria-labelledby="trash-notice-confirm">
    <q-card style="max-width: 420px">
      <q-card-section id="trash-notice-confirm">
        {{ $t('trash.confirmDelete', { count: 1 }, 1) }}
      </q-card-section>
      <q-card-actions align="right">
        <q-btn v-close-popup flat no-caps :label="$t('trash.cancel')" />
        <q-btn
          v-close-popup
          unelevated
          no-caps
          color="negative"
          :label="$t('trash.deletePermanently')"
          @click="emit('deletePermanently')"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script setup lang="ts">
import { useQuasar } from 'quasar';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useSettings } from '@/composables/useApp.ts';
import { dateTime } from '@/display/date-display.ts';
import { hour12Of } from '@/display/date-text.ts';
import type { DetailTrash } from '@/display/task-detail-display.ts';
import { TRASH_CANT_RESTORE_KEYS } from '@/display/trash-display.ts';

/**
 * The top of a trashed task's detail (Delete a task spec): it's in the Trash, who deleted it and
 * when, the days left, and Restore and Delete permanently for those who may. Delete permanently
 * asks first, as on the Trash page.
 */
const props = defineProps<{ trash: DetailTrash; phone: boolean }>();
const emit = defineEmits<{ restore: []; deletePermanently: [] }>();
const { t, locale } = useI18n();
const settings = useSettings();
const $q = useQuasar();
// As on the Trash page: keeps 4.5:1 on each theme.
const danger = computed(() => ($q.dark.isActive ? 'red-3' : 'negative'));

const who = computed(() =>
  'key' in props.trash.trashedBy ? t(props.trash.trashedBy.key) : props.trash.trashedBy.text,
);
const when = computed(() =>
  dateTime(
    props.trash.at,
    locale.value,
    settings.value.timeZone,
    hour12Of(settings.value.timeFormat),
  ),
);
const cantRestoreKey = computed(() =>
  props.trash.listTitle === null ? TRASH_CANT_RESTORE_KEYS.task : TRASH_CANT_RESTORE_KEYS.list,
);

const confirming = ref(false);
function askDelete(): void {
  if (props.trash.deletable) confirming.value = true;
}
defineExpose({ askDelete });
</script>

<style scoped>
.trash-notice {
  flex: none;
  border-radius: 6px;
  background: rgb(128 128 128 / 18%);
}
</style>
