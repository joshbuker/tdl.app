<template>
  <!-- Plain text with its line breaks kept, until a markdown renderer is chosen (open question
  in docs/open-items.md, "Notes shown as formatted markdown"). Notes and link reasons both show
  through here, so a renderer can be dropped in once for both. -->
  <div class="note-text">{{ text }}</div>
</template>

<script setup lang="ts">
/** Text the user wrote as markdown: a task's notes or a link's reason. */
defineProps<{ text: string }>();
</script>

<style scoped>
.note-text {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
