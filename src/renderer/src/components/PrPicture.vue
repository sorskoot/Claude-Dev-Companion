<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { PictureView, PrDetail, PrPictureResult, PrRiskLevel, PrRiskResult } from '../../../shared/api'
import { nothingToDraw, type PrShape } from '../../../shared/prShape'
import claudeMark from '../assets/claude.svg'
import { fileSlug, KIND_LABEL, pictureHtml, svgToPngBase64 } from '../picture/export'
import { layoutView, type Measure } from '../picture/layout'
import { FONT, LIGHT, renderSvg } from '../picture/svg'
import { errorMessage, fullDate } from '../util'

// The "Picture" section of a pull request: Claude describes the change as up to three diagrams (headless, in the
// background, saved per PR), and the app lays them out and draws them as SVG. No picture is a valid answer.
const props = defineProps<{ number: number; pr: PrDetail; shape: PrShape; risk: PrRiskResult | null }>()
const emit = defineEmits<{ (e: 'open-file', path: string): void }>()

const picture = ref<PrPictureResult | null>(null)
const running = ref(false)
const error = ref('')
const seconds = ref(0)
let timer: ReturnType<typeof setInterval> | undefined
const stale = computed(() => !!picture.value && !!props.pr.headRefOid && picture.value.headRefOid !== props.pr.headRefOid)
/** Why a diagram would not help (docs only, generated only), from the file list alone; no Claude run is spent then. */
const blocked = computed(() => nothingToDraw(props.shape))

async function load(n: number): Promise<void> {
  picture.value = null
  error.value = ''
  try {
    const c = await window.api.ghPrPictureCached(n)
    if (n !== props.number) return
    picture.value = c.result
    if (c.running) void draw() // started earlier (tab closed meanwhile): join it
  } catch {
    // no saved picture is not an error
  }
}

async function draw(): Promise<void> {
  if (running.value) return
  const n = props.number
  running.value = true
  error.value = ''
  seconds.value = 0
  timer = setInterval(() => seconds.value++, 1000)
  try {
    const r = await window.api.ghPrPictureDraw(n)
    if (n === props.number) picture.value = r
  } catch (e) {
    if (n === props.number) error.value = errorMessage(e)
  } finally {
    clearInterval(timer)
    running.value = false
  }
}
watch(() => props.number, load, { immediate: true })

const drawTitle = computed(() => {
  if (running.value) return 'Claude is reading the diff in the background'
  const base = 'Have Claude describe this PR as up to three diagrams, in the background (Sonnet, diff only, no tools). It may answer that no picture helps.'
  const p = picture.value
  if (!p) return base
  const cost = p.costUsd != null ? `, $${p.costUsd.toFixed(3)}` : ''
  const cut = p.trimmed ? '. Large or generated diffs were shortened' : ''
  return `Drawn ${fullDate(p.createdAt)} on ${p.headRefOid.slice(0, 8)} (${p.model}${cost})${cut}. Click to draw again.`
})

// Text width from a canvas, in the same font the SVG asks for.
const ruler = document.createElement('canvas').getContext('2d')
const measure: Measure = (text, size) => {
  if (!ruler) return text.length * size * 0.55
  ruler.font = `${size}px ${FONT}`
  return ruler.measureText(text).width
}

const RANK: Record<PrRiskLevel, number> = { high: 0, medium: 1, low: 2 }
/** The highest risk rating among the files of each node, when a risk analysis exists. */
function riskOf(view: PictureView): Record<string, PrRiskLevel> {
  const out: Record<string, PrRiskLevel> = {}
  if (!props.risk) return out
  for (const n of view.nodes) {
    const levels = n.files.map((f) => props.risk!.files[f]?.level).filter((l): l is PrRiskLevel => !!l)
    if (levels.length) out[n.id] = levels.sort((a, b) => RANK[a] - RANK[b])[0]
  }
  return out
}

const drawn = computed(() =>
  (picture.value?.views ?? []).map((view) => {
    const layout = layoutView(view, measure)
    return { view, layout, ...renderSvg(layout, measure, { risk: riskOf(view) }) }
  })
)

// ---- pointing and clicking in a picture ----
function nodeOf(ev: Event): HTMLElement | null {
  return (ev.target as Element | null)?.closest<HTMLElement>('[data-node]') ?? null
}

/** Light up the node under the pointer with its arrows and neighbours; the stylesheet fades the rest. */
function onOver(ev: MouseEvent): void {
  const host = ev.currentTarget as HTMLElement
  const node = nodeOf(ev)
  for (const el of host.querySelectorAll('.on')) el.classList.remove('on')
  host.classList.toggle('hovering', !!node)
  if (!node) return
  const id = node.dataset.node!
  const near = new Set([id])
  for (const edge of host.querySelectorAll<HTMLElement>('.pic-edge')) {
    if (edge.dataset.from !== id && edge.dataset.to !== id) continue
    edge.classList.add('on')
    near.add(edge.dataset.from!)
    near.add(edge.dataset.to!)
  }
  for (const el of host.querySelectorAll<HTMLElement>('[data-node]')) if (near.has(el.dataset.node!)) el.classList.add('on')
}
function onLeave(ev: MouseEvent): void {
  const host = ev.currentTarget as HTMLElement
  host.classList.remove('hovering')
  for (const el of host.querySelectorAll('.on')) el.classList.remove('on')
}

const menu = ref<{ x: number; y: number; files: string[] } | null>(null)
function onClick(ev: MouseEvent, index: number): void {
  const id = nodeOf(ev)?.dataset.node
  const files = drawn.value[index]?.view.nodes.find((n) => n.id === id)?.files ?? []
  if (!files.length) return
  if (files.length === 1) return emit('open-file', files[0])
  ev.stopPropagation() // the window listener below closes the menu on any other click
  menu.value = { x: Math.min(ev.clientX, window.innerWidth - 380), y: ev.clientY + 6, files }
}
function pick(path: string): void {
  menu.value = null
  emit('open-file', path)
}
const closeMenu = (): void => void (menu.value = null)
const onKey = (ev: KeyboardEvent): void => void (ev.key === 'Escape' && closeMenu())
onMounted(() => {
  window.addEventListener('click', closeMenu)
  window.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
  clearInterval(timer)
  window.removeEventListener('click', closeMenu)
  window.removeEventListener('keydown', onKey)
})

// ---- taking a picture out of the app ----
const flash = ref('')
let flashTimer: ReturnType<typeof setTimeout> | undefined
function say(text: string): void {
  flash.value = text
  clearTimeout(flashTimer)
  flashTimer = setTimeout(() => (flash.value = ''), 4000)
}

const baseName = (index: number): string => `pr-${props.number}-${fileSlug(drawn.value[index].view.title)}`

/** The picture as it leaves the app: light colours and its own title, so it reads on any page without the app around it. */
function standalone(index: number): { svg: string; width: number; height: number } {
  const d = drawn.value[index]
  return renderSvg(d.layout, measure, { palette: LIGHT, title: d.view.title, subtitle: `PR #${props.number}: ${props.pr.title}` })
}

async function copyImage(index: number): Promise<void> {
  try {
    const s = standalone(index)
    await window.api.copyImage(await svgToPngBase64(s.svg, s.width, s.height))
    say('Image copied')
  } catch (e) {
    say(`Copy failed: ${errorMessage(e)}`)
  }
}

async function saveSvg(index: number): Promise<void> {
  try {
    const path = await window.api.saveExport(`${baseName(index)}.svg`, standalone(index).svg, 'utf8')
    if (path) say(`Saved ${path}`)
  } catch (e) {
    say(`Save failed: ${errorMessage(e)}`)
  }
}

async function savePage(): Promise<void> {
  const p = picture.value
  if (!p) return
  try {
    const html = pictureHtml({
      heading: `#${props.number} ${props.pr.title}`,
      url: props.pr.url,
      meta: `Drawn by Claude (${p.model}) from the diff of commit ${p.headRefOid.slice(0, 8)}, ${fullDate(p.createdAt)}. A reading of the change, not a guarantee.`,
      summary: p.summary,
      reason: p.reason,
      views: drawn.value.map((d) => ({
        kind: d.view.kind,
        title: d.view.title,
        caption: d.view.caption,
        svg: d.svg,
        parts: d.view.nodes.map((n) => ({ label: n.label, change: n.change, note: n.note, files: n.files }))
      }))
    })
    const path = await window.api.saveExport(`pr-${props.number}-picture.html`, html, 'utf8')
    if (path) say(`Saved ${path}`)
  } catch (e) {
    say(`Save failed: ${errorMessage(e)}`)
  }
}
</script>

<template>
  <h3>Picture</h3>
  <div class="risk-bar">
    <template v-if="blocked && !picture && !running">
      <span class="dim">{{ blocked }}</span>
      <a href="#" title="Have Claude look at the diff anyway (Sonnet, in the background)" @click.prevent="draw">Draw anyway</a>
    </template>
    <button v-else class="ask-btn" :disabled="running" :title="drawTitle" @click="draw">
      <img :src="claudeMark" alt="" />{{ running ? `Drawing... ${seconds}s` : picture ? 'Redraw' : 'Draw this PR' }}
    </button>
    <span v-if="stale && !running" class="warn">New commits since this picture.</span>
    <span v-if="error" class="bad risk-error" :title="error">{{ error }}</span>
    <span v-else-if="flash" class="dim risk-error" :title="flash">{{ flash }}</span>
    <button v-if="drawn.length" class="ghost pic-right" title="Save all pictures of this PR as one HTML page that opens in any browser" @click="savePage">
      Save as page
    </button>
  </div>

  <template v-if="picture">
    <p v-if="picture.summary" class="pic-summary">{{ picture.summary }}</p>
    <div v-if="!picture.views.length" class="dim">No picture: {{ picture.reason }}</div>
    <div v-for="(d, i) in drawn" :key="i" class="pic-view">
      <div class="pic-head">
        <strong>{{ d.view.title }}</strong>
        <span class="chip">{{ KIND_LABEL[d.view.kind] }}</span>
        <span style="flex: 1"></span>
        <button class="ghost" title="Copy this picture as a PNG image, at twice the size, on a white background" @click="copyImage(i)">Copy image</button>
        <button class="ghost" title="Save this picture as an SVG file" @click="saveSvg(i)">Save SVG</button>
      </div>
      <div v-if="d.view.caption" class="dim">{{ d.view.caption }}</div>
      <!-- Our own SVG text from renderSvg: every label in it is escaped there (see svg.test.ts). -->
      <!-- eslint-disable-next-line vue/no-v-html -->
      <div class="pic-canvas" @mouseover="onOver" @mouseleave="onLeave" @click="onClick($event, i)" v-html="d.svg"></div>
    </div>
  </template>

  <div v-if="menu" class="ctx-menu" :style="{ left: `${menu.x}px`, top: `${menu.y}px` }" @click.stop>
    <button v-for="f in menu.files" :key="f" class="mono" @click="pick(f)">{{ f }}</button>
  </div>
</template>
