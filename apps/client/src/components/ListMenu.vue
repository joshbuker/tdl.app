<template>
  <q-btn
    flat
    round
    dense
    size="sm"
    icon="more_vert"
    class="list-menu"
    :data-list-menu="entry.listId"
    :aria-label="$t('listMenu.menu', { title: entry.label ?? '' })"
    aria-haspopup="menu"
  >
    <q-menu>
      <q-list dense style="min-width: 180px">
        <template v-if="controls.edit">
          <q-item v-close-popup clickable role="menuitem" @click="emit('rename')">
            <q-item-section side><q-icon name="edit" /></q-item-section>
            <q-item-section>{{ $t('listMenu.rename') }}</q-item-section>
          </q-item>
          <q-item v-close-popup clickable role="menuitem" @click="emit('style')">
            <q-item-section side><q-icon name="palette" /></q-item-section>
            <q-item-section>{{ $t('listMenu.style') }}</q-item-section>
          </q-item>
        </template>
        <q-item v-close-popup clickable role="menuitem" :disable="first" @click="emit('move', -1)">
          <q-item-section side><q-icon name="arrow_upward" /></q-item-section>
          <q-item-section>{{ $t('listMenu.moveUp') }}</q-item-section>
        </q-item>
        <q-item v-close-popup clickable role="menuitem" :disable="last" @click="emit('move', 1)">
          <q-item-section side><q-icon name="arrow_downward" /></q-item-section>
          <q-item-section>{{ $t('listMenu.moveDown') }}</q-item-section>
        </q-item>
        <q-item
          v-if="controls.share"
          v-close-popup
          clickable
          role="menuitem"
          @click="emit('share')"
        >
          <q-item-section side><q-icon name="share" /></q-item-section>
          <q-item-section>{{ $t('listMenu.share') }}</q-item-section>
        </q-item>
        <!-- Only the owner deletes a list; deleting comes with the Trash (plan 4). -->
        <q-separator v-if="controls.delete" />
        <q-item
          v-if="controls.delete"
          v-close-popup
          clickable
          role="menuitem"
          :to="placeholderPath('deleteList')"
        >
          <q-item-section side><q-icon name="delete" /></q-item-section>
          <q-item-section>{{ $t('listMenu.delete') }}</q-item-section>
        </q-item>
      </q-list>
    </q-menu>
  </q-btn>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useApp, useDevice } from '@/composables/useApp.ts';
import { listControls } from '@/display/sharing-display.ts';
import type { ListEntry } from '@/shell/navigation.ts';
import { placeholderPath } from '@/shell/placeholders.ts';

// A list's ⋮ in the sidebar and Browse: Rename (in place), Color and icon, Move up and Move down,
// Share, and Delete, a placeholder until plan 4. The parent does each, and hosts the dialogs, which
// stay open if the list leaves the sidebar (as when leaving a shared list).
const props = defineProps<{ entry: ListEntry; first: boolean; last: boolean }>();
const emit = defineEmits<{ rename: []; style: []; share: []; move: [by: -1 | 1] }>();
const { state } = useApp();
const device = useDevice();

const controls = computed(() =>
  state.value.kind === 'ready' && device.value !== null
    ? listControls(device.value, state.value.me.userId, props.entry.listId)
    : { addTasks: false, edit: false, delete: false, share: false },
);
</script>

<style scoped>
/* At least 24 px, as WCAG 2.2 asks of targets. */
.list-menu {
  min-width: 28px;
  min-height: 28px;
}
</style>
