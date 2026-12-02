<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import Icon from './Icon.vue'
import IconBtn from './IconBtn.vue'
import claudeMark from '../assets/claude.svg'
import { tabHints, tabIcon, tabLabel, tabTooltip, type CloseScope, type Tab } from '../tabs'

// The strip above the main pane: one tab per open document, change, pull request and Claude session.
const props = defineProps<{ tabs: Tab[]; activeId: string | null; canReopen: boolean }>()
const emit = defineEmits<{
  (e: 'select', id: string): void
  (e: 'close', id: string, scope: CloseScope): void
  (e: 'move', id: string, targetId: string, after: boolean): void
  (e: 'reopen'): void
  (e: 'new-claude'): void
}>()

const strip = ref<HTMLElement>()
const hints = computed(() => tabHints(props.tabs))

// Keep the tab in front visible when the strip is wider than the window.
watch(
  () => [props.activeId, props.tabs.length],
  () =>
    void nextTick(() => {
      strip.value?.querySelector('.tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }),
  { flush: 'post' }
)

// A mouse wheel scrolls the strip sideways.
function onWheel(ev: WheelEvent): void {
  if (!strip.value || ev.deltaX !== 0 || strip.value.scrollWidth <= strip.value.clientWidth) return
  ev.preventDefault()
  strip.value.scrollLeft += ev.deltaY
}

// --- Reorder by dragging ---
const dragId = ref<string | null>(null)
const drop = ref<{ id: string; after: boolean } | null>(null)

function onDragStart(ev: DragEvent, id: string): void {
  dragId.value = id
  if (ev.dataTransfer) {
    ev.dataTransfer.effectAllowed = 'move'
    ev.dataTransfer.setData('text/plain', id)
  }
}
function onDragOver(ev: DragEvent, id: string): void {
  if (!dragId.value) return
  ev.preventDefault()
  ev.stopPropagation()
  if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move'
  const box = (ev.currentTarget as HTMLElement).getBoundingClientRect()
  drop.value = { id, after: ev.clientX > box.left + box.width / 2 }
}
// Over the empty part of the strip: drop behind the last tab.
function onDragOverStrip(ev: DragEvent): void {
  const last = props.tabs[props.tabs.length - 1]
  if (!dragId.value || !last) return
  ev.preventDefault()
  drop.value = { id: last.id, after: true }
}
function onDrop(ev: DragEvent): void {
  ev.preventDefault()
  ev.stopPropagation()
  if (dragId.value && drop.value) emit('move', dragId.value, drop.value.id, drop.value.after)
  endDrag()
}
function endDrag(): void {
  dragId.value = null
  drop.value = null
}
const dropClass = (id: string) =>
  drop.value?.id === id && dragId.value !== id ? (drop.value.after ? 'drop-after' : 'drop-before') : ''

// --- Right-click menu ---
const menu = ref<{ id: string; x: number; y: number } | null>(null)
const menuIndex = computed(() => props.tabs.findIndex((t) => t.id === menu.value?.id))

function openMenu(ev: MouseEvent, id: string): void {
  // Keep the menu inside the window.
  menu.value = { id, x: Math.min(ev.clientX, window.innerWidth - 250), y: Math.min(ev.clientY, window.innerHeight - 190) }
  document.addEventListener('mousedown', onDocDown, true)
  document.addEventListener('keydown', onDocKey, true)
  window.addEventListener('blur', closeMenu)
}
function closeMenu(): void {
  menu.value = null
  document.removeEventListener('mousedown', onDocDown, true)
  document.removeEventListener('keydown', onDocKey, true)
  window.removeEventListener('blur', closeMenu)
}
function onDocDown(ev: MouseEvent): void {
  if (!(ev.target as HTMLElement).closest?.('.ctx-menu')) closeMenu()
}
function onDocKey(ev: KeyboardEvent): void {
  if (ev.key === 'Escape') closeMenu()
}
function run(scope: CloseScope): void {
  const id = menu.value?.id
  closeMenu()
  if (id) emit('close', id, scope)
}
function reopen(): void {
  closeMenu()
  emit('reopen')
}
onBeforeUnmount(closeMenu)
</script>

<template>
  <div ref="strip" class="tabstrip" role="tablist" @wheel="onWheel" @dragover="onDragOverStrip" @drop="onDrop">
    <div
      v-for="t in tabs"
      :key="t.id"
      class="tab"
      role="tab"
      :aria-selected="activeId === t.id"
      :class="[{ active: activeId === t.id, exited: t.kind === 'claude' && t.exited, dragging: dragId === t.id }, dropClass(t.id)]"
      :title="tabTooltip(t)"
      draggable="true"
      @click="emit('select', t.id)"
      @mousedown.middle.prevent
      @auxclick.middle.prevent="emit('close', t.id, 'one')"
      @contextmenu.prevent="openMenu($event, t.id)"
      @dragstart="onDragStart($event, t.id)"
      @dragover="onDragOver($event, t.id)"
      @drop="onDrop"
      @dragend="endDrag"
    >
      <img v-if="t.kind === 'claude' && !t.run" :src="claudeMark" alt="" />
      <Icon v-else :name="tabIcon(t)" :size="14" />
      <span class="tab-label">{{ tabLabel(t) }}</span>
      <span v-if="hints[t.id]" class="tab-hint">{{ hints[t.id] }}</span>
      <button class="tab-close" title="Close (Ctrl+W)" aria-label="Close tab" draggable="false" @click.stop="emit('close', t.id, 'one')">
        <Icon name="close" :size="11" />
      </button>
    </div>
    <IconBtn icon="plus" title="New Claude session" class="tab-add" @click="emit('new-claude')" />
  </div>
  <div v-if="menu" class="ctx-menu" role="menu" :style="{ left: menu.x + 'px', top: menu.y + 'px' }" @contextmenu.prevent>
    <button role="menuitem" @click="run('one')">Close<kbd>Ctrl+W</kbd></button>
    <button role="menuitem" :disabled="tabs.length < 2" @click="run('others')">Close Others</button>
    <button role="menuitem" :disabled="menuIndex === tabs.length - 1" @click="run('right')">Close to the Right</button>
    <button role="menuitem" @click="run('all')">Close All</button>
    <div class="ctx-sep"></div>
    <button role="menuitem" :disabled="!canReopen" @click="reopen">Reopen Closed Tab<kbd>Ctrl+Shift+T</kbd></button>
  </div>
</template>
