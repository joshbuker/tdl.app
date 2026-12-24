<template>
  <section aria-labelledby="devices-heading">
    <h3 id="devices-heading" class="text-subtitle1 q-my-sm">{{ $t('devices.title') }}</h3>
    <div v-if="error !== null" role="alert" class="text-negative">{{ $t(error) }}</div>
    <q-list separator>
      <q-item v-for="session in sessions" :key="session.id">
        <q-item-section>
          <q-item-label class="ellipsis">{{ deviceName(session) }}</q-item-label>
          <q-item-label caption>
            {{
              session.lastSyncedAt === null
                ? $t('devices.neverSynced')
                : $t('devices.lastSynced', {
                    when: dateTime(
                      session.lastSyncedAt,
                      locale,
                      settings.timeZone,
                      hour12Of(settings.timeFormat),
                    ),
                  })
            }}
          </q-item-label>
        </q-item-section>
        <q-item-section side>
          <q-badge v-if="session.current" color="secondary" :label="$t('devices.current')" />
          <q-btn
            v-else
            flat
            color="negative"
            :label="$t('devices.revoke')"
            :aria-label="$t('devices.revokeDevice', { device: deviceName(session) })"
            @click="revoke(session.id)"
          />
        </q-item-section>
      </q-item>
    </q-list>
  </section>
</template>

<script setup lang="ts">
import type { SessionView } from '@tdl/app-core';
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useApp, useSettings } from '@/composables/useApp.ts';
import { dateTime } from '@/display/date-display.ts';
import { hour12Of } from '@/display/date-text.ts';
import { formErrors } from '@/forms/account-forms.ts';

// The devices logged in to the account, each but this one with Revoke: a section of Settings →
// Account.
const { controller } = useApp();
const settings = useSettings();
const { t, locale } = useI18n();
const sessions = ref<SessionView[]>([]);
const error = ref<string | null>(null);

function deviceName(session: SessionView): string {
  return session.userAgent ?? t('devices.unknownDevice');
}

async function load(): Promise<void> {
  try {
    sessions.value = await controller.server().sessions();
    error.value = null;
  } catch (failure) {
    error.value = formErrors(failure, []).form;
  }
}

onMounted(load);

async function revoke(id: string): Promise<void> {
  try {
    await controller.server().revokeSession(id);
  } catch (failure) {
    error.value = formErrors(failure, []).form;
    return;
  }
  await load();
}
</script>
