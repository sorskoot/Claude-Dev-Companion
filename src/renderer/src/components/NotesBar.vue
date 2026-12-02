<script setup lang="ts">
import { computed, ref } from 'vue'
import { lineLabel, notePath, notes, removeNotes, type DiffNote } from '../notes'
import Icon from './Icon.vue'

// Shown above the tabs while there are review notes: how many, the list, and "Send to Claude".
const emit = defineEmits<{ (e: 'open', note: DiffNote): void; (e: 'send'): void }>()

const open = ref(false)
const files = computed(() => new Set(notes.value.map((n) => notePath(n.target))).size)
const sorted = computed(() =>
  [...notes.value].sort((a, b) => notePath(a.target).localeCompare(notePath(b.target)) || a.startLine - b.startLine)
)
const where = (n: DiffNote): string => (n.target.kind === 'pr' ? `PR #${n.target.number}` : '')

function discard(): void {
  const count = notes.value.length
  if (window.confirm(`Discard ${count === 1 ? 'this note' : `all ${count} notes`}? They have not been sent to Claude.`)) removeNotes(notes.value.map((n) => n.id))
}
</script>

<template>
  <div v-if="notes.length" class="notes-bar">
    <button class="notes-toggle" :title="open ? 'Hide the notes' : 'Show the notes'" @click="open = !open">
      <Icon name="chevron" :size="11" class="chev" :class="{ open }" />
      <strong>{{ notes.length }} note{{ notes.length === 1 ? '' : 's' }} for Claude</strong>
      <span class="dim">in {{ files }} file{{ files === 1 ? '' : 's' }}</span>
    </button>
    <span class="spacer"></span>
    <button title="Delete all notes without sending them" @click="discard">Discard all</button>
    <button class="primary" title="Put all notes in one prompt in a Claude session and remove them here (you press Enter to send)" @click="emit('send')">
      Send to Claude
    </button>
  </div>
  <div v-if="notes.length && open" class="notes-list">
    <div v-for="n in sorted" :key="n.id" class="row two" @click="emit('open', n)">
      <div class="grow">
        <div>
          <span class="mono">{{ notePath(n.target) }}</span>
          <span class="dim"> · {{ lineLabel(n) }}</span>
          <span v-if="where(n)" class="dim"> · {{ where(n) }}</span>
        </div>
        <div class="note-excerpt">{{ n.body }}</div>
      </div>
      <span class="actions">
        <button class="hover-only" title="Delete this note" @click.stop="removeNotes([n.id])"><Icon name="close" :size="12" /></button>
      </span>
    </div>
  </div>
</template>
