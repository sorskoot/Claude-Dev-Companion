<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { PrSummary } from '../../../shared/api'
import { PR_FILTERS, arrangePrs, matchesFilter, parseFilter, parsePins, prKey, prunePins, reviewAsked, togglePin, type PrFilter } from '../prList'
import type { Selection } from '../types'
import { errorMessage, timeAgo } from '../util'
import Icon from './Icon.vue'
import IconBtn from './IconBtn.vue'

const props = defineProps<{ selection: Selection; currentBranch: string | null; refreshToken: number; me: string | null }>()
const emit = defineEmits<{ (e: 'select', number: number): void }>()

// Pins are shared by every window (and worktree) of a repository; the filter is one choice for the whole app.
const PINS_KEY = 'pinnedPrs'
const FILTER_KEY = 'prFilter'

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null // storage unavailable
  }
}
function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // ignore
  }
}

const prs = ref<PrSummary[]>([])
const error = ref('')
const loading = ref(false)
const loaded = ref(false)
const filter = ref<PrFilter>(parseFilter(stored(FILTER_KEY)))
const showDrafts = ref(false)
const pins = ref<string[]>(parsePins(stored(PINS_KEY)))

function setPins(next: string[]): void {
  if (next === pins.value) return
  pins.value = next
  store(PINS_KEY, JSON.stringify(next))
}

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    prs.value = await window.api.ghPrList()
    loaded.value = true
    setPins(prunePins(pins.value, prs.value))
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    loading.value = false
  }
}
onMounted(load)
watch(() => props.refreshToken, load)
watch(filter, (f) => store(FILTER_KEY, f))

// A pin made in another window shows here too.
function onStorage(e: StorageEvent): void {
  if (e.key === PINS_KEY) pins.value = parsePins(e.newValue)
}
window.addEventListener('storage', onStorage)
onBeforeUnmount(() => window.removeEventListener('storage', onStorage))

const pinSet = computed(() => new Set(pins.value))
const arranged = computed(() => arrangePrs(prs.value, { filter: filter.value, me: props.me, pins: pinSet.value, showDrafts: showDrafts.value }))
const groups = computed(() => {
  const { pinned, others } = arranged.value
  if (!pinned.length) return [{ id: 'others', label: '', items: others }]
  const label = filter.value === 'all' ? 'Others' : (PR_FILTERS.find((f) => f.id === filter.value)?.label ?? '')
  return [
    { id: 'pinned', label: 'Pinned', items: pinned },
    { id: 'others', label, items: others }
  ].filter((g) => g.items.length)
})
const shown = computed(() => arranged.value.pinned.length + arranged.value.others.length)
const count = (f: PrFilter): number =>
  prs.value.filter((p) => matchesFilter(p, f, props.me, showDrafts.value || pinSet.value.has(prKey(p)))).length

const isSel = (n: number) =>
  (props.selection.kind === 'pr' || props.selection.kind === 'pr-diff') && props.selection.number === n
const isPinned = (p: PrSummary) => pinSet.value.has(prKey(p))
</script>

<template>
  <div class="panel">
    <div class="panel-head">
      <span class="panel-title grow">Open pull requests</span>
      <label title="Also show draft pull requests"><input v-model="showDrafts" type="checkbox" /> drafts</label>
      <IconBtn icon="refresh" title="Refresh" :disabled="loading" @click="load" />
    </div>
    <div class="seg pr-filter">
      <button
        v-for="f in PR_FILTERS"
        :key="f.id"
        :class="{ active: filter === f.id }"
        :disabled="f.id !== 'all' && !me"
        :title="f.id !== 'all' && !me ? 'Needs the GitHub CLI to be logged in (gh auth login)' : f.title"
        @click="filter = f.id"
      >
        {{ f.label }}<span v-if="loaded && (f.id === 'all' || me)" class="dim">{{ count(f.id) }}</span>
      </button>
    </div>
    <div v-if="error" class="error">{{ error }}</div>
    <div class="list">
      <div v-if="loading && !loaded" class="empty">Loading...</div>
      <div v-else-if="loaded && !prs.length" class="empty">No open pull requests.</div>
      <div v-else-if="loaded && !shown" class="empty">No pull requests match this filter.</div>
      <template v-for="g in groups" :key="g.id">
        <div v-if="g.label" class="panel-title list-label">{{ g.label }}</div>
        <div v-for="p in g.items" :key="p.number" class="row" :class="{ sel: isSel(p.number) }" @click="emit('select', p.number)">
          <span class="grow" style="white-space: normal">
            <span class="dim">#{{ p.number }}</span> {{ p.title }}
            <span v-if="p.isDraft" class="chip">draft</span>
            <span v-if="p.mergeable === 'CONFLICTING'" class="chip bad" title="This PR has merge conflicts with its base branch">conflict</span>
            <span v-if="p.headRefName === currentBranch" class="chip ok">current branch</span>
            <span v-if="me && reviewAsked(p, me)" class="chip warn" title="You were asked to review this PR">review requested</span>
            <span v-if="p.reviewDecision === 'APPROVED'" class="chip ok">approved</span>
            <span v-else-if="p.reviewDecision === 'CHANGES_REQUESTED'" class="chip bad">changes requested</span>
            <br />
            <span class="dim">{{ p.author }} - {{ p.headRefName }} - {{ timeAgo(p.updatedAt) }}</span>
          </span>
          <button
            class="row-action pin"
            :class="{ on: isPinned(p) }"
            :title="isPinned(p) ? 'Unpin' : 'Pin to the top of the list'"
            :aria-label="isPinned(p) ? 'Unpin' : 'Pin to the top of the list'"
            :aria-pressed="isPinned(p)"
            @click.stop="setPins(togglePin(pins, prKey(p)))"
          >
            <Icon name="pin" :size="14" />
          </button>
        </div>
      </template>
    </div>
  </div>
</template>
