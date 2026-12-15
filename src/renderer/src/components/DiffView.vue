<script setup lang="ts">
import { h, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { languageFor, monaco, themeName } from '../monaco'
import { NoteZones, type ZoneSpec } from '../noteZones'
import { lineLabel, mapOriginalLine, type DiffNote, type NoteSide } from '../notes'
import NoteCard from './NoteCard.vue'

// Thin wrapper around the Monaco diff editor so nothing else in the app depends on Monaco.
// With `notes` given it also shows review notes between the lines: hover a line and click the + in the gutter (drag
// over several lines for a range), or select lines and use "Add note for Claude" in the context menu.
const props = defineProps<{ original: string; modified: string; path: string; sideBySide: boolean; wordWrap: boolean; notes?: DiffNote[] }>()
const emit = defineEmits<{
  (e: 'add-note', note: { side: NoteSide; startLine: number; endLine: number; code: string; body: string }): void
  (e: 'update-note', id: string, body: string): void
  (e: 'remove-note', id: string): void
}>()

const host = ref<HTMLElement>()
let editor: monaco.editor.IStandaloneDiffEditor | null = null
let models: monaco.editor.ITextModel[] = []
let media: MediaQueryList | null = null
let zones: Record<NoteSide, NoteZones> | null = null
const subs: monaco.IDisposable[] = []

/** The note being written: only one at a time. */
const draft = ref<{ side: NoteSide; startLine: number; endLine: number } | null>(null)

const sub = (side: NoteSide) => (side === 'original' ? editor!.getOriginalEditor() : editor!.getModifiedEditor())

function setModels(): void {
  if (!editor) return
  const lang = languageFor(props.path)
  const original = monaco.editor.createModel(props.original, lang)
  const modified = monaco.editor.createModel(props.modified, lang)
  // Monaco drops view zones with the old model.
  zones?.original.clear()
  zones?.modified.clear()
  editor.setModel({ original, modified })
  models.forEach((m) => m.dispose())
  models = [original, modified]
  renderNotes()
}

function openDraft(side: NoteSide, a: number, b: number): void {
  if (!props.notes) return
  // In the inline view the old side has no gutter of its own; a note there could not be shown at its line.
  if (side === 'original' && !props.sideBySide) return
  draft.value = { side, startLine: Math.min(a, b), endLine: Math.max(a, b) }
}

function renderNotes(): void {
  if (!editor || !zones) return
  const specs: Record<NoteSide, ZoneSpec[]> = { original: [], modified: [] }
  // Inline view: old-side notes go to the new side, under the block where the old lines are shown.
  const place = (side: NoteSide, line: number): { side: NoteSide; line: number } =>
    side === 'original' && !props.sideBySide ? { side: 'modified', line: mapOriginalLine(line, editor!.getLineChanges() ?? []) } : { side, line }
  for (const n of props.notes ?? []) {
    const at = place(n.side, n.endLine)
    specs[at.side].push({
      key: n.id,
      afterLine: at.line,
      vnode: () =>
        h(NoteCard, {
          label: lineLabel(n),
          body: n.body,
          onSave: (body: string) => emit('update-note', n.id, body),
          onRemove: () => emit('remove-note', n.id)
        })
    })
  }
  const d = draft.value
  if (d) {
    specs[d.side].push({
      key: `draft:${d.side}:${d.startLine}:${d.endLine}`,
      afterLine: d.endLine,
      vnode: () =>
        h(NoteCard, {
          label: lineLabel(d),
          body: '',
          draft: true,
          onSave: (body: string) => {
            const model = sub(d.side).getModel()
            const code = model && d.startLine <= model.getLineCount() ? model.getLineContent(d.startLine) : ''
            emit('add-note', { ...d, code, body })
            draft.value = null
          },
          onCancel: () => (draft.value = null)
        })
    })
  }
  zones.original.set(specs.original)
  zones.modified.set(specs.modified)
}

/** Scroll to a note's line (when it is opened from the notes list). */
function reveal(n: DiffNote): void {
  if (!editor) return
  const side = n.side === 'original' && !props.sideBySide ? 'modified' : n.side
  const line = side === n.side ? n.endLine : mapOriginalLine(n.endLine, editor.getLineChanges() ?? [])
  sub(side).revealLineInCenter(line)
}

/** The + in the gutter, notes by click or drag, and the context-menu action, for one side of the diff. */
function wireNotes(ed: monaco.editor.IStandaloneCodeEditor, side: NoteSide): void {
  const hover = ed.createDecorationsCollection()
  const T = monaco.editor.MouseTargetType
  const lineTargets = new Set([T.GUTTER_GLYPH_MARGIN, T.GUTTER_LINE_NUMBERS, T.GUTTER_LINE_DECORATIONS, T.CONTENT_TEXT, T.CONTENT_EMPTY])
  let downLine: number | null = null
  let downSel: monaco.Selection | null = null
  const plusAt = (line: number) =>
    hover.set([{ range: new monaco.Range(line, 1, line, 1), options: { glyphMarginClassName: 'note-add codicon codicon-add', glyphMarginHoverMessage: { value: 'Add a note for Claude (drag for several lines)' } } }])
  subs.push(
    ed.onMouseMove((e) => {
      if (!props.notes) return
      const line = e.target.position?.lineNumber
      if (line && lineTargets.has(e.target.type)) plusAt(line)
      else if (downLine === null) hover.clear()
    }),
    ed.onMouseLeave(() => downLine === null && hover.clear()),
    ed.onMouseDown((e) => {
      downSel = ed.getSelection()
      downLine = props.notes && e.target.type === T.GUTTER_GLYPH_MARGIN && e.target.position ? e.target.position.lineNumber : null
    }),
    ed.onMouseUp((e) => {
      if (downLine === null) return
      const start = downLine
      downLine = null
      const end = e.target.position?.lineNumber ?? start
      // A plain click inside a selection of several lines takes the whole selection.
      if (start === end && downSel && !downSel.isEmpty() && downSel.startLineNumber <= start && start <= downSel.endLineNumber) {
        openDraft(side, downSel.startLineNumber, downSel.endColumn === 1 && downSel.endLineNumber > downSel.startLineNumber ? downSel.endLineNumber - 1 : downSel.endLineNumber)
      } else openDraft(side, start, end)
    }),
    ed.addAction({
      id: 'cdc.addNote',
      label: 'Add note for Claude',
      contextMenuGroupId: 'navigation',
      contextMenuOrder: 0,
      run: (x) => {
        const s = x.getSelection() ?? x.getPosition()
        if (!s) return
        const start = 'startLineNumber' in s ? s.startLineNumber : s.lineNumber
        let end = 'endLineNumber' in s ? s.endLineNumber : s.lineNumber
        if ('endColumn' in s && s.endColumn === 1 && end > start) end--
        openDraft(side, start, end)
      }
    })
  )
}

const onTheme = () => monaco.editor.setTheme(themeName())

onMounted(() => {
  editor = monaco.editor.createDiffEditor(host.value!, {
    readOnly: true,
    originalEditable: false,
    renderSideBySide: props.sideBySide,
    diffWordWrap: props.wordWrap ? 'on' : 'off',
    automaticLayout: true,
    minimap: { enabled: false },
    scrollBeyondLastLine: false,
    fontSize: 13,
    theme: themeName(),
    hideUnchangedRegions: { enabled: true },
    // The collapsed-region bar ("N hidden lines" with its expand arrows) sticks out about 10px above its own row, so at the
    // very top of the editor it would touch the edge: leave that much room.
    padding: { top: 10, bottom: 10 },
    renderOverviewRuler: true,
    // Room for the + that adds a note.
    glyphMargin: !!props.notes
  })
  media = window.matchMedia('(prefers-color-scheme: dark)')
  media.addEventListener('change', onTheme)
  zones = { original: new NoteZones(editor.getOriginalEditor()), modified: new NoteZones(editor.getModifiedEditor()) }
  if (props.notes) {
    wireNotes(editor.getOriginalEditor(), 'original')
    wireNotes(editor.getModifiedEditor(), 'modified')
    // Old-side notes in the inline view need the computed diff to find their place.
    subs.push(editor.onDidUpdateDiff(renderNotes))
  }
  setModels()
})

watch(() => [props.original, props.modified, props.path], setModels)
watch(() => props.wordWrap, (v) => editor?.updateOptions({ diffWordWrap: v ? 'on' : 'off' }))
watch(
  () => props.sideBySide,
  (v) => {
    editor?.updateOptions({ renderSideBySide: v })
    if (!v && draft.value?.side === 'original') draft.value = null
    renderNotes()
  }
)
watch([() => props.notes, draft], renderNotes, { deep: true })

onBeforeUnmount(() => {
  media?.removeEventListener('change', onTheme)
  subs.forEach((s) => s.dispose())
  zones?.original.dispose()
  zones?.modified.dispose()
  editor?.setModel(null)
  models.forEach((m) => m.dispose())
  editor?.dispose()
})

defineExpose({ reveal })
</script>

<template>
  <div ref="host" class="diff-host"></div>
</template>
