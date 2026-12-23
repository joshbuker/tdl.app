<template>
  <!-- Notes and link reasons both show through here, so the markdown library can change without
  touching any screen (docs/design-decisions/markdown-rendering.md). -->
  <component :is="inline ? 'span' : 'div'" class="note-text" :class="{ inline }">
    <Rendered />
    <q-btn
      v-if="rendered.truncated"
      flat
      dense
      no-caps
      color="primary"
      :label="$t('task.showAll')"
      class="show-all"
      @click="showAll = true"
    />
  </component>
</template>

<script setup lang="ts">
import { computed, h, ref, type VNode } from 'vue';
import { NOTE_PREVIEW_CHARS, renderMarkdown, type MdNode } from '@/display/markdown.ts';

/**
 * Text the user wrote as markdown, a task's notes or a link's reason, shown formatted. `inline`
 * flattens it to one run of text, for a link's reason under its task. Long text shows its start,
 * with Show all.
 */
const props = defineProps<{ text: string; inline?: boolean }>();

const showAll = ref(false);
const rendered = computed(() =>
  renderMarkdown(
    props.text,
    showAll.value
      ? { inline: props.inline }
      : { inline: props.inline, maxChars: NOTE_PREVIEW_CHARS },
  ),
);

// Links open outside the app (the browser's new tab, or the desktop's and phone's own browser),
// and tell the site nothing about where they came from.
const LINK_ATTRIBUTES = { target: '_blank', rel: 'noopener noreferrer nofollow ugc' };

/** The tree as elements; its depth is capped (MAX_RENDER_DEPTH), so recursion is safe. */
function toVNodes(nodes: MdNode[]): (VNode | string)[] {
  return nodes.map((node) => {
    if (node.kind === 'text') return node.text;
    if (node.tag === 'hr' || node.tag === 'br') return h(node.tag);
    if (node.tag === 'a')
      return h('a', { href: node.href, ...LINK_ATTRIBUTES }, toVNodes(node.children));
    if (node.tag === 'ol' && node.start !== undefined) {
      return h('ol', { start: node.start }, toVNodes(node.children));
    }
    return h(node.tag, toVNodes(node.children));
  });
}

const Rendered = (): (VNode | string)[] => toVNodes(rendered.value.nodes);
</script>

<style scoped>
.note-text {
  overflow-wrap: anywhere;
}

.note-text :deep(p),
.note-text :deep(ul),
.note-text :deep(ol),
.note-text :deep(blockquote),
.note-text :deep(pre) {
  margin: 0 0 0.5em;
}

.note-text > :deep(:last-child) {
  margin-bottom: 0;
}

.show-all {
  display: flex;
  margin-top: 4px;
}

.inline .show-all {
  display: inline-flex;
  margin: 0 0 0 4px;
}

/* Quasar's heading sizes are for pages; in a note they step down from a little above the text. */
.note-text :deep(h1),
.note-text :deep(h2),
.note-text :deep(h3),
.note-text :deep(h4),
.note-text :deep(h5),
.note-text :deep(h6) {
  margin: 0.5em 0 0.25em;
  font-size: 1em;
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: normal;
}

.note-text :deep(h1) {
  font-size: 1.5em;
}

.note-text :deep(h2) {
  font-size: 1.3em;
}

.note-text :deep(h3) {
  font-size: 1.15em;
}

.note-text :deep(ul),
.note-text :deep(ol) {
  padding-left: 1.5em;
}

.note-text :deep(blockquote) {
  padding-left: 0.75em;
  border-left: 3px solid rgba(128, 128, 128, 0.5);
}

.note-text :deep(code) {
  font-family: monospace;
  background: rgba(128, 128, 128, 0.15);
  border-radius: 3px;
  padding: 0 0.2em;
}

.note-text :deep(pre) {
  white-space: pre-wrap;
  background: rgba(128, 128, 128, 0.15);
  border-radius: 4px;
  padding: 0.5em;
}

.note-text :deep(pre code) {
  background: none;
  padding: 0;
}

.note-text :deep(hr) {
  border: none;
  border-top: 1px solid rgba(128, 128, 128, 0.4);
  margin: 0.75em 0;
}

.note-text :deep(a) {
  color: var(--q-primary);
  text-decoration: underline;
}
</style>
