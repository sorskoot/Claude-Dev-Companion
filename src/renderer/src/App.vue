<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, provide, reactive, ref, watch } from 'vue'
import type { FeedbackKind, GitSource, Health, RunTarget, StatusResult, WorkspaceInfo } from '../../shared/api'
import { windowTitle } from '../../shared/title'
import type { GitTab, Section, Selection } from './types'
import { errorMessage } from './util'
import StartScreen from './components/StartScreen.vue'
import ChangesPanel from './components/ChangesPanel.vue'
import BranchesPanel from './components/BranchesPanel.vue'
import CommitsPanel from './components/CommitsPanel.vue'
import PrsPanel from './components/PrsPanel.vue'
import FilesPanel from './components/FilesPanel.vue'
import DiffPane from './components/DiffPane.vue'
import PrDetailView from './components/PrDetailView.vue'
import PreviewPane from './components/PreviewPane.vue'
import TerminalPane from './components/TerminalPane.vue'
import TabStrip from './components/TabStrip.vue'
import NotesBar from './components/NotesBar.vue'
import Icon from './components/Icon.vue'
import IconBtn from './components/IconBtn.vue'
import BranchSwitcher from './components/BranchSwitcher.vue'
import FeedbackDialog from './components/FeedbackDialog.vue'
import ScriptsDialog from './components/ScriptsDialog.vue'
import CleanupDialog from './components/CleanupDialog.vue'
import logo from './assets/logo.svg'
import claudeMark from './assets/claude.svg'
import { askClaudeKey, type AskOptions } from './claude'
import { bindNotes, focusNote, notes, notesPrompt, removeNotes, notesAskOptions, type DiffNote } from './notes'
import { closeTargets, fallbackActive, moveTab, neighbour, planAsk, restoreTabs, snapshotTabs, tabKey, touch, type ClaudeTab, type CloseScope, type Tab, type ViewSelection } from './tabs'

const ws = ref<WorkspaceInfo | null>(null)
const ready = ref(false)
const health = ref<Health | null>(null)
const status = ref<StatusResult | null>(null)
const statusError = ref('')
const section = ref<Section>('files')
// PRs is the tab used most, so Git opens on it. If gh cannot list them, the panel says why and the other tabs still work.
const gitTab = ref<GitTab>('prs')
const current = computed(() => (section.value === 'files' || !ws.value?.isGit ? 'files' : gitTab.value))
const seen = reactive<Record<string, boolean>>({})
watch(current, (c) => (seen[c] = true), { immediate: true })
const refreshToken = ref(0)

// --- Tabs ---
// Everything in the main pane lives in a tab: documents, changes, pull requests and Claude sessions share one strip.
// Clicking something opens it in a new tab, or brings its tab to the front when it is already open. Every tab stays
// mounted (hidden) while another one is shown, so it keeps its scroll position and a Claude session keeps running.
const tabs = ref<Tab[]>([])
const activeId = ref<string | null>(null)
/** Tab ids, most recently used first: decides which tab comes to the front when the active one closes. */
const mru = ref<string[]>([])
/** Recently closed viewer tabs, newest last (Reopen Closed Tab). */
const closed = ref<ViewSelection[]>([])
/** Creation order of the tabs. The panes render in this order, so dragging a tab never moves (and reloads) a pane. */
const created = new Map<string, number>()
let createdCounter = 0
/** Tabs that have been in front at least once. A tab restored from the last run loads only when it is first shown. */
const visited = ref(new Set<string>())

const activeTab = computed(() => tabs.value.find((t) => t.id === activeId.value) ?? null)
const panes = computed(() => tabs.value.filter((t) => visited.value.has(t.id)).sort((a, b) => (created.get(a.id) ?? 0) - (created.get(b.id) ?? 0)))
// Claude sessions only (what "Ask Claude" fills in), and every terminal tab: sessions plus package.json scripts and saved commands.
const terminals = computed(() => tabs.value.filter((t): t is ClaudeTab => t.kind === 'claude'))
const sessions = computed(() => terminals.value.filter((t) => !t.run))
// What the sidebar highlights: the viewer tab in front, or the one used last while a Claude session is in front.
const selection = computed<Selection>(() => {
  for (const id of [activeId.value, ...mru.value]) {
    const t = tabs.value.find((x) => x.id === id)
    if (t?.kind === 'view') return t.sel
  }
  return { kind: 'none' }
})

interface TermHandle {
  focus: () => void
  paste: (text: string) => void
  whenReady: () => Promise<void>
  restart: () => Promise<void>
}
const terms = new Map<string, TermHandle>()
let sessionCounter = 0

function addTab(tab: Tab): void {
  created.set(tab.id, ++createdCounter)
  // Like an editor: a new tab opens to the right of the one in front.
  const index = tabs.value.findIndex((t) => t.id === activeId.value)
  tabs.value.splice(index === -1 ? tabs.value.length : index + 1, 0, tab)
}

function activate(id: string | null): void {
  activeId.value = id
  if (!id) return
  visited.value.add(id)
  mru.value = touch(mru.value, id)
  if (terminals.value.some((s) => s.id === id)) void nextTick(() => terms.get(id)?.focus())
}

/** Open a file, change or pull request: focus its tab when it is already open, else open a new one. */
function openView(sel: ViewSelection): void {
  const id = tabKey(sel)
  if (!tabs.value.some((t) => t.id === id)) addTab({ kind: 'view', id, sel })
  activate(id)
}

function newSession(title?: string, pr?: number): ClaudeTab {
  sessionCounter++
  const id = crypto.randomUUID()
  addTab({ kind: 'claude', id, title: title || `Claude ${sessionCounter}`, exited: false, pr })
  activate(id)
  return sessions.value.find((x) => x.id === id)!
}

// --- package.json scripts and saved commands ---
// Each runs in its own tab (kept after it ends, so the output stays). Running one that already has a tab brings that
// tab to the front, and starts it again when it has ended.
const scriptsOpen = ref(false)
const runTabId = (run: RunTarget): string => (run.kind === 'script' ? `script:${run.name}` : `cmd:${run.id}`)
const openRuns = computed(() => terminals.value.flatMap((t) => (t.run ? [t.id] : [])))

function runTarget(run: RunTarget, title: string): void {
  scriptsOpen.value = false
  const id = runTabId(run)
  const existing = terminals.value.find((t) => t.id === id)
  if (existing) {
    activate(id)
    if (existing.exited) void terms.get(id)?.restart()
    return
  }
  addTab({ kind: 'claude', id, title, exited: false, run })
  activate(id)
}

/**
 * Fill the prompt of a Claude session with prepared text. Uses the session you are looking at, else the one you used
 * last, else starts a new one. With `opts.pr` only a session of that pull request without an unsent prompt is used
 * (see `pickSession`); `opts.newSession` always starts a new one with that title. Nothing is sent: the user reviews the
 * text and presses Enter. Prompts for a session that is still starting wait for it and arrive in the order asked.
 */
async function askClaude(text: string, opts?: AskOptions): Promise<void> {
  const plan = planAsk(sessions.value, [activeId.value, ...mru.value], opts)
  const session = plan.session ?? newSession(plan.title, plan.pr)
  // Marked before waiting, so a prompt asked in the meantime already sees it.
  session.draft = true
  activate(session.id)
  await nextTick()
  const term = terms.get(session.id)
  if (!term) {
    session.draft = false
    return
  }
  await term.whenReady()
  term.paste(text)
  // Again: an Enter while the session was starting (such as "trust this folder") did not send this prompt.
  session.draft = !session.exited
  term.focus()
}
provide(askClaudeKey, askClaude)

/** Open the diff a review note was written on and scroll to it. */
function openNote(n: DiffNote): void {
  if (n.target.kind === 'git') openView({ kind: 'git-diff', title: n.target.source.path, source: n.target.source })
  else openView({ kind: 'pr-diff', number: n.target.number, path: n.target.path, title: n.target.path })
  focusNote(n.id)
}

/** All review notes in one prompt (you still press Enter). They are removed here: the prompt now holds them. */
async function sendNotes(): Promise<void> {
  const list = [...notes.value]
  if (!list.length) return
  await askClaude(notesPrompt(list), notesAskOptions(list))
  removeNotes(list.map((n) => n.id))
}

/** Close one tab, the others, those to its right, or all. Running Claude sessions only end after a confirmation. */
function closeTabs(id: string, scope: CloseScope): void {
  const ids = new Set(closeTargets(tabs.value, id, scope))
  if (!ids.size) return
  const running = terminals.value.filter((s) => ids.has(s.id) && !s.exited)
  if (running.length === 1 && !window.confirm(`End "${running[0].title}"? The running ${running[0].run ? 'command' : 'Claude session'} will be stopped.`)) return
  if (running.length > 1 && !window.confirm(`This ends ${running.length} running Claude sessions and commands. Continue?`)) return
  for (const t of tabs.value) {
    if (!ids.has(t.id)) continue
    created.delete(t.id)
    visited.value.delete(t.id)
    if (t.kind === 'claude') terms.delete(t.id)
    else closed.value = [...closed.value.filter((c) => tabKey(c) !== t.id), t.sel].slice(-20)
  }
  tabs.value = tabs.value.filter((t) => !ids.has(t.id))
  mru.value = mru.value.filter((x) => !ids.has(x))
  if (activeId.value && ids.has(activeId.value)) activate(fallbackActive(tabs.value, mru.value))
}

function reopenClosed(): void {
  const sel = closed.value[closed.value.length - 1]
  if (!sel) return
  closed.value = closed.value.slice(0, -1)
  openView(sel)
}
// Something that is open (again) is no longer a closed tab to reopen.
watch(
  () => tabs.value.length,
  () => (closed.value = closed.value.filter((c) => !tabs.value.some((t) => t.id === tabKey(c))))
)

// The open viewer tabs are remembered per workspace folder and come back when the folder is opened again.
const tabsKey = (): string => `tabs:${ws.value?.path ?? ''}`
function restoreSavedTabs(): void {
  let saved: string | null = null
  try {
    saved = localStorage.getItem(tabsKey())
  } catch {
    // storage unavailable: start without tabs
  }
  const back = restoreTabs(saved)
  for (const t of back.tabs) created.set(t.id, ++createdCounter)
  tabs.value = back.tabs
  activate(back.active)
  // Save from here on: every change to the strip (open, close, reorder, a PR title arriving, another tab in front).
  watch(
    () => JSON.stringify(snapshotTabs(tabs.value, activeId.value, mru.value)),
    (json) => {
      try {
        localStorage.setItem(tabsKey(), json)
      } catch {
        // ignore
      }
    }
  )
}

function reorder(id: string, targetId: string, after: boolean): void {
  tabs.value = moveTab(tabs.value, id, targetId, after)
}

function setTermRef(id: string, el: unknown): void {
  if (el) terms.set(id, el as TermHandle)
}
function setExited(id: string, exited: boolean): void {
  const s = terminals.value.find((x) => x.id === id)
  if (s) s.exited = exited
}
/** The prompt now holds unsent text (typed), or it was sent or cleared, or the session started over. */
function setDraft(id: string, unsent: boolean): void {
  const s = terminals.value.find((x) => x.id === id)
  if (s) s.draft = unsent
}
function setTitle(id: string, title: string): void {
  const t = tabs.value.find((x) => x.id === id)
  if (t?.kind === 'view') t.title = title
}

// Tab shortcuts. Caught before the focused control sees them, so they also work from inside a diff or a terminal.
function onTabKey(ev: KeyboardEvent): void {
  if (!ev.ctrlKey || ev.altKey || ev.metaKey) return
  const key = ev.key.toLowerCase()
  let handled = true
  if (key === 'tab') activate(neighbour(tabs.value, activeId.value, ev.shiftKey ? -1 : 1))
  else if (key === 'pagedown' && !ev.shiftKey) activate(neighbour(tabs.value, activeId.value, 1))
  else if (key === 'pageup' && !ev.shiftKey) activate(neighbour(tabs.value, activeId.value, -1))
  else if (key === 'f4' && !ev.shiftKey && activeId.value) closeTabs(activeId.value, 'one')
  // Ctrl+W deletes a word in a Claude prompt, so there it stays with the terminal (Ctrl+F4 closes any tab).
  // Not while typing a note: that would close the diff and lose what was typed.
  else if (key === 'w' && !ev.shiftKey && activeTab.value?.kind === 'view' && !(ev.target as HTMLElement | null)?.closest?.('textarea, input'))
    closeTabs(activeTab.value.id, 'one')
  else if (key === 't' && ev.shiftKey) reopenClosed()
  else handled = false
  if (handled) {
    ev.preventDefault()
    ev.stopPropagation()
  }
}

// Live reload: the main process watches the documents of all open preview tabs.
const watched = computed(() =>
  tabs.value
    .flatMap((t) => (t.kind === 'view' && t.sel.kind === 'preview' ? [t.sel.path] : []))
    .sort()
    .join('\n')
)
watch(watched, (list) => void window.api.watchFiles(list ? list.split('\n') : []).catch(() => undefined))

const gitTabs: { id: GitTab; label: string }[] = [
  { id: 'changes', label: 'Changes' },
  { id: 'branches', label: 'Branches' },
  { id: 'commits', label: 'Commits' },
  { id: 'prs', label: 'PRs' }
]

// Resizable sidebar (width remembered between runs).
const sidebarW = ref(340)
try {
  const saved = Number(localStorage.getItem('sidebarWidth'))
  if (saved >= 240 && saved <= 700) sidebarW.value = saved
} catch {
  // storage unavailable: keep the default
}
const dragging = ref(false)
function startDrag(ev: MouseEvent): void {
  ev.preventDefault()
  dragging.value = true
  const move = (e: MouseEvent) => (sidebarW.value = Math.min(700, Math.max(240, e.clientX)))
  const up = () => {
    dragging.value = false
    window.removeEventListener('mousemove', move)
    window.removeEventListener('mouseup', up)
    try {
      localStorage.setItem('sidebarWidth', String(Math.round(sidebarW.value)))
    } catch {
      // ignore
    }
  }
  window.addEventListener('mousemove', move)
  window.addEventListener('mouseup', up)
}

async function refreshStatus(): Promise<void> {
  if (!ws.value?.isGit) return
  try {
    status.value = await window.api.gitStatus()
    statusError.value = ''
  } catch (e) {
    statusError.value = errorMessage(e)
  }
}

async function refreshAll(): Promise<void> {
  await refreshStatus()
  refreshToken.value++
}

// Window focus: local changes made elsewhere (editor, Claude Code) show up without pressing anything.
const onFocus = () => void refreshStatus()

// Help > Report a Bug / Suggest an Idea (also on the start screen, so it is set up before the workspace check).
const feedbackOpen = ref(false)
const feedbackKind = ref<FeedbackKind>('bug')
let offFeedback: (() => void) | null = null
let offScripts: (() => void) | null = null
let offCleanup: (() => void) | null = null
// Git > Clean Up Branches and Worktrees, also a button in the Branches panel.
const cleanupOpen = ref(false)

onMounted(async () => {
  offFeedback = window.api.onFeedback((kind) => {
    feedbackKind.value = kind
    feedbackOpen.value = true
  })
  offScripts = window.api.onScripts(() => void (ws.value && (scriptsOpen.value = true)))
  offCleanup = window.api.onCleanup(() => void (ws.value?.isGit && (cleanupOpen.value = true)))
  ws.value = await window.api.workspaceInfo()
  ready.value = true
  if (ws.value) {
    if (!ws.value.isGit) section.value = 'files'
    bindNotes(`notes:${ws.value.path}`)
    restoreSavedTabs()
    void refreshStatus()
    window.addEventListener('focus', onFocus)
    window.addEventListener('keydown', onTabKey, true)
  }
  health.value = await window.api.health()
})
onBeforeUnmount(() => {
  offFeedback?.()
  offScripts?.()
  offCleanup?.()
  window.removeEventListener('focus', onFocus)
  window.removeEventListener('keydown', onTabKey, true)
})

function selectGit(title: string, source: GitSource): void {
  openView({ kind: 'git-diff', title, source })
}
function selectPr(number: number): void {
  openView({ kind: 'pr', number })
}
function selectPrFile(number: number, path: string): void {
  openView({ kind: 'pr-diff', number, path, title: path })
}
/** A file clicked inside the pull request tab `tabId`. */
function selectPrFileOf(tabId: string, path: string): void {
  const t = tabs.value.find((x) => x.id === tabId)
  if (t?.kind === 'view' && t.sel.kind === 'pr') selectPrFile(t.sel.number, path)
}
function selectFile(path: string): void {
  openView({ kind: 'preview', path })
  section.value = 'files'
}

const gitBusy = ref(false)
const gitError = ref('')

async function gitAction(fn: () => Promise<void>): Promise<void> {
  gitBusy.value = true
  gitError.value = ''
  try {
    await fn()
  } catch (e) {
    gitError.value = errorMessage(e)
  } finally {
    gitBusy.value = false
    await refreshAll()
  }
}
const fetchRemote = () => gitAction(() => window.api.gitFetch())
const pullCurrent = () => gitAction(() => window.api.gitPull(status.value!.branch!))

async function switchBranch(name: string): Promise<void> {
  const dirty = pending.value
  if (
    dirty > 0 &&
    !window.confirm(`You have ${dirty} uncommitted change(s).\n\nGit will carry them over to '${name}', or refuse if they conflict. Switch anyway?`)
  )
    return
  await gitAction(() => window.api.gitCheckout(name))
}

// A worktree is a separate folder: this window either changes over to it (its Claude sessions end) or a new window opens on it.
async function switchWorktree(path: string, newWindow: boolean): Promise<void> {
  gitError.value = ''
  try {
    if (newWindow) {
      await window.api.openWorkspace(path)
      return
    }
    const running = terminals.value.filter((s) => !s.exited).length
    if (
      running > 0 &&
      !window.confirm(`Switching to this worktree ends the ${running} running Claude session${running === 1 ? '' : 's'} and commands in this window. Continue?`)
    )
      return
    await window.api.switchWorkspace(path)
  } catch (e) {
    gitError.value = errorMessage(e)
  }
}

function newWindow(): void {
  void window.api.newWindow()
}

async function openFolder(): Promise<void> {
  const p = await window.api.pickFolder()
  if (p) await window.api.openWorkspace(p).catch((e) => alert(errorMessage(e)))
}

const branchLabel = computed(() => (status.value ? (status.value.branch ?? `detached @ ${status.value.oid}`) : ''))

// Several windows (one per worktree) are easy to mix up: put the folder and branch in the window title.
watch([ws, status], () => {
  if (ws.value) document.title = windowTitle(ws.value.name, branchLabel.value)
})
const pending = computed(() => status.value?.files.length ?? 0)
const canPull = computed(() => !!(status.value?.branch && status.value.upstream && status.value.behind > 0 && status.value.ahead === 0))
</script>

<template>
  <FeedbackDialog :open="feedbackOpen" :kind="feedbackKind" @close="feedbackOpen = false" />
  <ScriptsDialog :open="scriptsOpen" :running="openRuns" @close="scriptsOpen = false" @run="runTarget" />
  <CleanupDialog :open="cleanupOpen" @close="cleanupOpen = false" @changed="refreshAll" />
  <div v-if="!ready"></div>
  <StartScreen v-else-if="!ws" />
  <div v-else class="app">
    <header class="topbar">
      <span class="ws" :title="ws.path">{{ ws.name }}</span>
      <template v-if="ws.isGit && status">
        <BranchSwitcher :label="branchLabel" :disabled="gitBusy" @checkout="switchBranch" @worktree="switchWorktree" />
        <span v-if="status.ahead || status.behind" class="dim" :title="`vs ${status.upstream}`">&uarr;{{ status.ahead }} &darr;{{ status.behind }}</span>
        <span :class="pending ? 'warn' : 'dim'">{{ pending ? `${pending} local change${pending === 1 ? '' : 's'}` : 'clean' }}</span>
        <span v-if="status.ahead > 0 && status.behind > 0" class="chip warn" title="Local and remote both have new commits: pull would need a merge or rebase">diverged</span>
      </template>
      <span v-else-if="!ws.isGit" class="dim">not a git repository</span>
      <span v-if="statusError" class="bad" :title="statusError">git error</span>
      <span class="spacer"></span>

      <span v-if="health?.gh" class="gh" :class="{ off: !health.ghAuth }" :title="health.ghAuth ? 'GitHub CLI is logged in' : 'Run gh auth login'">
        <span class="dot"></span>{{ health.ghAuth ? (health.ghUser ?? 'gh') : 'gh: not logged in' }}
      </span>
      <div class="actions">
        <IconBtn
          v-if="canPull && status"
          icon="pull"
          primary
          :disabled="gitBusy"
          :title="`Fast-forward ${status.branch} to ${status.upstream} (git pull --ff-only)`"
          @click="pullCurrent"
        >
          Pull {{ status.behind }}
        </IconBtn>
        <template v-if="ws.isGit">
          <IconBtn icon="fetch" title="Fetch (git fetch --prune): updates the up/down counts" :disabled="gitBusy" @click="fetchRemote" />
          <IconBtn icon="refresh" title="Refresh everything" @click="refreshAll" />
          <span class="vsep"></span>
        </template>
        <IconBtn icon="folder" title="Open another folder in a new window (Ctrl+O)" @click="openFolder" />
        <IconBtn icon="window" title="New window (Ctrl+Shift+N)" @click="newWindow" />
        <span class="vsep"></span>
        <IconBtn icon="play" title="Run a script or saved command (Ctrl+Shift+R)" @click="scriptsOpen = true" />
        <button class="claude-btn" :class="{ active: activeTab?.kind === 'claude' }" title="New Claude session" aria-label="New Claude session" @click="newSession()">
          <img :src="claudeMark" alt="" />
        </button>
      </div>
    </header>
    <div v-if="gitError" class="banner" style="display: flex; gap: 8px; align-items: center; white-space: pre-wrap">
      <span style="flex: 1">{{ gitError }}</span>
      <button @click="gitError = ''">Dismiss</button>
    </div>
    <div v-if="health && !health.git" class="banner">git was not found on PATH. Install Git for Windows to use the git features.</div>
    <div v-else-if="health && !health.gh" class="banner">GitHub CLI (gh) was not found on PATH. Pull requests are unavailable.</div>
    <div v-else-if="health && !health.ghAuth" class="banner">gh is not logged in. Run <code>gh auth login</code> in a terminal to see pull requests.</div>

    <div class="body">
      <aside class="sidebar" :style="{ width: sidebarW + 'px' }">
        <div v-if="ws.isGit" class="seg">
          <button :class="{ active: section === 'files' }" @click="section = 'files'"><Icon name="file" :size="14" />Files</button>
          <button :class="{ active: section === 'git' }" @click="section = 'git'"><Icon name="branch" :size="14" />Git</button>
        </div>

        <div v-if="section === 'git' && ws.isGit" class="subtabs">
          <button v-for="t in gitTabs" :key="t.id" :class="{ active: gitTab === t.id }" @click="gitTab = t.id">
            {{ t.label }}<span v-if="t.id === 'changes' && pending" class="count">{{ pending }}</span>
          </button>
        </div>
        <!-- Each panel is mounted the first time it is shown and afterwards only hidden, so its state survives tab switches. -->
        <ChangesPanel
          v-if="seen.changes"
          v-show="current === 'changes'"
          :status="status"
          :selection="selection"
          :refresh-token="refreshToken"
          @select="selectGit"
          @refresh="refreshAll"
        />
        <BranchesPanel
          v-if="seen.branches"
          v-show="current === 'branches'"
          :status="status"
          :refresh-token="refreshToken"
          @changed="refreshAll"
          @worktree="switchWorktree"
          @cleanup="cleanupOpen = true"
        />
        <CommitsPanel v-if="seen.commits" v-show="current === 'commits'" :selection="selection" :refresh-token="refreshToken" @select="selectGit" />
        <PrsPanel
          v-if="seen.prs"
          v-show="current === 'prs'"
          :selection="selection"
          :current-branch="status?.branch ?? null"
          :refresh-token="refreshToken"
          :me="health?.ghUser ?? null"
          @select="selectPr"
        />
        <FilesPanel v-if="seen.files" v-show="current === 'files'" :selection="selection" :refresh-token="refreshToken" @select="selectFile" />
      </aside>
      <div class="splitter" :class="{ dragging }" @mousedown="startDrag"></div>

      <div class="content">
        <NotesBar @open="openNote" @send="sendNotes" />
        <TabStrip
          v-if="tabs.length"
          :tabs="tabs"
          :active-id="activeId"
          :can-reopen="closed.length > 0"
          @select="activate"
          @close="closeTabs"
          @move="reorder"
          @reopen="reopenClosed"
          @new-claude="newSession()"
        />
        <div class="content-body">
          <template v-for="t in panes" :key="t.id">
            <TerminalPane
              v-if="t.kind === 'claude'"
              v-show="activeId === t.id"
              :ref="(el) => setTermRef(t.id, el)"
              :title="t.title"
              :run="t.run"
              @state="(st) => setExited(t.id, st === 'exited')"
              @draft="(unsent) => setDraft(t.id, unsent)"
            />
            <DiffPane v-else-if="t.sel.kind === 'git-diff' || t.sel.kind === 'pr-diff'" v-show="activeId === t.id" :selection="t.sel" />
            <PrDetailView
              v-else-if="t.sel.kind === 'pr'"
              v-show="activeId === t.id"
              :number="t.sel.number"
              :active="activeId === t.id"
              :me="health?.ghUser ?? null"
              :current-branch="status?.branch ?? null"
              @open-file="(p) => selectPrFileOf(t.id, p)"
              @open-source="selectGit"
              @title="(title) => setTitle(t.id, title)"
              @changed="refreshAll"
            />
            <PreviewPane v-else v-show="activeId === t.id" :path="t.sel.path" :token="ws.token" :active="activeId === t.id" @open-file="selectFile" />
          </template>
          <div v-if="!tabs.length" class="main">
            <div class="centered">
              <div class="placeholder">
                <img :src="logo" alt="" />
                <div>Select a changed file, commit, pull request or document.</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
