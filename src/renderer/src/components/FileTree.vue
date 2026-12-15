<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import Icon from './Icon.vue'
import claudeMark from '../assets/claude.svg'
import { errorMessage } from '../util'

export interface TreeItem {
  /** Workspace-relative path with forward slashes. */
  path: string
  /** Short marker before the name (status letter, "MD", ...). */
  badge?: string
  badgeClass?: string
  /** Small tag after the name (for example "S" for staged). */
  chip?: string
  adds?: number
  dels?: number
  /** Claude's risk/impact rating, shown as a badge with the reason on hover. */
  risk?: { level: 'high' | 'medium' | 'low'; reason: string; stale?: boolean }
}

const RISK_ORDER = { high: 0, medium: 1, low: 2 } as const
const RISK_LABEL = { high: 'High', medium: 'Med', low: 'Low' } as const
const RISK_CLASS = { high: 'bad', medium: 'warn', low: 'ok' } as const

const props = withDefaults(
  defineProps<{
    items: TreeItem[]
    selectedPath?: string | null
    /** Only show items whose path contains this text; matching folders are opened. */
    filter?: string
    /** Extra left padding in px (for a tree nested inside another list). */
    baseIndent?: number
    /** Trees with at most this many items start fully expanded, bigger ones start collapsed. */
    expandUpTo?: number
    /** Show a hover button on file rows that sends an @reference to Claude. */
    sendable?: boolean
    /** Show a flat list ordered by risk (high first, unrated last) instead of the folder tree. */
    riskFirst?: boolean
  }>(),
  { selectedPath: null, filter: '', baseIndent: 8, expandUpTo: 40, sendable: false, riskFirst: false }
)
const emit = defineEmits<{ (e: 'select', path: string): void; (e: 'send', path: string): void }>()

const menu = ref<{ path: string; x: number; y: number } | null>(null)
const menuAction = ref<HTMLButtonElement | null>(null)
const revealError = ref('')
let menuOpener: HTMLElement | null = null
function closeMenu(restoreFocus = true): void {
  const opener = menuOpener
  menuOpener = null
  menu.value = null
  document.removeEventListener('mousedown', onDocDown, true)
  document.removeEventListener('keydown', onDocKey, true)
  window.removeEventListener('blur', onWindowBlur)
  if (restoreFocus && opener?.isConnected) opener.focus()
}
function onDocDown(ev: MouseEvent): void {
  if (!(ev.target as HTMLElement).closest?.('.ctx-menu')) closeMenu()
}
function onDocKey(ev: KeyboardEvent): void {
  if (ev.key === 'Escape') {
    ev.preventDefault()
    ev.stopPropagation()
    closeMenu()
  } else if (ev.key === 'Tab') {
    closeMenu()
  }
}
function onWindowBlur(): void {
  closeMenu(false)
}
function showMenu(row: Row, opener: HTMLElement, x: number, y: number): void {
  revealError.value = ''
  menuOpener = opener
  const currentMenu = { path: row.path, x: Math.max(0, Math.min(x, window.innerWidth - 240)), y: Math.max(0, Math.min(y, window.innerHeight - 40)) }
  menu.value = currentMenu
  document.addEventListener('mousedown', onDocDown, true)
  document.addEventListener('keydown', onDocKey, true)
  window.addEventListener('blur', onWindowBlur)
  void nextTick(() => {
    if (menuOpener === opener && menu.value?.path === row.path) menuAction.value?.focus()
  })
}
function openMenu(ev: MouseEvent, row: Row): void {
  if (row.kind !== 'file') return
  ev.preventDefault()
  showMenu(row, ev.currentTarget as HTMLElement, ev.clientX, ev.clientY)
}
function onRowKey(ev: KeyboardEvent, row: Row): void {
  if (row.kind !== 'file') return
  if (ev.key === 'ContextMenu' || (ev.shiftKey && ev.key === 'F10')) {
    ev.preventDefault()
    const opener = ev.target as HTMLElement
    const rect = (ev.currentTarget as HTMLElement).getBoundingClientRect()
    showMenu(row, opener, rect.left, rect.bottom)
  } else if (ev.target === ev.currentTarget && (ev.key === 'Enter' || ev.key === ' ')) {
    ev.preventDefault()
    emit('select', row.path)
  }
}
async function revealOnDisk(): Promise<void> {
  const path = menu.value?.path
  closeMenu()
  if (!path) return
  try {
    await window.api.revealFile(path)
  } catch (e) {
    revealError.value = errorMessage(e)
  }
}
onBeforeUnmount(() => closeMenu(false))

interface Node {
  name: string
  path: string
  dirs: Map<string, Node>
  items: TreeItem[]
}
interface Row {
  kind: 'dir' | 'file'
  path: string
  name: string
  depth: number
  open?: boolean
  item?: TreeItem
}

/** 'default' = size based; 'all' / 'none' after the user pressed expand / collapse all. Individual toggles are XOR-ed on top. */
const mode = ref<'default' | 'all' | 'none'>('default')
const toggled = ref(new Set<string>())

const filtering = computed(() => props.filter.trim() !== '')
const visibleItems = computed(() => {
  const q = props.filter.trim().toLowerCase()
  return q ? props.items.filter((i) => i.path.toLowerCase().includes(q)) : props.items
})

function ancestors(path: string): string[] {
  const parts = path.split('/').slice(0, -1)
  return parts.map((_, i) => parts.slice(0, i + 1).join('/'))
}

const baseOpen = computed(() => (mode.value === 'all' ? true : mode.value === 'none' ? false : props.items.length <= props.expandUpTo))
const isOpen = (dir: string) => filtering.value || baseOpen.value !== toggled.value.has(dir)

function toggle(dir: string): void {
  const next = new Set(toggled.value)
  if (next.has(dir)) next.delete(dir)
  else next.add(dir)
  toggled.value = next
}

function reveal(path: string | null): void {
  if (!path) return
  const next = new Set(toggled.value)
  for (const a of ancestors(path)) {
    if (!(baseOpen.value !== next.has(a))) {
      if (next.has(a)) next.delete(a)
      else next.add(a)
    }
  }
  toggled.value = next
}
watch(() => props.selectedPath, reveal)

function expandAll(): void {
  mode.value = 'all'
  toggled.value = new Set()
}
function collapseAll(): void {
  mode.value = 'none'
  toggled.value = new Set()
}
defineExpose({ expandAll, collapseAll })

function build(list: TreeItem[]): Node {
  const root: Node = { name: '', path: '', dirs: new Map(), items: [] }
  for (const item of list) {
    const parts = item.path.split('/')
    let node = root
    for (let i = 0; i < parts.length - 1; i++) {
      let next = node.dirs.get(parts[i])
      if (!next) {
        next = { name: parts[i], path: parts.slice(0, i + 1).join('/'), dirs: new Map(), items: [] }
        node.dirs.set(parts[i], next)
      }
      node = next
    }
    node.items.push(item)
  }
  return root
}

const rank = (i: TreeItem): number => (i.risk ? RISK_ORDER[i.risk.level] : 3)

const rows = computed<Row[]>(() => {
  if (props.riskFirst) {
    return [...visibleItems.value]
      .sort((a, b) => rank(a) - rank(b) || a.path.localeCompare(b.path))
      .map((item) => ({ kind: 'file', path: item.path, name: item.path, depth: 0, item }))
  }
  const out: Row[] = []
  const walk = (node: Node, depth: number): void => {
    const dirs = [...node.dirs.values()].sort((a, b) => a.name.localeCompare(b.name))
    for (let d of dirs) {
      // Compact chains of single-child folders ("docs/rfcs/2026") into one row, like VS Code.
      let label = d.name
      while (d.items.length === 0 && d.dirs.size === 1) {
        d = [...d.dirs.values()][0]
        label += '/' + d.name
      }
      const open = isOpen(d.path)
      out.push({ kind: 'dir', path: d.path, name: label, depth, open })
      if (open) walk(d, depth + 1)
    }
    const files = [...node.items].sort((a, b) => a.path.localeCompare(b.path))
    for (const item of files) {
      out.push({ kind: 'file', path: item.path, name: item.path.slice(item.path.lastIndexOf('/') + 1), depth, item })
    }
  }
  walk(build(visibleItems.value), 0)
  return out
})

// Make sure the selected file is visible when the tree first shows it.
reveal(props.selectedPath)
</script>

<template>
  <div>
    <div v-if="revealError" class="error" role="alert">{{ revealError }}</div>
    <div
      v-for="r in rows"
      :key="r.kind + r.path"
      class="row"
      :class="{ sel: r.kind === 'file' && r.path === selectedPath }"
      :style="{ paddingLeft: baseIndent + r.depth * 14 + 'px' }"
      :title="r.path"
      :tabindex="r.kind === 'file' ? 0 : undefined"
      :aria-haspopup="r.kind === 'file' ? 'menu' : undefined"
      @click="r.kind === 'dir' ? toggle(r.path) : emit('select', r.path)"
      @contextmenu="openMenu($event, r)"
      @keydown="onRowKey($event, r)"
    >
      <Icon v-if="r.kind === 'dir'" name="chevron" :size="12" class="chev" :class="{ open: r.open }" />
      <span v-else class="badge" :class="r.item?.badgeClass">{{ r.item?.badge ?? '' }}</span>
      <span class="grow" :style="{ fontWeight: r.kind === 'dir' ? 500 : 400 }">{{ r.name }}</span>
      <span v-if="r.item?.chip" class="chip">{{ r.item.chip }}</span>
      <button v-if="sendable && r.kind === 'file'" class="row-action" title="Reference this file in Claude" aria-label="Reference this file in Claude" @click.stop="emit('send', r.path)">
        <img :src="claudeMark" alt="" />
      </button>
      <template v-if="r.item && (r.item.adds !== undefined || r.item.dels !== undefined)">
        <span class="ok">+{{ r.item.adds ?? 0 }}</span>
        <span class="bad">-{{ r.item.dels ?? 0 }}</span>
      </template>
      <!-- Last on the row so the badges line up in one column. -->
      <span
        v-if="r.item?.risk"
        class="chip risk"
        :class="[RISK_CLASS[r.item.risk.level], { stale: r.item.risk.stale }]"
        :title="`${RISK_LABEL[r.item.risk.level]} risk/impact${r.item.risk.stale ? ' (rated on an older commit)' : ''}: ${r.item.risk.reason}`"
        >{{ RISK_LABEL[r.item.risk.level] }}</span
      >
    </div>
    <Teleport to="body">
      <div v-if="menu" class="ctx-menu" role="menu" :style="{ left: menu.x + 'px', top: menu.y + 'px' }" @contextmenu.prevent>
        <button ref="menuAction" role="menuitem" @click="revealOnDisk">Show in file manager</button>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.row:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: -2px;
}
</style>
