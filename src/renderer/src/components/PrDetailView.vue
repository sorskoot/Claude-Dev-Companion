<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { PrDetail, PrRiskResult } from '../../../shared/api'
import claudeMark from '../assets/claude.svg'
import MarkdownView from './MarkdownView.vue'
import AskClaude from './AskClaude.vue'
import FindBar from './FindBar.vue'
import { useDomFind } from '../find'
import { askAboutPr, handleReviewComment, resolvePrConflict, reviewPr, summarizePr } from '../prompts'
import { askClaudeKey } from '../claude'
import FileTree, { type TreeItem } from './FileTree.vue'
import ChangeMap from './ChangeMap.vue'
import PrPicture from './PrPicture.vue'
import PrActions from './PrActions.vue'
import { prShape } from '../../../shared/prShape'
import { errorMessage, fullDate, timeAgo } from '../util'
import { repoFromUrl } from '../../../shared/ghImage'

// Every open PR keeps its own pane (hidden while another tab is shown); `active` is the one on screen.
const props = defineProps<{ number: number; active: boolean; me: string | null }>()
const emit = defineEmits<{
  (e: 'open-file', path: string): void
  (e: 'title', title: string): void
  /** The PR may have changed on GitHub (approve or merge): lists need a refresh. */
  (e: 'changed'): void
}>()

const askClaude = inject(askClaudeKey)
const pr = ref<PrDetail | null>(null)
const error = ref('')
const loading = ref(false)

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    pr.value = await window.api.ghPrDetail(props.number)
    emit('title', pr.value.title)
  } catch (e) {
    error.value = errorMessage(e)
    pr.value = null
  } finally {
    loading.value = false
  }
}
watch(() => props.number, load, { immediate: true })

// What the last approve or merge did. Kept here so it survives a refresh that fails.
const actionNotice = ref('')
watch(
  () => props.number,
  () => (actionNotice.value = '')
)
function afterAction(notice: string): void {
  actionNotice.value = notice
  void load()
  emit('changed')
}

const checkClass = (s: string) => (['success', 'neutral', 'skipped'].includes(s) ? 'ok' : ['failure', 'error', 'timed_out', 'cancelled', 'action_required'].includes(s) ? 'bad' : 'warn')
// owner/name, so images attached to a private repo PR can be loaded.
const repo = computed(() => (pr.value ? repoFromUrl(pr.value.url) : undefined))
const hasConflict = computed(() => pr.value?.state === 'OPEN' && pr.value.mergeable === 'CONFLICTING')
const openThreads = computed(() => pr.value?.threads.filter((t) => !t.isResolved) ?? [])
const resolvedThreads = computed(() => pr.value?.threads.filter((t) => t.isResolved) ?? [])
// What kind of files changed and where: drawn as the change map, and the cheap check before a picture is asked for.
const shape = computed(() => prShape(pr.value?.files ?? []))
// ---- risk analysis (headless Claude, saved per PR head commit) ----
const risk = ref<PrRiskResult | null>(null)
const riskRunning = ref(false)
const riskError = ref('')
const riskSeconds = ref(0)
let riskTimer: ReturnType<typeof setInterval> | undefined
const riskStale = computed(() => !!risk.value && !!pr.value?.headRefOid && risk.value.headRefOid !== pr.value.headRefOid)
const RISK_FIRST_KEY = 'cdc.prRiskFirst'
const riskFirst = ref(readFlag(RISK_FIRST_KEY))
watch(riskFirst, (v) => writeFlag(RISK_FIRST_KEY, v))

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}
function writeFlag(key: string, v: boolean): void {
  try {
    localStorage.setItem(key, v ? '1' : '0')
  } catch {
    // only a convenience
  }
}

async function loadRisk(n: number): Promise<void> {
  risk.value = null
  riskError.value = ''
  try {
    const c = await window.api.ghPrRiskCached(n)
    if (n !== props.number) return
    risk.value = c.result
    if (c.running) void analyze() // started earlier (tab closed meanwhile): join it
  } catch {
    // no saved analysis is not an error
  }
}

async function analyze(): Promise<void> {
  if (riskRunning.value) return
  const n = props.number
  riskRunning.value = true
  riskError.value = ''
  riskSeconds.value = 0
  riskTimer = setInterval(() => riskSeconds.value++, 1000)
  try {
    const r = await window.api.ghPrRiskAnalyze(n)
    if (n === props.number) risk.value = r
  } catch (e) {
    if (n === props.number) riskError.value = errorMessage(e)
  } finally {
    clearInterval(riskTimer)
    riskRunning.value = false
  }
}
watch(() => props.number, loadRisk, { immediate: true })
onBeforeUnmount(() => clearInterval(riskTimer))

const riskTitle = computed(() => {
  if (riskRunning.value) return 'Claude is rating the changed files in the background'
  const base = 'Have Claude rate each changed file High / Medium / Low risk and impact, in the background (Haiku, diff only, no tools)'
  if (!risk.value) return base
  const cost = risk.value.costUsd != null ? `, $${risk.value.costUsd.toFixed(3)}` : ''
  const cut = risk.value.trimmed ? '. Large or generated diffs were shortened' : ''
  return `Rated ${fullDate(risk.value.createdAt)} on ${risk.value.headRefOid.slice(0, 8)} (${risk.value.model}${cost})${cut}. Click to run again.`
})

const fileItems = computed<TreeItem[]>(() =>
  (pr.value?.files ?? []).map((f) => {
    const r = risk.value?.files[f.path]
    return { path: f.path, adds: f.additions, dels: f.deletions, risk: r && { ...r, stale: riskStale.value } }
  })
)
const askItems = computed(() => [
  { label: 'Summarize this PR', text: summarizePr(props.number), pr: props.number },
  { label: 'Review this PR', text: reviewPr(props.number), pr: props.number },
  { label: 'Ask a question in a new session', text: askAboutPr(props.number), pr: props.number, newSession: `PR #${props.number}` }
])
// Find in the PR page (description, checks, comments, reviews).
const scrollEl = ref<HTMLElement>()
const bar = ref<InstanceType<typeof FindBar>>()
const find = useDomFind(scrollEl)
function openFind(): void {
  find.open.value = true
  void nextTick(() => bar.value?.focus())
  if (find.query.value) find.run()
}
function setQuery(q: string): void {
  find.query.value = q
  find.run()
}
function onKey(ev: KeyboardEvent): void {
  if (!props.active) return
  if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && !ev.altKey && ev.key.toLowerCase() === 'f') {
    ev.preventDefault()
    openFind()
  }
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  find.close()
})
watch(
  () => props.number,
  () => find.close()
)
// A refresh re-renders the page: search again, keeping the current match.
watch(pr, () => void nextTick(() => props.active && find.open.value && find.run(true)), { flush: 'post' })
// The match highlights are shared by the whole window: paint this tab's matches again when it comes back to the front.
watch(
  () => props.active,
  (a) => a && find.open.value && void nextTick(() => find.run(true))
)
const link = (url: string | undefined) => url && void window.api.openExternal(url)
</script>

<template>
  <div class="main">
    <div class="main-head">
      <span class="title">#{{ number }} {{ pr?.title }}</span>
      <button title="Find in page (Ctrl+F)" :disabled="!pr" @click="openFind">Find</button>
      <AskClaude :items="askItems" />
      <button :disabled="loading" @click="load">Refresh</button>
      <button v-if="pr" @click="link(pr.url)">Open on GitHub</button>
    </div>
    <div class="main-body">
      <div v-if="loading && !pr" class="empty">Loading...</div>
      <div v-else-if="error" class="error">
        <div v-if="actionNotice" class="ok">{{ actionNotice }}</div>
        {{ error }}
      </div>
      <div v-else-if="pr" ref="scrollEl" class="scroll">
        <div class="pr">
          <h2>{{ pr.title }} <span class="dim">#{{ pr.number }}</span></h2>
          <div>
            <span class="chip" :class="pr.state === 'OPEN' ? 'ok' : ''">{{ pr.isDraft ? 'DRAFT' : pr.state }}</span>
            <span v-if="pr.reviewDecision" class="chip">{{ pr.reviewDecision.replace('_', ' ').toLowerCase() }}</span>
            <span v-if="hasConflict" class="chip bad">CONFLICTING</span>
            <span v-else-if="pr.mergeable" class="chip">{{ pr.mergeable.toLowerCase() }}</span>
            <span v-for="l in pr.labels" :key="l" class="chip">{{ l }}</span>
          </div>
          <div class="dim" style="margin-top: 4px">
            {{ pr.author }} wants to merge <code>{{ pr.headRefName }}</code> into <code>{{ pr.baseRefName }}</code> -
            <span :title="fullDate(pr.createdAt)">{{ timeAgo(pr.createdAt) }}</span> -
            <span class="ok">+{{ pr.additions }}</span> <span class="bad">-{{ pr.deletions }}</span>
          </div>
          <div v-if="actionNotice" class="ok" role="status" style="margin-top: 8px">{{ actionNotice }}</div>
          <PrActions :key="pr.number" :pr="pr" :me="me" :refreshing="loading" @acted="afterAction" />
          <ChangeMap :shape="shape" />

          <div v-if="hasConflict" class="risk-bar">
            <button
              class="ask-btn"
              title="Put a prompt into a new Claude session to analyze the merge conflict. You can add details before sending."
              @click="askClaude?.(resolvePrConflict(pr.number), { newSession: `PR #${pr.number} conflict` })"
            >
              <img :src="claudeMark" alt="" />Analyze conflict with Claude
            </button>
            <span class="bad">This PR conflicts with <code>{{ pr.baseRefName }}</code>.</span>
          </div>

          <h3>Description</h3>
          <MarkdownView v-if="pr.body.trim()" :source="pr.body" :repo="repo" compact />
          <div v-else class="dim">No description.</div>

          <PrPicture :number="number" :pr="pr" :shape="shape" :risk="risk" @open-file="(p) => emit('open-file', p)" />

          <h3>Checks ({{ pr.checks.length }})</h3>
          <div v-if="!pr.checks.length" class="dim">No checks.</div>
          <div v-for="c in pr.checks" :key="c.name + c.url">
            <span :class="checkClass(c.state)">&#9679;</span>
            <a v-if="c.url" href="#" @click.prevent="link(c.url)">{{ c.name }}</a>
            <span v-else>{{ c.name }}</span>
            <span class="dim"> {{ c.state }}</span>
          </div>

          <h3>Files changed ({{ pr.files.length }})</h3>
          <div class="risk-bar">
            <button class="ask-btn" :disabled="riskRunning" :title="riskTitle" @click="analyze">
              <img :src="claudeMark" alt="" />{{ riskRunning ? `Analyzing... ${riskSeconds}s` : risk ? 'Re-analyze risk' : 'Analyze risk' }}
            </button>
            <span v-if="riskStale && !riskRunning" class="warn">New commits since this analysis.</span>
            <span v-if="riskError" class="bad risk-error" :title="riskError">{{ riskError }}</span>
            <label v-if="risk" class="risk-toggle"><input v-model="riskFirst" type="checkbox" /> High risk first</label>
          </div>
          <FileTree :items="fileItems" :expand-up-to="1000" :risk-first="riskFirst && !!risk" @select="(p) => emit('open-file', p)" />

          <h3>Review threads ({{ openThreads.length }} open, {{ resolvedThreads.length }} resolved)</h3>
          <div v-if="!pr.threads.length" class="dim">No inline review comments.</div>
          <div v-for="(t, i) in [...openThreads, ...resolvedThreads]" :key="i" class="card" :style="{ opacity: t.isResolved ? 0.65 : 1 }">
            <div class="card-head thread-path" @click="emit('open-file', t.path)">
              <span class="mono">{{ t.path }}{{ t.line ? ':' + t.line : '' }}</span>
              <span v-if="t.isResolved" class="chip ok">resolved</span>
              <span v-if="t.isOutdated" class="chip warn">outdated</span>
              <span style="flex: 1"></span>
              <button
                v-if="t.comments[0]?.url"
                class="ask-btn"
                title="Put a prompt about this comment into a new Claude session (Sonnet). You can add details before sending."
                @click.stop="askClaude?.(handleReviewComment(props.number, t.comments[0].url!), { newSession: `PR #${props.number} comment` })"
              >
                <img :src="claudeMark" alt="" />Handle with Claude
              </button>
            </div>
            <div class="card-body">
              <div v-for="(c, j) in t.comments" :key="j" style="margin: 6px 0">
                <strong>{{ c.author }}</strong> <span class="dim" :title="fullDate(c.createdAt)">{{ timeAgo(c.createdAt) }}</span>
                <MarkdownView :source="c.body" :repo="repo" compact />
              </div>
            </div>
          </div>

          <h3>Reviews ({{ pr.reviews.length }})</h3>
          <div v-if="!pr.reviews.length" class="dim">No reviews.</div>
          <div v-for="(r, i) in pr.reviews" :key="i" class="card">
            <div class="card-head">
              <strong>{{ r.author }}</strong>
              <span class="chip">{{ r.state.replace('_', ' ').toLowerCase() }}</span>
              <span class="dim" :title="fullDate(r.createdAt)">{{ timeAgo(r.createdAt) }}</span>
            </div>
            <div v-if="r.body.trim()" class="card-body"><MarkdownView :source="r.body" :repo="repo" compact /></div>
          </div>

          <h3>Conversation ({{ pr.comments.length }})</h3>
          <div v-if="!pr.comments.length" class="dim">No comments.</div>
          <div v-for="(c, i) in pr.comments" :key="i" class="card">
            <div class="card-head">
              <strong>{{ c.author }}</strong>
              <span class="dim" :title="fullDate(c.createdAt)">{{ timeAgo(c.createdAt) }}</span>
            </div>
            <div class="card-body"><MarkdownView :source="c.body" :repo="repo" compact /></div>
          </div>
        </div>
      </div>
      <FindBar
        v-if="find.open.value"
        ref="bar"
        :query="find.query.value"
        :count="find.count.value"
        :index="find.index.value"
        @update:query="setQuery"
        @step="find.step"
        @close="find.close"
      />
    </div>
  </div>
</template>
