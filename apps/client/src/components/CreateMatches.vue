<template>
  <!-- Possible duplicates of the title being typed (Create a task spec): choosing one opens it.
  Opened from task detail (`link`), they're tasks to link instead, those that can't be linked
  disabled with the reason (Link tasks spec). -->
  <div class="create-matches">
    <div class="text-overline muted q-px-sm" aria-live="polite">
      {{
        link
          ? $t('create.linkMatchesCount', { count: view.total })
          : $t('create.matchesCount', { count: view.total })
      }}
    </div>
    <div role="list" :aria-label="link ? $t('create.linkMatches') : $t('create.matches')">
      <div v-for="row in view.rows" :key="row.taskId" role="listitem">
        <q-item
          clickable
          dense
          tag="button"
          class="full-width match"
          :disable="reasonOf(row) !== null"
          :aria-label="labelOf(row)"
          @click="emit('choose', row.taskId)"
        >
          <q-item-section side>
            <q-icon
              :name="row.done ? 'check_circle' : 'radio_button_unchecked'"
              size="18px"
              :color="row.done ? 'grey-6' : undefined"
            />
          </q-item-section>
          <q-item-section>
            <q-item-label :class="{ 'text-strike muted': row.done }" class="ellipsis">
              {{ row.title }}
            </q-item-label>
            <q-item-label v-if="reasonOf(row) !== null" caption>
              {{ reasonOf(row) }}
            </q-item-label>
          </q-item-section>
          <q-item-section v-if="!compact && (row.list !== null || row.done)" side>
            <!-- Not `caption`, which fades a side section's faded text a second time. -->
            <q-item-label class="text-caption muted">
              {{ [row.done ? $t('create.done') : null, row.list].filter(Boolean).join(' · ') }}
            </q-item-label>
          </q-item-section>
          <q-item-section v-if="link && reasonOf(row) === null" side aria-hidden="true">
            <q-badge outline color="secondary" :label="$t('create.link')" class="link-badge" />
          </q-item-section>
        </q-item>
      </div>
    </div>
    <div v-if="view.more > 0" class="text-caption muted q-px-sm q-py-xs">
      {{ $t('create.more', { count: view.more }) }}
    </div>
  </div>
</template>

<script setup lang="ts">
import type { Id, LinkRejection } from '@tdl/domain';
import { useI18n } from 'vue-i18n';
import {
  cantLinkKey,
  type DuplicateRow,
  type DuplicatesView,
  type LinkSide,
} from '@/display/create-display.ts';

// The create dialog's matches: under the chips on wide screens, floating above the sheet on
// phones (`compact`, without the lists, to fit).
const props = defineProps<{
  view: DuplicatesView;
  compact?: boolean;
  /** Linking from task detail: the side, and why each match can't be linked (null if it can). */
  link?: { side: LinkSide; disabled: ReadonlyMap<Id, LinkRejection['code'] | null> } | null;
}>();
const emit = defineEmits<{ choose: [taskId: Id] }>();
const { t } = useI18n();

/** Why the row can't be linked, or null. */
function reasonOf(row: DuplicateRow): string | null {
  const code = props.link?.disabled.get(row.taskId) ?? null;
  return code === null || !props.link ? null : t(cantLinkKey(code, props.link.side));
}

function labelOf(row: DuplicateRow): string {
  const reason = reasonOf(row);
  if (reason !== null) return t('create.cantLinkLabel', { title: row.title, reason });
  return row.done ? t('create.matchDone', { title: row.title }) : row.title;
}
</script>

<style scoped>
/* A button that looks like the list's other rows: no button frame, text from the start. */
.match {
  text-align: start;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
}

.link-badge {
  padding: 2px 8px;
}
</style>
