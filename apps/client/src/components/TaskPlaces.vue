<template>
  <q-btn
    ref="button"
    flat
    dense
    no-caps
    no-wrap
    class="places text-caption muted"
    :class="{ phone }"
    :aria-label="phone ? $t('tree.places', { count: places.length }) : undefined"
    aria-haspopup="dialog"
    :aria-expanded="shown ? 'true' : 'false'"
    :tabindex="tabindex"
    data-control="places"
    @click.stop="open"
  >
    <template v-if="phone">
      <q-icon name="filter_none" size="14px" class="q-mr-xs" />{{ places.length }}
    </template>
    <template v-else>
      {{ first === null ? $t('tree.alsoTop') : $t('tree.alsoUnder', { title: first }) }}
      <!-- "+1", read out as "and 1 more". -->
      <span
        v-if="places.length > 2"
        role="img"
        class="q-ml-xs"
        :aria-label="$t('tree.morePlacesLabel', { count: places.length - 2 })"
        >{{ $t('tree.morePlaces', { count: places.length - 2 }) }}</span
      >
    </template>
  </q-btn>
  <!-- Made when first opened, as a tree has many rows. -->
  <component
    :is="phone ? QDialog : QMenu"
    v-if="opened"
    v-model="shown"
    v-bind="
      phone
        ? { position: 'bottom', 'aria-label': name }
        : { target, noParentEvent: true, offset: [0, 4], role: 'dialog', 'aria-label': name }
    "
  >
    <q-card flat :class="{ 'full-width': phone }">
      <!-- The popover and the sheet are named after it already. -->
      <q-card-section class="heading text-caption muted" aria-hidden="true">
        {{ name }}
      </q-card-section>
      <q-list :dense="!phone" role="list">
        <q-item v-for="(place, index) in places" :key="index" role="listitem">
          <q-item-section>
            {{ index === 0 ? $t('tree.here', { place: placeName(place) }) : placeName(place) }}
          </q-item-section>
        </q-item>
      </q-list>
    </q-card>
  </component>
</template>

<script setup lang="ts">
import { QDialog, QMenu, type QBtn } from 'quasar';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

// Where else a task of the tree is: "also under Fix gate latch +1", or on phones how many places it
// is in. It opens the list of them, for reading only: a popover, and on phones a sheet.
const props = defineProps<{
  title: string;
  /** What it is under, the one here first; null is the top level (see `rowPlaces`). */
  places: readonly (string | null)[];
  phone: boolean;
  tabindex: number;
}>();
const { t } = useI18n();

const name = computed(() => t('tree.isUnder', { title: props.title }));
const first = computed(() => props.places[1] ?? null);
const placeName = (place: string | null): string => place ?? t('tree.topLevel');

const shown = ref(false);
const opened = ref(false);
const button = ref<QBtn | null>(null);
const target = ref<HTMLElement | undefined>(undefined);

function open(): void {
  target.value = button.value?.$el as HTMLElement | undefined;
  // Quasar gives focus back to what had it as the list opened, and Safari gives a button none when
  // it's pressed.
  target.value?.focus({ preventScroll: true });
  opened.value = true;
  shown.value = !shown.value;
}
</script>

<style scoped>
.places {
  min-height: 24px;
  padding: 0 4px;
}

/* As high as its line. For a finger it reaches up too, but only 6 px, to stay off the letters of the
   title above it. */
.places.phone {
  min-width: 44px;
  min-height: 22px;
  justify-content: flex-start;
}

.places.phone::after {
  position: absolute;
  inset: -6px 0 0;
  content: '';
}

.heading {
  padding-bottom: 4px;
  overflow-wrap: anywhere;
}
</style>
