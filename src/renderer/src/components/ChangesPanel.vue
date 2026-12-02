<script setup lang="ts">
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { WORKTREE, type Branch, type DiffFile, type GitSource, type StatusResult } from '../../../shared/api'
import type { Selection } from '../types'
import { errorMessage } from '../util'
import FileTree, { type TreeItem } from './FileTree.vue'
import IconBtn from './IconBtn.vue'
import { askClaudeKey } from '../claude'
import { referenceFile } from '../prompts'

const props = defineProps<{ status: StatusResult | null; selection: Selection; refreshToken: number }>()
const emit = defineEmits<{ (e: 'select', title: string, source: GitSource): void; (e: 'refresh'): void }>()

interface Result {
  base: string
  head: string
  files: DiffFile[]
}

const askClaude = inject(askClaudeKey)
// 'base'    = everything on this branch since it left the base branch (default; includes uncommitted work)
// 'local'   = only what is not committed yet
// 'compare' = any two refs
const mode = ref<'base' | 'local' | 'compare'>('base')
const branches = ref<Branch[]>([])
const error = ref('')
const busy = ref(false)

// base mode
const vsBase = ref('')
const includeUncommitted = ref(true)
const baseResult = ref<Result | null>(null)

// compare mode
const base = ref('')
const head = ref('')
const threeDot = ref(true)
const result = ref<Result | null>(null)

const names = computed(() => branches.value.map((b) => b.name))
const short = (rev: string) => (/^[0-9a-f]{40}$/i.test(rev) ? rev.slice(0, 8) : rev)

async function loadBranches(): Promise<void> {
  try {
    branches.value = await window.api.gitBranches()
    if (!vsBase.value) {
      vsBase.value = (await window.api.gitDefaultBase()) ?? ''
      // No master/main to compare with: fall back to the uncommitted view.
      if (!vsBase.value && mode.value === 'base') mode.value = 'local'
    }
    if (!base.value) base.value = vsBase.value
    if (!head.value) head.value = props.status?.branch ?? 'HEAD'
  } catch (e) {
    error.value = errorMessage(e)
  }
}

let runId = 0
async function runBase(): Promise<void> {
  if (!vsBase.value) return
  const id = ++runId
  busy.value = true
  error.value = ''
  try {
    const r = await window.api.gitCompare(vsBase.value, includeUncommitted.value ? WORKTREE : 'HEAD', true)
    if (id === runId) baseResult.value = r
  } catch (e) {
    if (id === runId) {
      error.value = errorMessage(e)
      baseResult.value = null
    }
  } finally {
    if (id === runId) busy.value = false
  }
}

async function compare(): Promise<void> {
  if (!base.value || !head.value) return
  busy.value = true
  error.value = ''
  try {
    result.value = await window.api.gitCompare(base.value, head.value, threeDot.value)
  } catch (e) {
    error.value = errorMessage(e)
    result.value = null
  } finally {
    busy.value = false
  }
}

function refresh(): void {
  if (mode.value === 'local') emit('refresh')
  else if (mode.value === 'base') void runBase()
  else void compare()
}

onMounted(async () => {
  await loadBranches()
  if (mode.value === 'base') await runBase()
})

// A pull, checkout, fetch or the Refresh button: reload the branch list and redo whatever is on screen.
watch(
  () => props.refreshToken,
  async () => {
    await loadBranches()
    if (mode.value === 'base') await runBase()
    else if (mode.value === 'compare' && result.value) await compare()
  }
)

// The window got focus and the working tree status was re-read: keep the "since base" list in step with the disk.
let timer: ReturnType<typeof setTimeout> | undefined
watch(
  () => props.status,
  () => {
    if (mode.value !== 'base') return
    clearTimeout(timer)
    timer = setTimeout(() => void runBase(), 300)
  }
)
onBeforeUnmount(() => clearTimeout(timer))

watch([vsBase, includeUncommitted], () => {
  if (mode.value === 'base') void runBase()
})
watch(mode, (m) => {
  if (m === 'base' && !baseResult.value) void runBase()
  if (m === 'compare' && !result.value) void compare()
})

function pickLocal(path: string): void {
  const f = props.status?.files.find((x) => x.path === path)
  if (f) emit('select', f.path, { base: 'HEAD', head: WORKTREE, path: f.path, oldPath: f.oldPath, status: f.status })
}

function pickFrom(r: Result | null, path: string): void {
  const f = r?.files.find((x) => x.path === path)
  if (!f || !r) return
  emit('select', f.path, { base: r.base, head: r.head, path: f.path, oldPath: f.oldPath, status: f.status })
}

const selected = computed(() => (props.selection.kind === 'git-diff' ? props.selection.source.path : null))
const localItems = computed<TreeItem[]>(() =>
  (props.status?.files ?? []).map((f) => ({ path: f.path, badge: f.status, badgeClass: f.status, chip: f.staged ? 'S' : undefined }))
)
const toItems = (r: Result | null): TreeItem[] => (r?.files ?? []).map((f) => ({ path: f.path, badge: f.status, badgeClass: f.status }))
const baseItems = computed(() => toItems(baseResult.value))
const comparedItems = computed(() => toItems(result.value))
</script>

<template>
  <div class="panel">
    <div class="panel-head">
      <select v-model="mode" title="What to list">
        <option value="base">Branch vs {{ vsBase || 'base' }}</option>
        <option value="local">Uncommitted only</option>
        <option value="compare">Compare two branches</option>
      </select>
      <IconBtn icon="refresh" title="Refresh" @click="refresh" />
    </div>

    <template v-if="mode === 'base'">
      <div class="panel-head" style="padding-top: 0">
        <span class="dim">Since</span>
        <select v-model="vsBase" title="Base branch to review against">
          <option v-for="n in names" :key="n" :value="n">{{ n }}</option>
        </select>
        <label title="Also list work that is not committed yet (including new files)"><input v-model="includeUncommitted" type="checkbox" /> uncommitted</label>
      </div>
      <div v-if="baseResult" class="hint">
        {{ baseResult.files.length }} changed file{{ baseResult.files.length === 1 ? '' : 's' }} since this branch left
        <code>{{ vsBase }}</code> (fork point <code>{{ short(baseResult.base) }}</code>)
      </div>
    </template>

    <template v-if="mode === 'compare'">
      <div class="panel-head" style="padding-top: 0">
        <select v-model="base" title="Base">
          <option v-for="n in names" :key="n" :value="n">{{ n }}</option>
        </select>
        <span class="dim">...</span>
        <select v-model="head" title="Head">
          <option value="HEAD">HEAD</option>
          <option v-for="n in names" :key="n" :value="n">{{ n }}</option>
        </select>
        <label title="Compare against the merge base, like a pull request"><input v-model="threeDot" type="checkbox" /> merge base</label>
        <button class="primary" :disabled="busy" @click="compare">Compare</button>
      </div>
    </template>

    <div v-if="error" class="error">{{ error }}</div>

    <div v-if="mode === 'base'" class="list">
      <div v-if="!baseResult" class="empty">{{ busy ? 'Comparing...' : 'Nothing to show.' }}</div>
      <div v-else-if="!baseResult.files.length" class="empty">No changes against {{ vsBase }}.</div>
      <FileTree v-else :items="baseItems" :selected-path="selected" sendable @select="(p) => pickFrom(baseResult, p)" @send="(p) => askClaude?.(referenceFile(p))" />
    </div>

    <div v-else-if="mode === 'local'" class="list">
      <div v-if="!status" class="empty">Loading...</div>
      <div v-else-if="!status.files.length" class="empty">No local changes.</div>
      <FileTree v-else :items="localItems" :selected-path="selected" sendable @select="pickLocal" @send="(p) => askClaude?.(referenceFile(p))" />
    </div>

    <div v-else class="list">
      <div v-if="!result" class="empty">{{ busy ? 'Comparing...' : 'Pick two refs and compare.' }}</div>
      <div v-else-if="!result.files.length" class="empty">No differences.</div>
      <FileTree v-else :items="comparedItems" :selected-path="selected" sendable @select="(p) => pickFrom(result, p)" @send="(p) => askClaude?.(referenceFile(p))" />
    </div>
  </div>
</template>
