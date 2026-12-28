<template>
  <!-- Persistent: nothing can be changed while the device's data is being deleted. -->
  <q-dialog :model-value="modelValue" persistent aria-labelledby="logging-out-title">
    <q-card>
      <q-card-section class="row items-center no-wrap q-gutter-sm" role="status">
        <q-spinner color="primary" size="24px" aria-hidden="true" />
        <span id="logging-out-title">{{ $t('logOut.inProgress') }}</span>
      </q-card-section>
    </q-card>
  </q-dialog>
</template>

<script setup lang="ts">
defineProps<{ modelValue: boolean }>();
</script>
