<script setup lang="ts">
import { onBeforeUnmount, ref, watch, watchEffect } from 'vue'
import { renderMarkdown } from '../markdown'
import { renderDiagrams } from '../mermaid'
import { resolveRelative } from '../util'

const props = defineProps<{ source: string; file?: string; token?: string; repo?: string; compact?: boolean }>()
const emit = defineEmits<{ (e: 'open-file', rel: string): void }>()

const el = ref<HTMLElement>()

watchEffect(() => {
  if (!el.value) return
  el.value.replaceChildren(renderMarkdown(props.source, { file: props.file, token: props.token, repo: props.repo }))
  void renderDiagrams(el.value)
})

// Clicking an image opens it large in a popup. An image inside a link (a badge) still follows the link.
const zoomed = ref<{ src: string; alt: string; diagram: boolean } | null>(null)
const actualSize = ref(false)

function openImage(img: HTMLImageElement): void {
  zoomed.value = { src: img.currentSrc || img.src, alt: img.alt, diagram: img.classList.contains('mermaid-img') }
  actualSize.value = false
}

function closeImage(): void {
  zoomed.value = null
}

function onKey(ev: KeyboardEvent): void {
  if (ev.key !== 'Escape') return
  // Keep Escape from also closing find bars or tabs underneath.
  ev.stopPropagation()
  ev.preventDefault()
  closeImage()
}

watch(zoomed, (z, prev) => {
  if (z && !prev) window.addEventListener('keydown', onKey, true)
  else if (!z && prev) window.removeEventListener('keydown', onKey, true)
})
onBeforeUnmount(() => window.removeEventListener('keydown', onKey, true))

function onClick(ev: MouseEvent): void {
  const target = ev.target as HTMLElement
  const a = target.closest('a')
  if (!a && target instanceof HTMLImageElement && target.src) {
    openImage(target)
    return
  }
  if (!a) return
  ev.preventDefault()
  const href = a.getAttribute('href') ?? ''
  if (href.startsWith('#')) {
    const id = decodeURIComponent(href.slice(1))
    el.value?.querySelector(`[id="${CSS.escape(id)}"]`)?.scrollIntoView()
  } else if (/^https?:/i.test(href)) {
    void window.api.openExternal(href)
  } else if (props.file !== undefined && !/^[a-z][a-z0-9+.-]*:/i.test(href)) {
    const rel = resolveRelative(props.file, decodeURI(href.split(/[?#]/)[0]))
    if (rel === null) return
    if (/\.(md|markdown|html?)$/i.test(rel)) emit('open-file', rel)
    else void window.api.openPath(rel).catch(() => undefined)
  }
}
</script>

<template>
  <div ref="el" class="md" :class="{ compact }" @click="onClick"></div>
  <Teleport to="body">
    <div v-if="zoomed" class="img-popup" role="dialog" aria-modal="true" :aria-label="zoomed.alt || 'Image'" @click.self="closeImage">
      <button class="img-popup-close" title="Close (Esc)" aria-label="Close" @click="closeImage">
        <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
          <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
        </svg>
      </button>
      <div class="img-popup-scroll" :class="{ actual: actualSize }" @click.self="closeImage">
        <img
          :src="zoomed.src"
          :alt="zoomed.alt"
          :class="{ diagram: zoomed.diagram }"
          :title="actualSize ? 'Click to fit to window' : 'Click for actual size'"
          @click="actualSize = !actualSize"
        />
      </div>
      <div v-if="zoomed.alt" class="img-popup-caption">{{ zoomed.alt }}</div>
    </div>
  </Teleport>
</template>
