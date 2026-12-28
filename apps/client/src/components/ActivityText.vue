<template>
  <!-- A task or list without a title to show is set apart from titles. -->
  <i v-if="isPlaceholder(text)">{{ renderText(t, text) }}</i>
  <template v-else-if="'text' in text">{{ text.text }}</template>
  <i18n-t v-else :keypath="text.key" scope="global" tag="span">
    <template v-for="(value, name) in text.params" :key="name" #[name]>
      <template v-if="typeof value === 'string'">{{ value }}</template>
      <ActivityText v-else :text="value" />
    </template>
  </i18n-t>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { isPlaceholder } from '@/display/activity/section.ts';
import { renderText, type Text } from '@/display/date-text.ts';

/** A text of the Activity section, whose parts can look different. */
defineProps<{ text: Text }>();
const { t } = useI18n();
</script>
