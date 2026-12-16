<script setup lang="ts">
import ModelView from './ModelView.vue'

defineProps<{
  original: string
  modified: string
  path: string
}>()
</script>

<template>
  <div class="model-compare">
    <div class="model-compare-pane">
      <ModelView :src="original" :path="path" label="Before" />
    </div>
    <div class="model-compare-pane">
      <ModelView :src="modified" :path="path" label="After" />
    </div>
  </div>
</template>

<style scoped>
.model-compare {
  position: absolute;
  inset: 0;
  display: flex;
}
.model-compare-pane {
  position: relative;
  flex: 1 1 0;
  min-width: 0;
  min-height: 0;
}
.model-compare-pane + .model-compare-pane {
  border-left: 1px solid var(--border);
}
</style>
