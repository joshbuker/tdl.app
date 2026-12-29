<template>
  <SegmentedChoice v-model="model" :label="$t('create.linkKind')" :options="options" />
</template>

<script setup lang="ts">
import type { LinkKind } from '@tdl/domain';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import SegmentedChoice from '@/components/SegmentedChoice.vue';

/** Whether a new link is Required (hard) or Preferred (soft). */
const model = defineModel<LinkKind>({ required: true });
const { t } = useI18n();
const options = computed((): { value: LinkKind; label: string }[] => [
  { value: 'hard', label: t('create.linkKinds.hard') },
  { value: 'soft', label: t('create.linkKinds.soft') },
]);
</script>
