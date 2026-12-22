<template>
  <q-list separator>
    <PlaceholderRow v-for="key in before" :key="key" :placeholder-key="key" />
    <q-item>
      <q-item-section>
        <DevicesSection />
      </q-item-section>
    </q-item>
    <q-item>
      <q-item-section>
        <div>
          <q-btn outline no-caps icon="logout" :label="$t('layout.logOut')" @click="logOut" />
        </div>
      </q-item-section>
    </q-item>
    <PlaceholderRow v-for="key in after" :key="key" :placeholder-key="key" />
  </q-list>
</template>

<script setup lang="ts">
import DevicesSection from '@/components/settings/DevicesSection.vue';
import PlaceholderRow from '@/components/settings/PlaceholderRow.vue';
import { useLogOut } from '@/composables/useLogOut.ts';
import { CATEGORY_PLACEHOLDERS } from '@/display/settings-display.ts';

// Account: username and email, password and two-step login (not built yet), the devices logged
// in, Log out, and deleting the account (not built yet). These belong to the account, so they're
// the same in both modes.
const logOut = useLogOut();

const rows = CATEGORY_PLACEHOLDERS.account;
// Deleting the account comes last, after the devices and Log out.
const before = rows.filter((key) => key !== 'settings.account.delete');
const after = rows.filter((key) => key === 'settings.account.delete');
</script>
