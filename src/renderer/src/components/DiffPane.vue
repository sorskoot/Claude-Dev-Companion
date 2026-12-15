<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, ref, toRaw, watch } from 'vue'
import type { FileBlobs, FileSides, GitSource } from '../../../shared/api'
import { isImage, isModel, isSvg } from '../../../shared/fileKinds'
import type { Selection } from '../types'
import DiffView from './DiffView.vue'
import ImageView from './ImageView.vue'
import MarkdownView from './MarkdownView.vue'
import RichDiffView from './RichDiffView.vue'
import { errorMessage } from '../util'
import AskClaude from './AskClaude.vue'
import IconBtn from './IconBtn.vue'
import { explainChange, explainPrFile, referenceFile, reviewChange, reviewPrFile } from '../prompts'
import { addNote, noteFocus, notes, removeNotes, targetKey, updateNote, type NoteSide, type NoteTarget } from '../notes'
import { wordWrap } from '../wordWrap'

const props = defineProps<{ selection: Extract<Selection, { kind: 'git-diff' | 'pr-diff' }> }>()

// Review notes on this diff (see notes.ts).
const target = computed<NoteTarget>(() => {
  const sel = props.selection
  return sel.kind === 'git-diff'
    ? { kind: 'git', source: { ...(toRaw(sel.source) as GitSource) } }
    : { kind: 'pr', number: sel.number, path: sel.path }
})
const myNotes = computed(() => {
  const key = targetKey(target.value)
  return notes.value.filter((n) => targetKey(n.target) === key)
})
const diffView = ref<InstanceType<typeof DiffView>>()
function onAddNote(n: { side: NoteSide; startLine: number; endLine: number; code: string; body: string }): void {
  addNote({ ...n, target: target.value })
}

const sides = ref<FileSides | null>(null)
const error = ref('')
const loading = ref(false)
// Remember the last choice across files and restarts; defaults to on until the user turns it off.
const SIDE_BY_SIDE_KEY = 'diffSideBySide'
const sideBySide = ref(localStorage.getItem(SIDE_BY_SIDE_KEY) !== 'false')
watch(sideBySide, (v) => localStorage.setItem(SIDE_BY_SIDE_KEY, String(v)))
const mode = ref<'diff' | 'rich' | 'rendered' | 'image' | 'model'>('diff')
const richChanges = ref<number | null>(null)
/** Old and new version of a changed image file (raster images have no text diff, so this is all there is to show). */
const images = ref<FileBlobs | null>(null)

const filePath = computed(() => (props.selection.kind === 'git-diff' ? props.selection.source.path : props.selection.path))
const image = computed(() => isImage(filePath.value))
const model = computed(() => isModel(filePath.value))
// three.js is big: it is only loaded when the first model is opened.
const ModelView = defineAsyncComponent(() => import('./ModelView.vue'))
/** Which version of a changed 3D model is shown (one viewer, so the two versions are looked at one after the other). */
const modelSide = ref<'original' | 'modified'>('modified')
const modelSrc = computed(() => (images.value ? (images.value[modelSide.value] ?? images.value.modified ?? images.value.original) : null))
// An SVG is also text: besides the drawing it can be shown as a text diff.
const svgText = computed(() => isSvg(filePath.value) && !!sides.value && !sides.value.binary)
const isMarkdown = computed(() => /\.(md|markdown)$/i.test(filePath.value))
// A deleted file has no new version to render.
const canRender = computed(() => isMarkdown.value && !!sides.value && !sides.value.binary && sides.value.modified !== '')
// A new file has no old version to mark changes against, so there the rich diff equals the rendered view.
const canRich = computed(() => canRender.value && sides.value!.original !== '')

async function load(): Promise<void> {
  const sel = props.selection
  loading.value = true
  error.value = ''
  sides.value = null
  images.value = null
  try {
    if (image.value || model.value) {
      // Props are reactive proxies, which cannot cross the contextBridge: pass plain data.
      images.value =
        sel.kind === 'git-diff' ? await window.api.gitFileBlobs(toRaw(sel.source) as GitSource) : await window.api.ghPrFileBlobs(sel.number, sel.path)
      mode.value = model.value ? 'model' : 'image'
      modelSide.value = images.value.modified ? 'modified' : 'original'
      // The text of an SVG is optional extra: failing to read it must not hide the picture.
      if (isSvg(filePath.value)) {
        sides.value = await (sel.kind === 'git-diff' ? window.api.gitFileSides(toRaw(sel.source) as GitSource) : window.api.ghPrFileSides(sel.number, sel.path)).catch(() => null)
      }
      return
    }
    sides.value =
      sel.kind === 'git-diff'
        ? await window.api.gitFileSides(toRaw(sel.source) as GitSource)
        : await window.api.ghPrFileSides(sel.number, sel.path)
    // A brand-new Markdown file has nothing to compare against: open it rendered.
    mode.value = isMarkdown.value && sides.value.original === '' && sides.value.modified !== '' ? 'rendered' : 'diff'
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    loading.value = false
  }
}

watch(() => props.selection, load, { immediate: true })

// A note picked in the notes list: show the diff (not the rendered Markdown) and scroll to it, once the file has loaded
// (the tab may have just been opened for it).
watch(
  [noteFocus, sides],
  async ([f]) => {
    const n = f && sides.value && myNotes.value.find((x) => x.id === f.id)
    if (!n) return
    noteFocus.value = null
    mode.value = 'diff'
    await nextTick()
    diffView.value?.reveal(n)
  },
  { immediate: true }
)

const askItems = computed(() => {
  const sel = props.selection
  if (sel.kind === 'pr-diff') {
    return [
      { label: 'Explain this change', text: explainPrFile(sel.number, sel.path), pr: sel.number },
      { label: 'Review this change', text: reviewPrFile(sel.number, sel.path), pr: sel.number }
    ]
  }
  const src = toRaw(sel.source) as GitSource
  const items = [
    { label: 'Explain this change', text: explainChange(src) },
    { label: 'Review this change', text: reviewChange(src) }
  ]
  if (src.status !== 'D') items.push({ label: 'Reference this file', text: referenceFile(src.path) })
  return items
})
</script>

<template>
  <div class="main">
    <div class="main-head diff-head">
      <span class="title mono">{{ selection.kind === 'git-diff' ? selection.source.path : selection.path }}</span>
      <AskClaude :items="askItems" />
      <span v-if="model && images?.original && images?.modified" class="seg" style="margin: 0">
        <button :class="{ active: modelSide === 'original' }" style="padding: 2px 10px" @click="modelSide = 'original'">Before</button>
        <button :class="{ active: modelSide === 'modified' }" style="padding: 2px 10px" @click="modelSide = 'modified'">After</button>
      </span>
      <span v-if="svgText" class="seg view-seg" role="group" aria-label="View">
        <IconBtn icon="image" title="Image" :active="mode === 'image'" :aria-pressed="mode === 'image'" @click="mode = 'image'" />
        <IconBtn icon="changes" title="Diff" :active="mode === 'diff'" :aria-pressed="mode === 'diff'" @click="mode = 'diff'" />
      </span>
      <span v-else-if="canRender" class="seg view-seg" role="group" aria-label="View">
        <IconBtn icon="changes" title="Diff" :active="mode === 'diff'" :aria-pressed="mode === 'diff'" @click="mode = 'diff'" />
        <IconBtn v-if="canRich" icon="richdiff" title="Rich diff" :active="mode === 'rich'" :aria-pressed="mode === 'rich'" @click="mode = 'rich'" />
        <IconBtn icon="eye" title="Rendered" :active="mode === 'rendered'" :aria-pressed="mode === 'rendered'" @click="mode = 'rendered'" />
      </span>
      <span v-if="mode === 'rich' && richChanges !== null" class="status dim">
        {{ richChanges ? `${richChanges} changed block${richChanges === 1 ? '' : 's'}` : 'No visible changes' }}
      </span>
      <label v-if="mode === 'diff'" class="side-by-side" title="Side by side"><input v-model="sideBySide" type="checkbox" /> Side by side</label>
      <label v-if="mode === 'diff'" class="word-wrap" title="Word wrap"><input v-model="wordWrap" type="checkbox" /> Word wrap</label>
      <button :disabled="loading" @click="load">Reload</button>
    </div>
    <div class="main-body">
      <div v-if="loading" class="empty">Loading...</div>
      <div v-else-if="error" class="error">{{ error }}</div>
      <ImageView v-else-if="images && mode === 'image'" :original="images.original" :modified="images.modified" />
      <ModelView v-else-if="images && mode === 'model' && modelSrc" :key="modelSide" :src="modelSrc" :path="filePath" />
      <div v-else-if="sides?.binary" class="empty">Binary file: no text diff.</div>
      <div v-else-if="sides && mode === 'rendered' && canRender" class="scroll">
        <MarkdownView :source="sides.modified" />
      </div>
      <div v-else-if="sides && mode === 'rich' && canRich" class="scroll">
        <RichDiffView :original="sides.original" :modified="sides.modified" @changes="(n) => (richChanges = n)" />
      </div>
      <DiffView
        v-else-if="sides"
        ref="diffView"
        :original="sides.original"
        :modified="sides.modified"
        :path="selection.kind === 'git-diff' ? selection.source.path : selection.path"
        :side-by-side="sideBySide"
        :word-wrap="wordWrap"
        :notes="myNotes"
        @add-note="onAddNote"
        @update-note="updateNote"
        @remove-note="(id) => removeNotes([id])"
      />
    </div>
  </div>
</template>
