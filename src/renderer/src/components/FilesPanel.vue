<script setup lang="ts">
import { computed, inject, onMounted, ref, watch } from 'vue'
import type { Selection } from '../types'
import { errorMessage } from '../util'
import FileTree, { type TreeItem } from './FileTree.vue'
import IconBtn from './IconBtn.vue'
import { askClaudeKey } from '../claude'
import { referenceFile } from '../prompts'
import { fileKind } from '../../../shared/fileKinds'

const props = defineProps<{ selection: Selection; refreshToken: number }>()
const emit = defineEmits<{ (e: 'select', path: string): void }>()

const askClaude = inject(askClaudeKey)
const files = ref<string[]>([])
const filter = ref('')
const error = ref('')
const tree = ref<InstanceType<typeof FileTree>>()

async function load(): Promise<void> {
  try {
    files.value = await window.api.listFiles()
    error.value = ''
  } catch (e) {
    error.value = errorMessage(e)
  }
}
onMounted(load)
watch(() => props.refreshToken, load)

// Game projects hold thousands of images and models: they can be hidden so the documents stay easy to find.
let showImages0 = true
try {
  showImages0 = localStorage.getItem('filesShowImages') !== 'false'
} catch {
  // storage unavailable: show them
}
const showImages = ref(showImages0)
watch(showImages, (v) => {
  try {
    localStorage.setItem('filesShowImages', String(v))
  } catch {
    // ignore
  }
})

const BADGES = { html: { badge: 'HTML', badgeClass: 'doc-html' }, markdown: { badge: 'MD', badgeClass: 'doc-md' }, image: { badge: 'IMG', badgeClass: 'doc-img' }, model: { badge: '3D', badgeClass: 'doc-3d' } }
const items = computed<TreeItem[]>(() =>
  files.value.flatMap((path) => {
    const kind = fileKind(path)
    if ((kind === 'image' || kind === 'model') && !showImages.value) return []
    return [{ path, ...(kind === 'html' ? BADGES.html : kind === 'image' ? BADGES.image : kind === 'model' ? BADGES.model : BADGES.markdown) }]
  })
)
const selected = computed(() => (props.selection.kind === 'preview' ? props.selection.path : null))
</script>

<template>
  <div class="panel">
    <div class="panel-head">
      <input v-model="filter" type="text" placeholder="Filter files..." />
      <label title="List image and 3D model files too"><input v-model="showImages" type="checkbox" /> Assets</label>
      <IconBtn icon="expand" title="Expand all folders" @click="tree?.expandAll()" />
      <IconBtn icon="collapse" title="Collapse all folders" @click="tree?.collapseAll()" />
      <IconBtn icon="refresh" title="Refresh" @click="load" />
    </div>
    <div v-if="error" class="error">{{ error }}</div>
    <div class="list">
      <div v-if="!files.length && !error" class="empty">No Markdown, HTML, image or 3D model files.</div>
      <FileTree
        ref="tree"
        :items="items"
        :selected-path="selected"
        :filter="filter"
        sendable
        @select="(p) => emit('select', p)"
        @send="(p) => askClaude?.(referenceFile(p))"
      />
    </div>
  </div>
</template>
