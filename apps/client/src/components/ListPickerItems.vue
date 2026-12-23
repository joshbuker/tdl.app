<template>
  <q-item
    v-for="list in lists"
    :key="list.id"
    v-close-popup
    clickable
    :role="menu ? 'menuitem' : undefined"
    @click="emit('pick', list)"
  >
    <q-item-section side>
      <q-icon :name="list.icon" :style="{ color: list.color }" />
    </q-item-section>
    <q-item-section>
      <q-item-label>{{ list.title }}</q-item-label>
      <q-item-label v-if="list.owner !== null" caption>{{ ownerLabel(list.owner) }}</q-item-label>
    </q-item-section>
  </q-item>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { peopleLabel, SHARE_PEOPLE_KEYS } from '@/display/sharing-display.ts';
import type { DetailList, ListOwner } from '@/display/task-detail-display.ts';

// The lists a task can move to, in task detail's list picker: a menu on wide screens (`menu`), a
// sheet on phones. Each shows its icon in its colour, and who owns it when it isn't the user.
defineProps<{ lists: DetailList[]; menu?: boolean }>();
const emit = defineEmits<{ pick: [list: DetailList] }>();
const { t } = useI18n();

function ownerLabel(owner: ListOwner): string {
  const label = peopleLabel(owner.person, false, 'short', SHARE_PEOPLE_KEYS);
  return 'key' in label ? t(label.key) : label.text;
}
</script>
