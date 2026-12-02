<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { FEEDBACK_BODY_MAX, FEEDBACK_TITLE_MAX, type FeedbackKind } from '../../../shared/api'
import { errorMessage } from '../util'

const props = defineProps<{ open: boolean; kind: FeedbackKind }>()
const emit = defineEmits<{ close: [] }>()

const kind = ref<FeedbackKind>(props.kind)
const title = ref('')
const description = ref('')
const busy = ref(false)
const error = ref('')
const created = ref('')
const titleEl = ref<HTMLInputElement | null>(null)

watch(
  () => props.open,
  (open) => {
    if (!open) return
    kind.value = props.kind
    error.value = ''
    created.value = ''
    void nextTick(() => titleEl.value?.focus())
  }
)

async function submit(): Promise<void> {
  if (busy.value || !title.value.trim()) return
  busy.value = true
  error.value = ''
  try {
    created.value = await window.api.createFeedbackIssue(kind.value, title.value, description.value)
    title.value = ''
    description.value = ''
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    busy.value = false
  }
}

function openIssue(): void {
  void window.api.openExternal(created.value)
}

function onKey(ev: KeyboardEvent): void {
  if (ev.key === 'Escape') emit('close')
  else if (ev.key === 'Enter' && ev.ctrlKey && !created.value) void submit()
}
</script>

<template>
  <div v-if="open" class="fb-backdrop" @mousedown.self="emit('close')" @keydown="onKey">
    <div class="fb-dialog" role="dialog" aria-modal="true" aria-label="Send feedback">
      <template v-if="!created">
        <h3>{{ kind === 'bug' ? 'Report a bug' : 'Suggest an idea' }}</h3>
        <div class="fb-kinds">
          <label><input v-model="kind" type="radio" value="bug" /> Bug</label>
          <label><input v-model="kind" type="radio" value="idea" /> Idea</label>
        </div>
        <label class="fb-field">
          Title
          <input ref="titleEl" v-model="title" type="text" :maxlength="FEEDBACK_TITLE_MAX" :placeholder="kind === 'bug' ? 'What went wrong?' : 'What would make this better?'" />
        </label>
        <label class="fb-field">
          Description
          <textarea
            v-model="description"
            rows="8"
            :maxlength="FEEDBACK_BODY_MAX"
            :placeholder="kind === 'bug' ? 'What did you do, what did you expect, what happened instead?' : 'Describe the idea and why it would help.'"
          ></textarea>
        </label>
        <div class="dim fb-note">Creates a public issue on GitHub with your gh login. Ctrl+Enter sends.</div>
        <div v-if="error" class="error" style="white-space: pre-wrap">{{ error }}</div>
        <div class="fb-buttons">
          <button class="ghost" :disabled="busy" @click="emit('close')">Cancel</button>
          <button class="primary" :disabled="busy || !title.trim()" @click="submit">{{ busy ? 'Creating issue...' : 'Create issue' }}</button>
        </div>
      </template>
      <template v-else>
        <h3>Issue created</h3>
        <p>Thanks! It is on GitHub now.</p>
        <div class="fb-buttons">
          <button class="ghost" @click="emit('close')">Close</button>
          <button class="primary" @click="openIssue">Open issue</button>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.fb-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
}
.fb-dialog {
  width: 520px;
  max-width: 92vw;
  background: var(--bg-alt);
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
h3 {
  margin: 0;
}
.fb-kinds {
  display: flex;
  gap: 16px;
}
.fb-field {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
}
.fb-field input,
.fb-field textarea {
  background: var(--bg);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius);
  padding: 5px 8px;
  outline: none;
  font: inherit;
  color: inherit;
  resize: vertical;
}
.fb-field input:focus,
.fb-field textarea:focus {
  border-color: var(--accent);
}
.fb-note {
  font-size: 12px;
}
.fb-buttons {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
