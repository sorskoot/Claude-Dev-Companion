<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { RunTarget, SavedCommand, ScriptsInfo } from '../../../shared/api'
import { errorMessage } from '../util'
import Icon from './Icon.vue'

// Pick something to run in its own tab: a package.json script, or a command saved for this folder (`aspire run`).
// Type to filter, arrows and Enter (or a click) to run. Saved commands can be added and removed here.
const props = defineProps<{ open: boolean; running: string[] }>()
const emit = defineEmits<{ close: []; run: [target: RunTarget, title: string] }>()

interface Item {
  /** Same as the id of the tab that runs it, so an open one can be marked. */
  key: string
  group: 'scripts' | 'commands'
  name: string
  detail: string
  target: RunTarget
  title: string
  commandId?: string
}

const info = ref<ScriptsInfo | null>(null)
const commands = ref<SavedCommand[]>([])
const loaded = ref(false)
const error = ref('')
const query = ref('')
const index = ref(0)
const input = ref<HTMLInputElement | null>(null)
const list = ref<HTMLElement | null>(null)

// The "add a command" form.
const adding = ref(false)
const newName = ref('')
const newCommand = ref('')
const saving = ref(false)
const commandInput = ref<HTMLInputElement | null>(null)

const items = computed<Item[]>(() => [
  ...(info.value?.scripts ?? []).map((s) => ({
    key: `script:${s.name}`,
    group: 'scripts' as const,
    name: s.name,
    detail: s.command,
    target: { kind: 'script', name: s.name } as RunTarget,
    title: `${info.value!.manager} run ${s.name}`
  })),
  ...commands.value.map((c) => ({
    key: `cmd:${c.id}`,
    group: 'commands' as const,
    name: c.name,
    detail: c.name === c.command ? '' : c.command,
    target: { kind: 'command', id: c.id } as RunTarget,
    title: c.name,
    commandId: c.id
  }))
])

const shown = computed(() => {
  const q = query.value.trim().toLowerCase()
  return q ? items.value.filter((i) => i.name.toLowerCase().includes(q) || i.detail.toLowerCase().includes(q)) : items.value
})

watch(
  () => props.open,
  async (open) => {
    if (!open) return
    query.value = ''
    index.value = 0
    error.value = ''
    adding.value = false
    loaded.value = false
    // Read both every time it is opened: package.json changes while you work.
    try {
      ;[info.value, commands.value] = await Promise.all([window.api.listScripts(), window.api.listCommands()])
      // Nothing to pick from yet: go straight to adding a command.
      if (!items.value.length) adding.value = true
    } catch (e) {
      error.value = errorMessage(e)
    }
    loaded.value = true
    await nextTick()
    ;(adding.value ? commandInput.value : input.value)?.focus()
  }
)
watch(query, () => (index.value = 0))

function choose(item: Item): void {
  emit('run', item.target, item.title)
}

async function startAdding(): Promise<void> {
  adding.value = true
  await nextTick()
  commandInput.value?.focus()
}

async function save(andRun: boolean): Promise<void> {
  if (saving.value || !newCommand.value.trim()) return
  saving.value = true
  error.value = ''
  try {
    const before = new Set(commands.value.map((c) => c.id))
    commands.value = await window.api.saveCommand(newName.value, newCommand.value)
    newName.value = ''
    newCommand.value = ''
    adding.value = false
    const added = commands.value.find((c) => !before.has(c.id))
    if (andRun && added) emit('run', { kind: 'command', id: added.id }, added.name)
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    saving.value = false
  }
}

async function forget(item: Item): Promise<void> {
  if (!item.commandId) return
  error.value = ''
  try {
    commands.value = await window.api.deleteCommand(item.commandId)
    index.value = Math.min(index.value, Math.max(shown.value.length - 1, 0))
  } catch (e) {
    error.value = errorMessage(e)
  }
}

function onKey(ev: KeyboardEvent): void {
  if (ev.key === 'Escape') {
    // Escape first leaves the form, then closes the dialog.
    if (adding.value && items.value.length) adding.value = false
    else emit('close')
    return
  }
  // Keys typed in the form belong to the form.
  if ((ev.target as HTMLElement).closest?.('.sc-form')) return
  if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
    ev.preventDefault()
    const n = shown.value.length
    if (n) index.value = (index.value + (ev.key === 'ArrowDown' ? 1 : -1) + n) % n
    void nextTick(() => list.value?.querySelector('.sc-item.on')?.scrollIntoView({ block: 'nearest' }))
  } else if (ev.key === 'Enter' && shown.value[index.value]) {
    ev.preventDefault()
    choose(shown.value[index.value])
  }
}

const groupTitle = (g: Item['group']): string => (g === 'scripts' ? `package.json scripts (${info.value?.manager})` : 'Saved commands')
</script>

<template>
  <div v-if="open" class="sc-backdrop" @mousedown.self="emit('close')" @keydown="onKey">
    <div class="sc-dialog" role="dialog" aria-modal="true" aria-label="Run a script or command">
      <h3>Run</h3>
      <input v-if="items.length" ref="input" v-model="query" type="text" placeholder="Filter..." />
      <div v-if="error" class="error" style="white-space: pre-wrap">{{ error }}</div>
      <div v-if="!loaded" class="dim">Loading...</div>
      <template v-else>
        <div v-if="items.length && !shown.length" class="dim">Nothing matches.</div>
        <div v-else-if="shown.length" ref="list" class="sc-list" role="listbox">
          <template v-for="(it, i) in shown" :key="it.key">
            <div v-if="i === 0 || shown[i - 1].group !== it.group" class="sc-group dim">{{ groupTitle(it.group) }}</div>
            <div class="sc-row" :class="{ on: i === index }" @mousemove="index = i">
              <button class="sc-item" :class="{ on: i === index }" role="option" :aria-selected="i === index" @click="choose(it)">
                <span class="sc-name">{{ it.name }}<span v-if="running.includes(it.key)" class="chip">open</span></span>
                <span v-if="it.detail" class="sc-cmd dim mono">{{ it.detail }}</span>
              </button>
              <button v-if="it.commandId" class="sc-del" title="Remove this saved command" aria-label="Remove this saved command" @click="forget(it)">
                <Icon name="close" :size="12" />
              </button>
            </div>
          </template>
        </div>
        <div v-if="!items.length && info && !info.hasPackageJson" class="dim">This folder has no package.json. Save a command to run it from here.</div>

        <div v-if="adding" class="sc-form">
          <label>
            Command
            <input
              ref="commandInput"
              v-model="newCommand"
              type="text"
              class="mono"
              placeholder="aspire run"
              spellcheck="false"
              @keydown.enter.exact.prevent="save(true)"
            />
          </label>
          <label>
            Name (optional)
            <input v-model="newName" type="text" placeholder="Shown in the list and on the tab" @keydown.enter.exact.prevent="save(true)" />
          </label>
          <div class="sc-buttons">
            <button class="ghost" :disabled="saving" @click="items.length ? (adding = false) : emit('close')">Cancel</button>
            <button :disabled="saving || !newCommand.trim()" @click="save(false)">Save</button>
            <button class="primary" :disabled="saving || !newCommand.trim()" @click="save(true)">Save and run</button>
          </div>
        </div>
        <button v-else class="sc-add" @click="startAdding"><Icon name="plus" :size="13" />Save a command for this folder</button>
      </template>
      <div class="dim sc-note">Runs in a new tab in the folder. Saved commands are kept per folder, outside the repository.</div>
    </div>
  </div>
</template>

<style scoped>
.sc-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 12vh;
  z-index: 1000;
}
.sc-dialog {
  width: 560px;
  max-width: 92vw;
  max-height: 76vh;
  background: var(--bg-alt);
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
h3 {
  margin: 0;
}
input {
  background: var(--bg);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius);
  padding: 5px 8px;
  outline: none;
  font: inherit;
  color: inherit;
}
input:focus {
  border-color: var(--accent);
}
.sc-list {
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  min-height: 40px;
}
.sc-group {
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  padding: 8px 8px 2px;
}
.sc-row {
  display: flex;
  align-items: center;
  border-radius: var(--radius);
}
.sc-row.on {
  background: var(--bg-hover, rgba(127, 127, 127, 0.18));
}
.sc-item {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  text-align: left;
  background: none;
  border: 0;
  padding: 5px 8px;
  color: inherit;
  cursor: pointer;
}
.sc-name {
  font-weight: 600;
  display: flex;
  gap: 8px;
  align-items: center;
}
.sc-cmd {
  font-size: 12px;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sc-del {
  background: none;
  border: 0;
  padding: 6px;
  color: inherit;
  opacity: 0.5;
  cursor: pointer;
}
.sc-del:hover {
  opacity: 1;
}
.sc-add {
  align-self: flex-start;
  display: flex;
  align-items: center;
  gap: 6px;
}
.sc-form {
  display: flex;
  flex-direction: column;
  gap: 8px;
  border-top: 1px solid var(--border-strong);
  padding-top: 10px;
}
.sc-form label {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
  font-size: 12px;
}
.sc-form input {
  width: 100%;
  box-sizing: border-box;
}
.sc-buttons {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.sc-note {
  font-size: 12px;
}
</style>
