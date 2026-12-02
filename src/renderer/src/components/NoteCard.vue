<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue'

// One review note inside a diff, under the line it is about. Rendered by noteZones.ts into a Monaco overlay, so it gets
// its data and callbacks as props (it lives outside the app's component tree: no inject here).
const props = defineProps<{
  label: string
  body: string
  /** Starts in edit mode: a new note. Cancel then discards it. */
  draft?: boolean
  onSave: (body: string) => void
  onCancel?: () => void
  onRemove?: () => void
}>()

const editing = ref(!!props.draft)
const text = ref(props.body)
const input = ref<HTMLTextAreaElement>()

function edit(): void {
  text.value = props.body
  editing.value = true
  void nextTick(() => input.value?.focus())
}

function save(): void {
  const body = text.value.trim()
  if (!body) return
  props.onSave(body)
  editing.value = false
}

function cancel(): void {
  if (props.draft) props.onCancel?.()
  else editing.value = false
}

function onKey(e: KeyboardEvent): void {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault()
    save()
  } else if (e.key === 'Escape') {
    e.preventDefault()
    cancel()
  }
}

onMounted(() => {
  if (editing.value) void nextTick(() => input.value?.focus())
})
</script>

<template>
  <div class="note-card" :class="{ editing }">
    <div class="note-head">
      <span class="note-who">Note for Claude</span>
      <span class="dim">{{ label }}</span>
      <span class="note-spacer"></span>
      <template v-if="!editing">
        <button class="note-link" @click="edit">Edit</button>
        <button class="note-link" @click="onRemove?.()">Delete</button>
      </template>
    </div>
    <template v-if="editing">
      <textarea
        ref="input"
        v-model="text"
        rows="3"
        placeholder="What should Claude do here? (Ctrl+Enter to save, Esc to cancel)"
        @keydown.stop="onKey"
      ></textarea>
      <div class="note-actions">
        <button @click="cancel">Cancel</button>
        <button class="primary" :disabled="!text.trim()" @click="save">{{ draft ? 'Add note' : 'Save' }}</button>
      </div>
    </template>
    <div v-else class="note-body">{{ body }}</div>
  </div>
</template>
