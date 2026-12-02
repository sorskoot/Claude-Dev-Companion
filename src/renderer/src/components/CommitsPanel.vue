<script setup lang="ts">
import { computed, inject, onMounted, ref, watch } from 'vue'
import type { Branch, Commit, DiffFiles, GitSource } from '../../../shared/api'
import type { Selection } from '../types'
import { errorMessage, fullDate, timeAgo } from '../util'
import FileTree, { type TreeItem } from './FileTree.vue'
import IconBtn from './IconBtn.vue'
import { askClaudeKey } from '../claude'
import { explainCommit, referenceFile } from '../prompts'
import claudeMark from '../assets/claude.svg'

const props = defineProps<{ selection: Selection; refreshToken: number }>()
const emit = defineEmits<{ (e: 'select', title: string, source: GitSource): void }>()

const askClaude = inject(askClaudeKey)
const PAGE = 50
const branches = ref<Branch[]>([])
const ref_ = ref('HEAD')
const commits = ref<Commit[]>([])
const more = ref(false)
const error = ref('')
const loading = ref(false)
const open = ref<string | null>(null)
const files = ref<DiffFiles | null>(null)

async function loadBranches(): Promise<void> {
  try {
    branches.value = await window.api.gitBranches()
  } catch (e) {
    error.value = errorMessage(e)
  }
}

async function load(reset: boolean): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    const skip = reset ? 0 : commits.value.length
    const page = await window.api.gitLog(ref_.value, skip, PAGE)
    commits.value = reset ? page : [...commits.value, ...page]
    more.value = page.length === PAGE
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    loading.value = false
  }
}

async function toggle(c: Commit): Promise<void> {
  if (open.value === c.hash) {
    open.value = null
    return
  }
  open.value = c.hash
  files.value = null
  try {
    files.value = await window.api.gitCommitFiles(c.hash)
  } catch (e) {
    error.value = errorMessage(e)
  }
}

function pick(path: string): void {
  const f = files.value?.files.find((x) => x.path === path)
  if (!f || !files.value) return
  emit('select', f.path, { base: files.value.base, head: files.value.head, path: f.path, oldPath: f.oldPath, status: f.status })
}

const selected = computed(() => (props.selection.kind === 'git-diff' ? props.selection.source.path : null))
const treeItems = computed<TreeItem[]>(() => (files.value?.files ?? []).map((f) => ({ path: f.path, badge: f.status, badgeClass: f.status })))

onMounted(async () => {
  await loadBranches()
  await load(true)
})
watch(ref_, () => {
  open.value = null
  void load(true)
})
watch(
  () => props.refreshToken,
  async () => {
    await loadBranches()
    await load(true)
  }
)
</script>

<template>
  <div class="panel">
    <div class="panel-head">
      <select v-model="ref_" style="flex: 1; min-width: 0">
        <option value="HEAD">HEAD (current)</option>
        <option v-for="b in branches" :key="(b.isRemote ? 'r:' : 'l:') + b.name" :value="b.name">{{ b.name }}</option>
      </select>
      <IconBtn icon="refresh" title="Refresh" @click="load(true)" />
    </div>
    <div v-if="error" class="error">{{ error }}</div>
    <div class="list">
      <div v-if="!commits.length && !loading && !error" class="empty">No commits.</div>
      <template v-for="c in commits" :key="c.hash">
        <div class="row" :class="{ sel: open === c.hash }" @click="toggle(c)">
          <span class="grow">
            {{ c.subject }}
            <span v-for="r in c.refs" :key="r" class="chip">{{ r }}</span>
            <br />
            <span class="dim mono" style="margin-right: 8px">{{ c.short }}</span>
            <span class="dim" :title="fullDate(c.date)"> {{ c.author }} - {{ timeAgo(c.date) }}</span>
          </span>
          <button class="row-action" title="Ask Claude to explain this commit" aria-label="Ask Claude to explain this commit" @click.stop="askClaude?.(explainCommit(c.hash))">
            <img :src="claudeMark" alt="" />
          </button>
        </div>
        <template v-if="open === c.hash">
          <div v-if="!files" class="empty">Loading...</div>
          <FileTree v-else :items="treeItems" :selected-path="selected" :base-indent="22" :expand-up-to="1000" sendable @select="pick" @send="(p) => askClaude?.(referenceFile(p))" />
        </template>
      </template>
      <div v-if="more" class="empty"><button :disabled="loading" @click="load(false)">Load more</button></div>
    </div>
  </div>
</template>
