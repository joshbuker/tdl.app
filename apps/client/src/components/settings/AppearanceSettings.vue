<template>
  <q-list />
</template>

<script setup lang="ts">
import type { SettingsMode } from '@/display/settings-display.ts';

// Appearance: theme, text size, time format, background, how long notices stay, and sounds.
defineProps<{ mode: SettingsMode }>();
</script>
