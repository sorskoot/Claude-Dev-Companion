<script setup lang="ts">
import { computed } from 'vue'

// Small stroke icon set (16x16 grid, currentColor) so the UI needs no icon font or image files.
const PATHS: Record<string, string> = {
  branch:
    '<circle cx="4.5" cy="3.5" r="1.8"/><circle cx="4.5" cy="12.5" r="1.8"/><circle cx="11.5" cy="5.5" r="1.8"/><path d="M4.5 5.3v5.4M11.5 7.3c0 3-7 1.5-7 3.4"/>',
  file: '<path d="M3.5 1.8h5l4 4v8.4a.8.8 0 0 1-.8.8H3.5a.8.8 0 0 1-.8-.8V2.6a.8.8 0 0 1 .8-.8z"/><path d="M8.5 1.8v4h4"/>',
  refresh: '<path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9"/><path d="M13.5 2.5v3h-3"/>',
  fetch: '<path d="M4.5 11.5a3 3 0 0 1-.3-6 4 4 0 0 1 7.6 1 2.5 2.5 0 0 1-.3 5z"/><path d="M8 7.5v5M6 10.7l2 2 2-2"/>',
  pull: '<path d="M8 2.5v9M4.5 8.2L8 11.7l3.5-3.5M3 14h10"/>',
  folder: '<path d="M2 4.2a.8.8 0 0 1 .8-.8h3.2l1.4 1.6h5.8a.8.8 0 0 1 .8.8v6.4a.8.8 0 0 1-.8.8H2.8a.8.8 0 0 1-.8-.8z"/>',
  window: '<rect x="2" y="3" width="12" height="10" rx="1.2"/><path d="M2 6h12M8 8v3.5M6.2 9.8h3.6"/>',
  changes: '<path d="M8 2.5v6M5 5.5h6M5 12.5h6"/>',
  commit: '<circle cx="8" cy="8" r="2.6"/><path d="M1.5 8h3.9M10.6 8h3.9"/>',
  pr: '<circle cx="4" cy="3.8" r="1.7"/><circle cx="4" cy="12.2" r="1.7"/><circle cx="12" cy="12.2" r="1.7"/><path d="M4 5.5v5M12 10.5V6.5a2 2 0 0 0-2-2H8.5M10 3L8.3 4.5 10 6"/>',
  richdiff:
    '<rect x="2" y="2" width="12" height="12" rx="1.2"/><path d="M8 4.5v4M6 6.5h4M6 11.2h4"/>',
  eye: '<path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/>',
  image: '<rect x="2" y="3" width="12" height="10" rx="1.2"/><circle cx="5.6" cy="6.3" r="1.1"/><path d="M3 12.6l3.6-3.4 2.2 2 2-1.9 3.1 2.9"/>',
  chevron: '<path d="M6 3.5L10.5 8 6 12.5"/>',
  expand: '<path d="M4 3.5l4 4 4-4M4 8.5l4 4 4-4"/>',
  collapse: '<path d="M4 7.5l4-4 4 4M4 12.5l4-4 4 4"/>',
  search: '<circle cx="7" cy="7" r="4.2"/><path d="M10.2 10.2L14 14"/>',
  plus: '<path d="M8 3v10M3 8h10"/>',
  pin: '<path d="M6 2h4l-.5 4.2 2.2 2.6H4.3l2.2-2.6z"/><path d="M8 8.8v5.2"/>',
  close: '<path d="M4 4l8 8M12 4l-8 8"/>',
  play: '<path d="M4.5 2.8v10.4L13 8z"/>',
  trash: '<path d="M2.8 4.2h10.4M6.2 4.2V2.8h3.6v1.4M4.2 4.2l.6 9h6.4l.6-9M6.6 6.8v4M9.4 6.8v4"/>',
  terminal: '<rect x="1.8" y="2.8" width="12.4" height="10.4" rx="1.2"/><path d="M4.6 6.2L7 8.4 4.6 10.6M8.4 10.8h3"/>'
}

const props = withDefaults(defineProps<{ name: string; size?: number }>(), { size: 16 })
const html = computed(() => PATHS[props.name] ?? '')
</script>

<template>
  <svg
    class="icon"
    viewBox="0 0 16 16"
    :width="size"
    :height="size"
    fill="none"
    stroke="currentColor"
    stroke-width="1.5"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    v-html="html"
  ></svg>
</template>
