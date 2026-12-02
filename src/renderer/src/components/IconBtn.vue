<script setup lang="ts">
import Icon from './Icon.vue'

// Square icon button with a tooltip; the optional default slot adds a text label (used for the Pull button).
defineProps<{ icon: string; title: string; active?: boolean; primary?: boolean; disabled?: boolean }>()
</script>

<template>
  <button class="icon-btn" :class="{ active, primary }" :title="title" :aria-label="title" :disabled="disabled">
    <Icon :name="icon" />
    <slot />
  </button>
</template>
