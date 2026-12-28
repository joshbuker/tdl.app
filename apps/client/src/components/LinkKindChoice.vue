<template>
  <!-- Native radios, so arrow keys and screen readers work as for any radio group. A press leaves
  focus where it was: in the title, so a phone's keyboard stays up. -->
  <div role="radiogroup" :aria-label="$t('create.linkKind')" class="choice" @mousedown.prevent>
    <label v-for="kind in KINDS" :key="kind" class="option" :class="{ chosen: kind === model }">
      <input v-model="model" type="radio" :name="name" :value="kind" class="radio" />
      <q-icon v-if="kind === model" name="check" size="16px" class="q-mr-xs" aria-hidden="true" />
      {{ kind === 'soft' ? $t('create.linkKinds.soft') : $t('create.linkKinds.hard') }}
    </label>
  </div>
</template>

<script setup lang="ts">
import type { LinkKind } from '@tdl/domain';
import { useId } from 'vue';

/** Whether a new link is Required (hard) or Preferred (soft). */
const model = defineModel<LinkKind>({ required: true });
const KINDS: readonly LinkKind[] = ['hard', 'soft'];
const name = useId();
</script>

<style scoped>
.choice {
  display: inline-flex;
  border: 1px solid #808080;
  border-radius: 16px;
}

.option {
  position: relative;
  display: flex;
  align-items: center;
  min-height: 28px;
  padding: 0 12px;
  cursor: pointer;
}

.option:first-child {
  border-radius: 15px 0 0 15px;
}

.option:last-child {
  border-radius: 0 15px 15px 0;
}

.chosen {
  background: rgba(10, 132, 255, 0.33);
}

/* Over its whole label, unseen: the label shows its state. */
.radio {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}

.option:has(:focus-visible) {
  outline: 2px solid currentColor;
  outline-offset: 2px;
}
</style>
