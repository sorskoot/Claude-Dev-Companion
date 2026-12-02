<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { CleanupItem, CleanupResult, CleanupScan } from '../../../shared/api'
import { cleanupKey, defaultTicks, missingWorktrees, tickedItems, toggleTick } from '../cleanup'
import { errorMessage } from '../util'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: []; changed: [] }>()

/** preview: tick items. confirm: the last look before deleting. done: what happened to each. */
const step = ref<'preview' | 'confirm' | 'done'>('preview')
const scan = ref<CleanupScan | null>(null)
const ticks = ref(new Set<string>())
const results = ref<CleanupResult[]>([])
const busy = ref<'' | 'scan' | 'fetch' | 'delete'>('')
const error = ref('')
const dialogEl = ref<HTMLElement | null>(null)

const items = computed(() => scan.value?.items ?? [])
const selectable = computed(() => items.value.filter((i) => !i.blocked))
const groups = computed(() =>
  [
    { title: 'Worktrees', list: selectable.value.filter((i) => i.kind === 'worktree') },
    { title: 'Local branches', list: selectable.value.filter((i) => i.kind === 'branch') }
  ].filter((g) => g.list.length)
)
const kept = computed(() => items.value.filter((i) => i.blocked))
const chosen = computed(() => tickedItems(items.value, ticks.value))
const risky = computed(() => chosen.value.filter((i) => !i.proven))
const failed = computed(() => results.value.filter((r) => !r.ok).length)

const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`
const summary = computed(() => {
  const trees = chosen.value.filter((i) => i.kind === 'worktree').length
  const branches = chosen.value.length - trees
  return [trees ? count(trees, 'worktree') : '', branches ? count(branches, 'branch', 'branches') : ''].filter(Boolean).join(' and ')
})

async function rescan(fetchFirst = false): Promise<void> {
  if (busy.value) return
  step.value = 'preview'
  error.value = ''
  scan.value = null
  ticks.value = new Set()
  let fetchError = ''
  try {
    if (fetchFirst) {
      busy.value = 'fetch'
      await window.api.gitFetch().catch((e) => (fetchError = `Fetch failed: ${errorMessage(e)}`))
      emit('changed')
    }
    busy.value = 'scan'
    scan.value = await window.api.gitCleanupScan()
    ticks.value = defaultTicks(scan.value.items)
    error.value = fetchError
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    busy.value = ''
  }
}

watch(
  () => props.open,
  (open) => {
    if (!open) return
    void nextTick(() => dialogEl.value?.focus())
    // A run that is still going keeps its own screen.
    if (busy.value !== 'delete') void rescan()
  },
  { immediate: true }
)

function toggle(item: CleanupItem): void {
  ticks.value = toggleTick(items.value, ticks.value, item)
}

async function remove(): Promise<void> {
  if (busy.value || !chosen.value.length) return
  busy.value = 'delete'
  error.value = ''
  try {
    results.value = await window.api.gitCleanupRun(
      chosen.value.map(({ kind, id, branch, sha, proven }) => ({ kind, id, branch, sha, proven }))
    )
    step.value = 'done'
  } catch (e) {
    error.value = errorMessage(e)
    step.value = 'preview'
  } finally {
    busy.value = ''
    emit('changed')
  }
}

function close(): void {
  if (busy.value !== 'delete') emit('close')
}
</script>

<template>
  <div v-if="open" class="cu-backdrop" @mousedown.self="close" @keydown.esc="close">
    <div ref="dialogEl" class="cu-dialog" role="dialog" aria-modal="true" aria-label="Clean up branches and worktrees" tabindex="-1">
      <h3>{{ step === 'confirm' ? `Delete ${summary}?` : step === 'done' ? 'Clean-up result' : 'Clean up branches and worktrees' }}</h3>

      <template v-if="step === 'preview'">
        <div class="dim cu-note">
          <template v-if="scan?.defaultBranch">Merged is checked against <code>{{ scan.defaultBranch }}</code>. </template>
          Only local branches and worktrees can be deleted here, nothing on the remote.
        </div>
        <div v-if="error" class="error cu-flat">{{ error }}</div>
        <div v-for="w in scan?.warnings" :key="w" class="warn cu-note">{{ w }}</div>
        <div class="cu-body">
          <div v-if="busy" class="empty">{{ busy === 'fetch' ? 'Fetching...' : 'Looking for unused branches and worktrees...' }}</div>
          <div v-else-if="scan && !items.length" class="empty">Nothing to clean up.</div>
          <template v-for="g in groups" :key="g.title">
            <h4>{{ g.title }}</h4>
            <label v-for="i in g.list" :key="cleanupKey(i)" class="cu-item" :class="{ off: missingWorktrees(i, ticks).length }">
              <input type="checkbox" :checked="ticks.has(cleanupKey(i))" :disabled="missingWorktrees(i, ticks).length > 0" @change="toggle(i)" />
              <span class="cu-text">
                <span class="mono cu-name">{{ i.id }}</span>
                <span v-if="i.kind === 'worktree'" class="chip">{{ i.branch ?? `detached @ ${i.sha.slice(0, 7)}` }}</span>
                <span v-if="!i.proven" class="chip warn">not confirmed as merged</span>
                <span class="dim">{{ i.reason }}</span>
                <span v-for="w in i.warnings" :key="w" class="warn">{{ w }}</span>
                <span v-if="missingWorktrees(i, ticks).length" class="dim">Tick its worktree first: {{ missingWorktrees(i, ticks).join(', ') }}</span>
              </span>
            </label>
          </template>
          <template v-if="kept.length">
            <h4>Kept</h4>
            <div v-for="i in kept" :key="cleanupKey(i)" class="cu-item off">
              <span class="cu-text">
                <span class="mono cu-name">{{ i.id }}</span>
                <span class="dim">{{ i.reason }}</span>
                <span>{{ i.blocked }}.</span>
              </span>
            </div>
          </template>
        </div>
        <div class="cu-buttons">
          <button class="ghost" :disabled="!!busy" title="git fetch --prune, then look again" @click="rescan(true)">Fetch and scan again</button>
          <button class="ghost" :disabled="!!busy || !ticks.size" @click="ticks = new Set()">Select none</button>
          <span class="cu-space"></span>
          <button class="ghost" @click="close">Cancel</button>
          <button class="primary" :disabled="!!busy || !chosen.length" @click="step = 'confirm'">Delete {{ chosen.length || '' }}...</button>
        </div>
      </template>

      <template v-else-if="step === 'confirm'">
        <div class="cu-note">
          Worktree folders are removed from disk, including any ignored files in them. Each item is checked again right before it
          is deleted.
        </div>
        <div v-if="risky.length" class="warn cu-note">
          {{ count(risky.length, 'item is', 'items are') }} not confirmed as merged. Read the warnings before you go on.
        </div>
        <div class="cu-body">
          <div v-for="i in chosen" :key="cleanupKey(i)" class="cu-item">
            <span class="cu-text">
              <span class="mono cu-name">{{ i.kind === 'worktree' ? 'Worktree' : 'Branch' }} {{ i.id }}</span>
              <span v-if="!i.proven" class="warn">{{ i.reason }}</span>
              <span v-for="w in i.warnings" :key="w" class="warn">{{ w }}</span>
            </span>
          </div>
        </div>
        <div class="cu-buttons">
          <span class="cu-space"></span>
          <button class="ghost" :disabled="!!busy" @click="step = 'preview'">Back</button>
          <button class="cu-danger" :disabled="!!busy" @click="remove">{{ busy === 'delete' ? 'Deleting...' : `Delete ${summary}` }}</button>
        </div>
      </template>

      <template v-else>
        <div class="cu-note" :class="failed ? 'warn' : 'ok'">
          {{ results.length - failed }} of {{ results.length }} deleted{{ failed ? `, ${failed} not` : '' }}.
        </div>
        <div class="cu-body">
          <div v-for="r in results" :key="cleanupKey(r)" class="cu-item">
            <span :class="r.ok ? 'ok' : 'bad'" class="cu-mark">{{ r.ok ? 'OK' : 'Failed' }}</span>
            <span class="cu-text">
              <span class="mono cu-name">{{ r.kind === 'worktree' ? 'Worktree' : 'Branch' }} {{ r.id }}</span>
              <span class="dim cu-message">{{ r.message }}</span>
            </span>
          </div>
        </div>
        <div class="cu-buttons">
          <span class="cu-space"></span>
          <button class="ghost" @click="rescan()">Scan again</button>
          <button class="primary" @click="close">Close</button>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.cu-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
}
.cu-dialog {
  width: 760px;
  max-width: 94vw;
  max-height: 86vh;
  background: var(--bg-alt);
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  outline: none;
}
h3 {
  margin: 0;
}
h4 {
  margin: 0;
  padding: 8px 10px 4px;
  font-size: 12px;
  text-transform: uppercase;
  color: var(--fg-faint);
}
.cu-note {
  font-size: 12.5px;
}
.cu-flat {
  padding: 0;
}
.cu-body {
  flex: 1;
  min-height: 80px;
  overflow: auto;
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: var(--radius);
}
.cu-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--border);
  color: var(--fg);
}
label.cu-item:hover {
  background: var(--bg-hover);
}
.cu-item.off {
  opacity: 0.65;
}
.cu-item input {
  margin-top: 3px;
}
.cu-text {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  column-gap: 6px;
  min-width: 0;
  font-size: 12.5px;
}
/* The name and its chips share the first line; every explanation gets its own. */
.cu-text > :not(.cu-name):not(.chip) {
  flex-basis: 100%;
}
.cu-name {
  overflow-wrap: anywhere;
}
.cu-message {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.cu-mark {
  width: 46px;
  flex: none;
  font-size: 12.5px;
  font-weight: 600;
}
.cu-buttons {
  display: flex;
  gap: 8px;
}
.cu-space {
  flex: 1;
}
.cu-danger {
  background: #b3403c;
  border-color: #b3403c;
  color: #fff;
}
.cu-danger:hover:not(:disabled) {
  background: #c94a45;
}
</style>
