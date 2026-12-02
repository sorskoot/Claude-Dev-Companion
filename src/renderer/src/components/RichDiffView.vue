<script setup lang="ts">
import { ref, watchEffect } from 'vue'
import { renderRichDiff } from '../richdiff'
import { renderDiagrams } from '../mermaid'

const props = defineProps<{ original: string; modified: string }>()
const emit = defineEmits<{ (e: 'changes', n: number): void }>()

const el = ref<HTMLElement>()

watchEffect(() => {
  if (!el.value) return
  const { fragment, changes } = renderRichDiff(props.original, props.modified)
  el.value.replaceChildren(fragment)
  void renderDiagrams(el.value)
  emit('changes', changes)
})

function onClick(ev: MouseEvent): void {
  const a = (ev.target as HTMLElement).closest('a')
  if (!a) return
  ev.preventDefault()
  const href = a.getAttribute('href') ?? ''
  if (/^https?:/i.test(href)) void window.api.openExternal(href)
}
</script>

<template>
  <div ref="el" class="md" @click="onClick"></div>
</template>
