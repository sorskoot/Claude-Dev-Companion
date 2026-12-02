<script setup lang="ts">
import { inject, onBeforeUnmount, ref, watch } from 'vue'
import Icon from './Icon.vue'
import claudeMark from '../assets/claude.svg'
import { askClaudeKey, type AskOptions } from '../claude'

export interface AskItem extends AskOptions {
  label: string
  text: string
}

defineProps<{ items: AskItem[] }>()

const ask = inject(askClaudeKey)
const open = ref(false)
const root = ref<HTMLElement>()

const onDown = (e: MouseEvent) => {
  if (!root.value?.contains(e.target as Node)) open.value = false
}
const onKey = (e: KeyboardEvent) => {
  if (e.key === 'Escape') open.value = false
}
watch(open, (o) => {
  if (o) {
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
  } else {
    document.removeEventListener('mousedown', onDown)
    document.removeEventListener('keydown', onKey)
  }
})
onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onDown)
  document.removeEventListener('keydown', onKey)
})

function choose(item: AskItem): void {
  open.value = false
  void ask?.(item.text, { pr: item.pr, newSession: item.newSession })
}
</script>

<template>
  <div ref="root" class="ask">
    <button class="ask-btn" :class="{ open }" title="Put a prepared prompt into a Claude session (you review it before sending)" @click="open = !open">
      <img :src="claudeMark" alt="" />Ask Claude<Icon name="chevron" :size="11" class="caret" />
    </button>
    <div v-if="open" class="menu" role="menu">
      <button v-for="i in items" :key="i.label" class="menu-item" role="menuitem" @click="choose(i)">
        <span class="menu-label">{{ i.label }}</span>
        <span class="menu-hint">{{ i.text }}</span>
      </button>
    </div>
  </div>
</template>
