<template>
  <q-page padding>
    <template v-if="labelKey !== null && plan !== null">
      <component :is="inPreset ? 'h2' : 'h1'" class="text-h6">
        {{ $t('placeholders.title') }}
      </component>
      <p>{{ $t('placeholders.message', { feature: $t(labelKey), plan }) }}</p>
    </template>
    <p v-else role="alert">{{ $t('placeholders.notFound') }}</p>
    <q-btn flat no-caps icon="arrow_back" :label="$t('placeholders.back')" @click="back" />
  </q-page>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router';

// What a feature that isn't built yet opens: it says so, and which plan builds it (see
// shell/placeholders.ts). A placeholder never pretends to work.
withDefaults(
  defineProps<{
    labelKey: string | null;
    plan: string | null;
    /** Inside a preset's page, whose header already has the page's heading. */
    inPreset?: boolean;
  }>(),
  { inPreset: false },
);

const router = useRouter();

/** Back where the user came from, or home if the app was opened here. */
async function back(): Promise<void> {
  const state: unknown = window.history.state;
  const from = typeof state === 'object' && state !== null && 'back' in state ? state.back : null;
  if (typeof from === 'string') router.back();
  else await router.push('/');
}
</script>
