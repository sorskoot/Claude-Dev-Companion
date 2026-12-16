<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { errorMessage } from '../util'
import { draftAfterInput } from '../tabs'
import { enableSelectionCopy } from '../terminalCopy'
import claudeMark from '../assets/claude.svg'

import Icon from './Icon.vue'
import type { RunTarget } from '../../../shared/api'

// Runs a Claude session, or (with `run`) a package.json script or saved command whose output stays in the pane.
const props = defineProps<{ title: string; run?: RunTarget }>()
const emit = defineEmits<{ (e: 'state', state: 'running' | 'exited'): void; (e: 'draft', unsent: boolean): void }>()

const host = ref<HTMLElement>()
const error = ref('')
const exited = ref<number | null>(null)

let term: Terminal | null = null
let fit: FitAddon | null = null
let id: string | null = null
let observer: ResizeObserver | null = null
let gotData = false
let lastData = 0
let ready: Promise<void> | null = null
const offs: Array<() => void> = []

function applyFit(): void {
  // A hidden pane (display: none) measures 0: refit when it becomes visible again.
  if (!term || !fit || !host.value || host.value.clientWidth === 0) return
  fit.fit()
  if (id) void window.api.termResize(id, term.cols, term.rows)
}

async function start(): Promise<void> {
  if (!term || !fit) return
  error.value = ''
  exited.value = null
  emit('state', 'running')
  term.reset()
  fit.fit()
  gotData = false
  lastData = 0
  ready = waitForQuiet()
  try {
    // Pick the id first: output can arrive before the call returns.
    id = crypto.randomUUID()
    await window.api.termStart(id, term.cols, term.rows, props.run ? { ...props.run } : undefined)
  } catch (e) {
    id = null
    error.value = errorMessage(e)
    // A session that did not start takes no prompts.
    emit('state', 'exited')
  }
}

async function stop(): Promise<void> {
  if (id) await window.api.termKill(id).catch(() => undefined)
  id = null
}

async function restart(): Promise<void> {
  emit('draft', false)
  await stop()
  await start()
}

onMounted(async () => {
  term = new Terminal({
    fontFamily: "Consolas, 'Cascadia Mono', monospace",
    fontSize: 13,
    cursorBlink: true,
    scrollback: 5000,
    theme: { background: '#17191e', foreground: '#dfe3ea', cursor: '#dfe3ea', selectionBackground: '#2f4a7a' }
  })
  fit = new FitAddon()
  term.loadAddon(fit)
  term.open(host.value!)
  enableSelectionCopy(term)

  term.onData((d) => {
    if (!id) return
    // Typed text makes an unsent prompt; Enter sends it, Ctrl+C and Esc clear it.
    const draft = draftAfterInput(d)
    if (draft !== undefined) emit('draft', draft)
    void window.api.termWrite(id, d)
  })
  offs.push(
    window.api.onTermData((tid, data) => {
      if (tid !== id) return
      gotData = true
      lastData = Date.now()
      term?.write(data)
    }),
    window.api.onTermExit((tid, code) => {
      if (tid !== id) return
      id = null
      exited.value = code
      emit('state', 'exited')
    })
  )
  observer = new ResizeObserver(applyFit)
  observer.observe(host.value!)
  await start()
  term.focus()
})

onBeforeUnmount(() => {
  observer?.disconnect()
  offs.forEach((o) => o())
  void stop()
  term?.dispose()
})

// A fresh session is "ready" once it has printed something and then gone quiet (its prompt is waiting).
function waitForQuiet(timeoutMs = 10000): Promise<void> {
  const t0 = Date.now()
  return new Promise((resolve) => {
    const tick = (): void => {
      if ((gotData && Date.now() - lastData >= 900) || Date.now() - t0 > timeoutMs) return resolve()
      setTimeout(tick, 150)
    }
    tick()
  })
}

// One promise per start: every caller waits on it, so they continue in the order they asked.
const whenReady = (): Promise<void> => ready ?? Promise.resolve()

defineExpose({
  focus: () => term?.focus(),
  restart,
  /** Types text into the prompt (as a paste, so a TUI in bracketed-paste mode never treats it as Enter). */
  paste: (text: string) => term?.paste(text),
  whenReady
})
</script>

<template>
  <div class="main">
    <div class="main-head">
      <Icon v-if="run" name="terminal" :size="16" />
      <img v-else :src="claudeMark" alt="" style="width: 16px; height: 16px" />
      <span class="title">{{ title }}</span>
      <span v-if="exited !== null" :class="run && exited === 0 ? 'dim' : 'warn'">{{ run && exited === 0 ? 'finished' : `exited (${exited})` }}</span>
      <button :title="run ? 'Stop it if it is running and run it again in this tab' : 'End this session and start a fresh one in the same tab'" @click="restart">
        {{ run ? 'Run again' : 'Restart' }}
      </button>
    </div>
    <div class="main-body">
      <div v-if="error" class="error" style="position: relative; z-index: 2; background: var(--bg)">{{ error }}</div>
      <div ref="host" class="term-host"></div>
    </div>
  </div>
</template>
