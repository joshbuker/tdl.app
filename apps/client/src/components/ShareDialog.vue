<template>
  <q-dialog
    :model-value="modelValue"
    aria-labelledby="share-title"
    @update:model-value="(open: boolean) => emit('update:modelValue', open)"
  >
    <q-card v-if="view !== null" style="min-width: 320px">
      <q-card-section>
        <div id="share-title" class="text-h6">{{ $t('share.title') }}</div>
      </q-card-section>

      <q-card-section v-if="view.canInvite">
        <q-form class="q-gutter-sm" @submit="invite">
          <q-input v-model="username" :label="$t('share.username')" autocapitalize="off" />
          <q-option-group
            v-model="role"
            :options="roleOptions"
            inline
            :aria-label="$t('share.role')"
            role="radiogroup"
          />
          <q-btn
            type="submit"
            color="secondary"
            :label="$t('share.invite')"
            :loading="busy"
            :disable="username.trim() === ''"
          />
        </q-form>
      </q-card-section>

      <q-card-section>
        <section :aria-label="$t('share.collaborators')">
          <div class="text-subtitle1">{{ $t('share.collaborators') }}</div>
          <q-list v-if="view.collaborators.length > 0 || view.invited.length > 0" dense>
            <q-item v-for="row in view.collaborators" :key="row.grantId">
              <q-item-section>
                <q-item-label>
                  {{ collaboratorLabel(row) }}
                </q-item-label>
                <q-item-label caption>{{ $t(`share.roles.${row.role}`) }}</q-item-label>
              </q-item-section>
              <q-item-section v-if="row.removable" side>
                <q-btn
                  flat
                  dense
                  color="negative"
                  :label="$t('share.remove')"
                  :aria-label="$t('share.removeRole', { role: $t(`share.roles.${row.role}`) })"
                  @click="remove(row.grantId)"
                />
              </q-item-section>
            </q-item>
            <!-- Held for Undo: the invitation is sent once its notice goes. -->
            <q-item v-for="row in view.invited" :key="`invited:${row.username}`">
              <q-item-section>
                <q-item-label>{{ row.username }}</q-item-label>
                <q-item-label caption>{{ $t('share.waiting') }}</q-item-label>
              </q-item-section>
            </q-item>
          </q-list>
          <p v-else class="text-grey">{{ $t('share.nobody') }}</p>
        </section>
      </q-card-section>

      <q-card-actions align="right">
        <q-btn
          v-if="view.leaveGrantIds.length > 0"
          flat
          color="negative"
          :label="$t('share.leave')"
          @click="leave"
        />
        <q-btn v-close-popup flat :label="$t('share.close')" />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script setup lang="ts">
import type { ShareRole } from '@tdl/app-core';
import type { ShareTarget } from '@tdl/domain';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useApp, useDevice, usePeople } from '@/composables/useApp.ts';
import { useHeld } from '@/composables/useUndo.ts';
import {
  SHARE_PEOPLE_KEYS,
  peopleLabel,
  shareView,
  type CollaboratorRow,
} from '@/display/sharing-display.ts';
import { notices } from '@/shell/notices.ts';

const props = defineProps<{ modelValue: boolean; target: ShareTarget }>();
const emit = defineEmits<{ 'update:modelValue': [open: boolean]; left: [] }>();

const { state } = useApp();
const device = useDevice();
const person = usePeople();
const { t } = useI18n();

const held = useHeld();
const view = computed(() =>
  state.value.kind === 'ready' && device.value !== null
    ? shareView(
        device.value,
        state.value.me.userId,
        props.target,
        held.value?.kind === 'request' ? held.value.request : null,
      )
    : null,
);

/** Who holds the grant: the full label, since the dialog has room. */
function collaboratorLabel(row: CollaboratorRow): string {
  const label = peopleLabel(person.value(row.userId), row.you, 'full', SHARE_PEOPLE_KEYS);
  return 'key' in label ? t(label.key) : label.text;
}

const roles: ShareRole[] = ['editor', 'commenter', 'viewer'];
const roleOptions = computed(() =>
  roles.map((value) => ({ value, label: t(`share.roles.${value}`) })),
);

const username = ref('');
const role = ref<ShareRole>('editor');
const busy = ref(false);

watch(
  () => props.modelValue,
  (open) => {
    if (open) username.value = '';
  },
);

// Each change is held with an Undo notice, and made on the server once the notice goes; until
// then the dialog shows it as done. A request the server refuses then shows an error notice.

async function invite(): Promise<void> {
  const current = state.value;
  if (busy.value || current.kind !== 'ready') return;
  busy.value = true;
  const name = username.value.trim();
  try {
    await current.undo.request(
      { kind: 'invite', target: props.target, username: name, role: role.value },
      notices.invited(name),
    );
    username.value = '';
  } finally {
    busy.value = false;
  }
}

async function remove(grantId: string): Promise<void> {
  if (state.value.kind !== 'ready') return;
  await state.value.undo.request({ kind: 'removeGrants', grantIds: [grantId] }, notices.removed());
}

async function leave(): Promise<void> {
  if (view.value === null || state.value.kind !== 'ready') return;
  const grantIds = view.value.leaveGrantIds;
  await state.value.undo.request({ kind: 'removeGrants', grantIds }, notices.left());
  emit('update:modelValue', false);
  emit('left');
}
</script>
