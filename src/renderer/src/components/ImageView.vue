<script setup lang="ts">
import { computed, ref, watch } from 'vue'

// Shows one image, or the old and new version of a changed image (side by side, faded into each other, or as a difference).
// Built for game assets: a checkerboard behind transparent pixels, and pixel-exact zooming for sprites.
const props = defineProps<{
  original: string | null
  modified: string | null
  /** A plain file, not a change: no "Added" / "Deleted" caption. */
  plain?: boolean
}>()

type Mode = 'side' | 'fade' | 'difference'
type Backdrop = 'checker' | 'dark' | 'light'
const ZOOMS = [0.25, 0.5, 1, 2, 3, 4, 6, 8, 16]

const both = computed(() => !!props.original && !!props.modified)
const mode = ref<Mode>('side')
const fade = ref(50)
/** 'fit' shrinks a big image to the pane (never enlarges); a number is a fixed zoom. */
const zoom = ref<'fit' | number>('fit')

const read = (key: string, fallback: string): string => {
  try {
    return localStorage.getItem(key) ?? fallback
  } catch {
    return fallback
  }
}
const write = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value)
  } catch {
    // ignore
  }
}
const backdrop = ref<Backdrop>(read('imageBackdrop', 'checker') as Backdrop)
const pixelated = ref(read('imagePixelated', 'true') !== 'false')
watch(backdrop, (v) => write('imageBackdrop', v))
watch(pixelated, (v) => write('imagePixelated', String(v)))

const sizes = ref<{ original: { w: number; h: number } | null; modified: { w: number; h: number } | null }>({ original: null, modified: null })
watch(
  () => [props.original, props.modified],
  () => (sizes.value = { original: null, modified: null })
)
function loaded(which: 'original' | 'modified', ev: Event): void {
  const img = ev.target as HTMLImageElement
  sizes.value[which] = { w: img.naturalWidth, h: img.naturalHeight }
}

const label = (w: 'original' | 'modified'): string => {
  if (both.value) return w === 'original' ? 'Before' : 'After'
  if (props.plain) return ''
  return w === 'original' ? 'Deleted' : 'Added'
}
const dims = (w: 'original' | 'modified'): string => (sizes.value[w] ? `${sizes.value[w]!.w} × ${sizes.value[w]!.h}` : '')

function imgStyle(w: 'original' | 'modified'): Record<string, string> {
  const s = sizes.value[w]
  if (zoom.value === 'fit' || !s) return {}
  return { width: `${s.w * zoom.value}px`, height: `${s.h * zoom.value}px`, maxWidth: 'none' }
}

function step(dir: 1 | -1): void {
  const now = zoom.value === 'fit' ? 1 : zoom.value
  zoom.value =
    dir > 0
      ? (ZOOMS.find((z) => z > now + 1e-9) ?? ZOOMS[ZOOMS.length - 1])
      : ([...ZOOMS].reverse().find((z) => z < now - 1e-9) ?? ZOOMS[0])
}
function onWheel(ev: WheelEvent): void {
  if (!ev.ctrlKey) return
  ev.preventDefault()
  step(ev.deltaY < 0 ? 1 : -1)
}
const zoomLabel = computed(() => (zoom.value === 'fit' ? 'Fit' : `${Math.round(zoom.value * 100)}%`))
const backdrops: { id: Backdrop; label: string }[] = [
  { id: 'checker', label: 'Checker' },
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' }
]
</script>

<template>
  <div class="iv">
    <div class="iv-bar">
      <span v-if="both" class="seg" style="margin: 0">
        <button :class="{ active: mode === 'side' }" @click="mode = 'side'">Side by side</button>
        <button :class="{ active: mode === 'fade' }" title="Fade between the old and the new version" @click="mode = 'fade'">Fade</button>
        <button :class="{ active: mode === 'difference' }" title="Black where both are the same, bright where pixels differ" @click="mode = 'difference'">Difference</button>
      </span>
      <input v-if="both && mode === 'fade'" v-model.number="fade" type="range" min="0" max="100" title="Before ... After" style="width: 140px" />
      <span class="spacer"></span>
      <span class="seg" style="margin: 0">
        <button title="Zoom out (Ctrl+wheel)" @click="step(-1)">&minus;</button>
        <button :class="{ active: zoom === 'fit' }" title="Fit to the window" @click="zoom = 'fit'">{{ zoom === 'fit' ? 'Fit' : zoomLabel }}</button>
        <button title="Zoom in (Ctrl+wheel)" @click="step(1)">+</button>
        <button :class="{ active: zoom === 1 }" title="Actual size" @click="zoom = 1">1:1</button>
      </span>
      <label title="Show enlarged pixels as hard squares (pixel art)"><input v-model="pixelated" type="checkbox" /> Pixelated</label>
      <span class="seg" style="margin: 0" title="What is behind transparent pixels">
        <button v-for="b in backdrops" :key="b.id" :class="{ active: backdrop === b.id }" @click="backdrop = b.id">{{ b.label }}</button>
      </span>
    </div>

    <div class="iv-stage" :class="[`bg-${backdrop}`, { pixelated: pixelated && zoom !== 'fit' }]" @wheel="onWheel">
      <!-- Stacked: the two versions on top of each other. -->
      <div v-if="both && mode !== 'side'" class="iv-cell iv-stack" :class="{ difference: mode === 'difference' }">
        <img :src="original!" alt="Before" :style="imgStyle('original')" @load="loaded('original', $event)" />
        <img
          class="top"
          :src="modified!"
          alt="After"
          :style="{ ...imgStyle('modified'), opacity: mode === 'fade' ? fade / 100 : 1 }"
          @load="loaded('modified', $event)"
        />
      </div>
      <template v-else>
        <div v-for="w in (['original', 'modified'] as const)" v-show="w === 'original' ? original : modified" :key="w" class="iv-cell" :class="{ half: both }">
          <div v-if="label(w) || dims(w)" class="iv-cap">
            <span v-if="label(w)" :class="w === 'original' ? 'bad' : 'ok'">{{ label(w) }}</span>
            <span class="dim">{{ dims(w) }}</span>
          </div>
          <img v-if="w === 'original' ? original : modified" :src="(w === 'original' ? original : modified)!" :alt="label(w) || 'Image'" :style="imgStyle(w)" @load="loaded(w, $event)" />
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.iv {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
}
.iv-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 5px 10px;
  border-bottom: 1px solid var(--border);
  background: var(--bg-alt);
  flex-wrap: wrap;
}
.iv-bar .seg button {
  padding: 2px 10px;
}
.spacer {
  flex: 1;
}
.iv-stage {
  flex: 1;
  min-height: 0;
  overflow: auto;
  display: flex;
  gap: 16px;
  padding: 16px;
  align-items: flex-start;
  justify-content: center;
}
.bg-checker {
  background-color: #2a2d33;
  background-image: conic-gradient(#3a3e46 25%, transparent 0 50%, #3a3e46 0 75%, transparent 0);
  background-size: 16px 16px;
}
.bg-dark {
  background: #0d0e11;
}
.bg-light {
  background: #f2f2f2;
}
.iv-cell {
  display: flex;
  flex-direction: column;
  gap: 6px;
  align-items: center;
  min-width: 0;
}
.iv-cell.half {
  flex: 1 1 0;
}
.iv-cap {
  display: flex;
  gap: 8px;
  font-size: 12px;
  padding: 1px 8px;
  border-radius: 10px;
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
}
.iv-cap .ok {
  color: var(--ok);
}
.iv-cap .bad {
  color: var(--bad);
}
.iv-cap .dim {
  color: #bbb;
}
img {
  display: block;
  max-width: 100%;
  height: auto;
}
.pixelated img {
  image-rendering: pixelated;
}
.iv-stack {
  position: relative;
  display: block;
}
.iv-stack .top {
  position: absolute;
  top: 0;
  left: 0;
}
.iv-stack.difference .top {
  mix-blend-mode: difference;
}
.iv-stack.difference {
  background: #000;
}
</style>
