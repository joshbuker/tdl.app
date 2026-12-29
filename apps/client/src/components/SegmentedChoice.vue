<template>
  <!-- Native radios, so arrow keys and screen readers work as for any radio group. A press leaves
  focus where it was: in a dialog's title, say, so a phone's keyboard stays up. -->
  <div role="radiogroup" :aria-label="label" class="choice" @mousedown.prevent>
    <label
      v-for="option in options"
      :key="option.value"
      class="option"
      :class="{ chosen: option.value === model }"
    >
      <input v-model="model" type="radio" :name="name" :value="option.value" class="radio" />
      <q-icon
        v-if="option.value === model"
        name="check"
        size="16px"
        class="q-mr-xs"
        aria-hidden="true"
      />
      {{ option.label }}
    </label>
  </div>
</template>

<script setup lang="ts" generic="T extends string">
import { useId } from 'vue';

// A few options side by side, one of them chosen: a link's kind, or how filters combine.
defineProps<{ label: string; options: readonly { value: T; label: string }[] }>();
const model = defineModel<T>({ required: true });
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
  flex: 1 1 auto;
  align-items: center;
  justify-content: center;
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
