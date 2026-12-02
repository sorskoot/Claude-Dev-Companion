<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import type { Branch, Worktree } from '../../../shared/api'
import { errorMessage, timeAgo } from '../util'
import Icon from './Icon.vue'

// Jump to another branch (check it out here) or another worktree (change this window to it, or open it in a new window).
const props = defineProps<{ label: string; disabled?: boolean }>()
const emit = defineEmits<{
  (e: 'checkout', name: string): void
  (e: 'worktree', path: string, newWindow: boolean): void
}>()

const open = ref(false)
const filter = ref('')
const loading = ref(false)
const error = ref('')
const worktrees = ref<Worktree[]>([])
const branches = ref<Branch[]>([])
const root = ref<HTMLElement>()
const input = ref<HTMLInputElement>()

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    ;[worktrees.value, branches.value] = await Promise.all([window.api.gitWorktrees(), window.api.gitBranches()])
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    loading.value = false
  }
}

const onDown = (e: MouseEvent) => {
  if (!root.value?.contains(e.target as Node)) open.value = false
}
const onKey = (e: KeyboardEvent) => {
  if (e.key === 'Escape') open.value = false
}
watch(open, async (o) => {
  if (o) {
    filter.value = ''
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    void load()
    await nextTick()
    input.value?.focus()
  } else {
    document.removeEventListener('mousedown', onDown)
    document.removeEventListener('keydown', onKey)
  }
})
onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onDown)
  document.removeEventListener('keydown', onKey)
})

const q = computed(() => filter.value.trim().toLowerCase())
const shownWorktrees = computed(() =>
  worktrees.value.filter((w) => !w.prunable && (!q.value || `${w.branch ?? ''} ${w.path}`.toLowerCase().includes(q.value)))
)
// Branches that are checked out in a worktree are listed above; the rest can be checked out here.
const shownBranches = computed(() =>
  branches.value.filter((b) => !b.isRemote && !b.isCurrent && !b.otherWorktree && (!q.value || b.name.toLowerCase().includes(q.value)))
)

const shortPath = (p: string): string => p.replace(/\\/g, '/').split('/').slice(-2).join('/')

function pickWorktree(w: Worktree, newWindow: boolean): void {
  if (w.isCurrent && !newWindow) {
    open.value = false
    return
  }
  open.value = false
  emit('worktree', w.path, newWindow)
}

function pickBranch(b: Branch): void {
  open.value = false
  if (!b.isCurrent) emit('checkout', b.name)
}

// Enter picks the first match (worktrees first).
function pickFirst(): void {
  const w = shownWorktrees.value.find((x) => !x.isCurrent)
  if (w) return pickWorktree(w, false)
  const b = shownBranches.value.find((x) => !x.isCurrent)
  if (b) pickBranch(b)
}
</script>

<template>
  <div ref="root" class="switcher">
    <button class="branch-pill" :class="{ open }" :disabled="disabled" title="Switch branch or worktree" @click="open = !open">
      <Icon name="branch" :size="13" />{{ props.label }}<Icon name="chevron" :size="11" class="caret" />
    </button>

    <div v-if="open" class="sw-pop" role="listbox">
      <div class="sw-search">
        <input ref="input" v-model="filter" type="text" placeholder="Find a branch or worktree..." @keydown.enter="pickFirst" />
      </div>
      <div class="sw-list">
        <div v-if="loading && !worktrees.length" class="empty">Loading...</div>
        <div v-if="error" class="error">{{ error }}</div>

        <template v-if="shownWorktrees.length">
          <div class="sw-title">Worktrees <span class="dim">(change this window to one)</span></div>
          <div
            v-for="w in shownWorktrees"
            :key="w.path"
            class="sw-row"
            :class="{ cur: w.isCurrent }"
            role="option"
            tabindex="0"
            :title="w.path"
            @click="pickWorktree(w, false)"
            @keydown.enter="pickWorktree(w, false)"
          >
            <Icon name="folder" :size="14" class="faint" />
            <span class="sw-main">
              <span class="sw-name">{{ w.branch ?? `detached at ${w.head}` }}</span>
              <span class="sw-sub">{{ shortPath(w.path) }}</span>
            </span>
            <span class="sw-chips">
              <span v-if="w.isCurrent" class="chip ok">this window</span>
              <span v-if="w.isMain" class="chip" title="The repository's primary working folder">primary</span>
              <span v-if="w.locked" class="chip">locked</span>
              <span v-if="w.changes" class="chip warn" title="Uncommitted changes">{{ w.changes }} changes</span>
              <span v-if="w.branch && !w.upstream" class="chip" title="This branch has no upstream yet">not pushed</span>
              <span v-else-if="w.ahead" class="chip" :title="`${w.ahead} commit(s) not pushed`">&uarr;{{ w.ahead }}</span>
              <span v-if="w.behind" class="chip" :title="`${w.behind} commit(s) behind`">&darr;{{ w.behind }}</span>
            </span>
            <button v-if="!w.isCurrent" class="sw-new icon-btn" title="Open in a new window" aria-label="Open in a new window" @click.stop="pickWorktree(w, true)">
              <Icon name="window" :size="14" />
            </button>
          </div>
        </template>

        <template v-if="shownBranches.length">
          <div class="sw-title">Local branches <span class="dim">(check out here)</span></div>
          <div
            v-for="b in shownBranches"
            :key="b.name"
            class="sw-row"
            :class="{ cur: b.isCurrent }"
            role="option"
            tabindex="0"
            :title="b.subject"
            @click="pickBranch(b)"
            @keydown.enter="pickBranch(b)"
          >
            <Icon name="branch" :size="14" class="faint" />
            <span class="sw-main">
              <span class="sw-name">{{ b.name }}</span>
              <span class="sw-sub">{{ timeAgo(b.date) }} &middot; {{ b.subject }}</span>
            </span>
            <span class="sw-chips">
              <span v-if="b.isCurrent" class="chip ok">current</span>
              <span v-if="!b.upstream" class="chip" title="This branch has no upstream yet">not pushed</span>
              <span v-else-if="b.track" class="chip" :class="/ahead/.test(b.track) ? '' : 'ok'">{{ b.track.replace(/[[\]]/g, '') }}</span>
            </span>
          </div>
        </template>

        <div v-if="!loading && !shownWorktrees.length && !shownBranches.length && !error" class="empty">Nothing matches.</div>
      </div>
    </div>
  </div>
</template>
