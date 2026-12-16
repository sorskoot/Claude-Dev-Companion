<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import MarkdownView from './MarkdownView.vue'
import { cdcUrl } from '../markdown'
import { errorMessage } from '../util'
import AskClaude from './AskClaude.vue'
import FindBar from './FindBar.vue'
import { useDomFind } from '../find'
import { referenceFile, reviewFile, summarizeFile } from '../prompts'
import ImageView from './ImageView.vue'
import { fileKind } from '../../../shared/fileKinds'
import { wordWrap } from '../wordWrap'

// Every open document keeps its own pane (hidden while another tab is shown); `active` is the one on screen.
const props = defineProps<{ path: string; token: string; active: boolean }>()
const emit = defineEmits<{ (e: 'open-file', rel: string): void }>()

const isHtml = computed(() => fileKind(props.path) === 'html')
const image = computed(() => fileKind(props.path) === 'image')
const model = computed(() => fileKind(props.path) === 'model')
// three.js is big: it is only loaded when the first model is opened.
const ModelView = defineAsyncComponent(() => import('./ModelView.vue'))
const text = ref('')
const error = ref('')
const raw = ref(false)
// The network boundary depends on Chromium's policies; only opt in to scripts for trusted HTML.
const scripts = ref(false)
const trusted = ref(false)
const trustDialog = ref(false)
const cancelTrust = ref<HTMLButtonElement>()
const version = ref(0)

function resetTrust(): void {
  trusted.value = false
  scripts.value = false
  trustDialog.value = false
}

async function load(): Promise<void> {
  error.value = ''
  // HTML and images are loaded by the page itself: a new version number makes it fetch again.
  if (isHtml.value || image.value || model.value) {
    version.value++
    return
  }
  try {
    text.value = await window.api.readFile(props.path)
  } catch (e) {
    error.value = errorMessage(e)
  }
}

// The iframe has no allow-same-origin: the page gets an opaque origin and cannot reach the app or its IPC bridge.
const sandbox = computed(() => (scripts.value ? 'allow-scripts' : ''))
const src = computed(() => {
  const url = cdcUrl(props.token, props.path)
  return `${trusted.value && isHtml.value ? url.replace(/^cdc:/, 'cdc-trusted:') : url}?v=${version.value}`
})

const off = window.api.onFileChanged((rel) => {
  if (rel === props.path) {
    resetTrust()
    void load()
  }
})

// The app watches the files of all open preview tabs; this pane only reacts to its own.
watch([() => props.path, () => props.token], () => {
  resetTrust()
  void load()
}, { immediate: true })

function requestTrust(): void {
  trustDialog.value = true
  void nextTick(() => cancelTrust.value?.focus())
}
function grantTrust(): void {
  trustDialog.value = false
  trusted.value = true
  scripts.value = true
}
function reload(): void {
  if (trusted.value || trustDialog.value) resetTrust()
  void load()
}

const askItems = computed(() => [
  { label: 'Summarize', text: summarizeFile(props.path) },
  { label: 'Review', text: reviewFile(props.path) },
  { label: 'Reference this file', text: referenceFile(props.path) }
])

function openExternally(): void {
  void window.api.openPath(props.path).catch((e) => (error.value = errorMessage(e)))
}

// --- Find in document ---
// Markdown/raw text: highlight in this document. HTML: the page runs in an opaque-origin iframe, so a script that the
// protocol handler injects does the searching and reports back over postMessage (needs Scripts on).
const scrollEl = ref<HTMLElement>()
const frameEl = ref<HTMLIFrameElement>()
const bar = ref<InstanceType<typeof FindBar>>()
const dom = useDomFind(scrollEl)
const frame = ref({ open: false, query: '', count: 0, index: 0 })
const findOpen = computed(() => (isHtml.value ? frame.value.open : dom.open.value))
const findQuery = computed(() => (isHtml.value ? frame.value.query : dom.query.value))
const findCount = computed(() => (isHtml.value ? frame.value.count : dom.count.value))
const findIndex = computed(() => (isHtml.value ? frame.value.index : dom.index.value))
const findNote = computed(() => (isHtml.value && !scripts.value ? 'Turn on Scripts to search' : undefined))

function post(msg: Record<string, unknown>): void {
  frameEl.value?.contentWindow?.postMessage(msg, '*')
}
function openFind(): void {
  if (isHtml.value) frame.value.open = true
  else dom.open.value = true
  void nextTick(() => bar.value?.focus())
  if (findQuery.value) setQuery(findQuery.value)
}
function setQuery(q: string): void {
  if (isHtml.value) {
    frame.value.query = q
    post({ cdcFind: 'query', query: q })
  } else {
    dom.query.value = q
    dom.run()
  }
}
function step(dir: 1 | -1): void {
  if (isHtml.value) post({ cdcFind: 'step', dir })
  else dom.step(dir)
}
function closeFind(): void {
  if (isHtml.value) {
    frame.value.open = false
    post({ cdcFind: 'clear' })
  } else dom.close()
}
function onWindowKey(ev: KeyboardEvent): void {
  if (!props.active) return
  if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && !ev.altKey && ev.key.toLowerCase() === 'f') {
    ev.preventDefault()
    openFind()
  }
}
function onFrameMessage(ev: MessageEvent): void {
  if (!frameEl.value || ev.source !== frameEl.value.contentWindow) return
  const d = ev.data as { cdcFind?: string; count?: number; index?: number } | null
  switch (d?.cdcFind) {
    case 'open':
      openFind()
      break
    case 'close':
      closeFind()
      break
    case 'result':
      frame.value.count = d.count ?? 0
      frame.value.index = d.index ?? 0
      break
    case 'ready':
      // The page (re)loaded: re-apply the active search, keeping the current match.
      if (frame.value.open && frame.value.query) post({ cdcFind: 'query', query: frame.value.query, keep: true, index: frame.value.index })
      break
  }
}
onMounted(() => {
  window.addEventListener('keydown', onWindowKey)
  window.addEventListener('message', onFrameMessage)
})

// A different file, or a live reload / Raw toggle, replaces the content: search again once it is rendered.
watch(
  () => props.path,
  () => {
    dom.close()
    frame.value = { open: false, query: frame.value.query, count: 0, index: 0 }
  }
)
watch([text, raw], () => void nextTick(() => props.active && dom.open.value && dom.run(true)), { flush: 'post' })
// The match highlights are shared by the whole window: paint this tab's matches again when it comes back to the front.
watch(
  () => props.active,
  (a) => {
    if (!a && (trusted.value || trustDialog.value)) resetTrust()
    if (a && dom.open.value) void nextTick(() => dom.run(true))
  }
)

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onWindowKey)
  window.removeEventListener('message', onFrameMessage)
  dom.close()
  off()
})
</script>

<template>
  <div class="main">
    <div class="main-head">
      <span class="title mono">{{ path }}</span>
      <template v-if="isHtml">
        <label title="Run scripts within the current preview mode">
          <input v-model="scripts" type="checkbox" /> Scripts
        </label>
        <span v-if="trusted" class="warn">Trusted resources enabled</span>
        <button v-if="trusted" @click="resetTrust">Disable trusted resources</button>
        <button v-else @click="requestTrust">Enable trusted resources</button>
      </template>
      <template v-else-if="image || model"></template>
      <template v-else>
        <label><input v-model="raw" type="checkbox" /> Raw</label>
        <label v-if="raw" title="Word wrap"><input v-model="wordWrap" type="checkbox" /> Word wrap</label>
      </template>
      <button v-if="!image && !model" title="Find in document (Ctrl+F)" @click="openFind">Find</button>
      <AskClaude :items="askItems" />
      <button @click="reload">Reload</button>
      <button @click="openExternally">Open externally</button>
    </div>
    <div class="main-body">
      <div v-if="error" class="error">{{ error }}</div>
      <ImageView v-else-if="image" :original="null" :modified="src" plain />
      <ModelView v-else-if="model" :src="src" :path="path" />
      <iframe
        v-else-if="isHtml"
        ref="frameEl"
        :key="`${trusted}-${scripts}-${path}`"
        class="html-view"
        :sandbox="sandbox"
        :src="src"
      ></iframe>
      <div v-else ref="scrollEl" class="scroll">
        <pre v-if="raw" class="mono" style="padding: 12px; margin: 0" :style="{ whiteSpace: wordWrap ? 'pre-wrap' : 'pre', overflowWrap: wordWrap ? 'anywhere' : 'normal' }">{{ text }}</pre>
        <MarkdownView v-else :source="text" :file="path" :token="token" @open-file="(r) => emit('open-file', r)" />
      </div>
      <FindBar
        v-if="findOpen"
        ref="bar"
        :query="findQuery"
        :count="findCount"
        :index="findIndex"
        :note="findNote"
        @update:query="setQuery"
        @step="step"
        @close="closeFind"
      />
    </div>
    <div v-if="trustDialog" class="trust-backdrop" @mousedown.self="trustDialog = false" @keydown.esc="trustDialog = false">
      <div class="trust-dialog" role="dialog" aria-modal="true" aria-label="Trust HTML preview">
        <h3>Trust this HTML preview?</h3>
        <p><strong>{{ path }}</strong> and its local and remote dependencies can read files in this workspace and send data over the network, including via WebRTC. Requests may include credentials, and remote resources may change without warning.</p>
        <p>Enable this only if you trust the document and all its dependencies. Trust ends on reload, tab switch or close, workspace change, or when the app detects a change to this HTML file. Dependency changes are not watched.</p>
        <div class="trust-buttons">
          <button ref="cancelTrust" @click="trustDialog = false">Cancel</button>
          <button class="primary" @click="grantTrust">Trust and load resources</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.trust-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.5);
}
.trust-dialog {
  width: 520px;
  max-width: 92vw;
  padding: 18px;
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  background: var(--bg-alt);
}
.trust-dialog h3 { margin-top: 0; }
.trust-buttons { display: flex; justify-content: flex-end; gap: 8px; }
</style>
