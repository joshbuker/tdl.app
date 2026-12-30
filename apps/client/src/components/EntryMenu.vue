<template>
  <q-btn
    flat
    round
    dense
    size="sm"
    icon="more_vert"
    class="entry-menu"
    :data-entry-menu="entryId(entry)"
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
          <q-item
            v-if="controls.style"
            v-close-popup
            clickable
            role="menuitem"
            @click="emit('style')"
          >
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
        <!-- Only the owner deletes a list (to the Trash, with its tasks) or a tag. -->
        <q-separator v-if="controls.delete" />
        <q-item
          v-if="controls.delete"
          v-close-popup
          clickable
          role="menuitem"
          @click="emit('delete')"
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
import { listControls, tagControls } from '@/display/sharing-display.ts';
import { entryId, type OwnEntry } from '@/shell/navigation.ts';

// The ⋮ of a list, tag or saved preset in the sidebar and Browse: Rename (in place), Color and icon
// (not for a saved preset), Move up and Move down, Share (lists only), and Delete. The parent does each, and hosts the dialogs, which
// stay open if the entry leaves the sidebar (as when leaving a shared list).
const props = defineProps<{ entry: OwnEntry; first: boolean; last: boolean }>();
const emit = defineEmits<{
  rename: [];
  style: [];
  share: [];
  move: [by: -1 | 1];
  delete: [];
}>();
const { state } = useApp();
const device = useDevice();

const controls = computed(() => {
  // Always the user's own.
  if ('savedId' in props.entry) return { edit: true, style: false, delete: true, share: false };
  if (state.value.kind !== 'ready' || device.value === null) {
    return { edit: false, style: false, delete: false, share: false };
  }
  const { userId } = state.value.me;
  const offered =
    'listId' in props.entry
      ? listControls(device.value, userId, props.entry.listId)
      : tagControls(device.value, userId, props.entry.tagId);
  return { ...offered, style: offered.edit };
});
</script>

<style scoped>
/* At least 24 px, as WCAG 2.2 asks of targets. */
.entry-menu {
  min-width: 28px;
  min-height: 28px;
}
</style>
