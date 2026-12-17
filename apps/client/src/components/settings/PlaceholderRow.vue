<template>
  <!-- Disabled for assistive technology; not dimmed, so the note stays readable. -->
  <q-item aria-disabled="true">
    <q-item-section side><q-icon name="block" /></q-item-section>
    <q-item-section>
      <q-item-label>{{ $t(placeholder.labelKey) }}</q-item-label>
      <q-item-label caption>
        {{
          $t('placeholders.message', { feature: $t(placeholder.labelKey), plan: placeholder.plan })
        }}
      </q-item-label>
    </q-item-section>
  </q-item>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { PLACEHOLDERS, type PlaceholderKey } from '@/shell/placeholders.ts';

// A setting that isn't built yet: shown disabled where it will be, saying which plan builds it.
const props = defineProps<{ placeholderKey: PlaceholderKey }>();

const placeholder = computed(() => PLACEHOLDERS[props.placeholderKey]);
</script>
