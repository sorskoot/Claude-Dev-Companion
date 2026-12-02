<script setup lang="ts">
import { nextTick, ref } from 'vue'

defineProps<{ query: string; count: number; index: number; note?: string }>()
const emit = defineEmits<{
  (e: 'update:query', v: string): void
  (e: 'step', dir: 1 | -1): void
  (e: 'close'): void
}>()

const input = ref<HTMLInputElement>()
defineExpose({ focus: () => nextTick(() => (input.value?.focus(), input.value?.select())) })

function onKey(ev: KeyboardEvent): void {
  if (ev.key === 'Enter') {
    ev.preventDefault()
    emit('step', ev.shiftKey ? -1 : 1)
  } else if (ev.key === 'Escape') {
    ev.preventDefault()
    emit('close')
  }
}
</script>

<template>
  <div class="findbar" @keydown="onKey">
    <input
      ref="input"
      type="text"
      placeholder="Find in document"
      :value="query"
      spellcheck="false"
      @input="emit('update:query', ($event.target as HTMLInputElement).value)"
    />
    <span class="dim count">{{ note ?? (query ? (count ? `${index + 1} / ${count}` : 'No results') : '') }}</span>
    <button class="ghost" title="Previous (Shift+Enter)" :disabled="!count" @click="emit('step', -1)">&#8593;</button>
    <button class="ghost" title="Next (Enter)" :disabled="!count" @click="emit('step', 1)">&#8595;</button>
    <button class="ghost" title="Close (Esc)" @click="emit('close')">&#10005;</button>
  </div>
</template>
