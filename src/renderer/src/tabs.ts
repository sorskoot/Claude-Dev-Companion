import type { AskOptions } from './claude'
import type { GitSource, RunTarget } from '../../shared/api'
import type { Selection } from './types'

/** Something the viewer can show in a tab (everything except "nothing selected"). */
export type ViewSelection = Exclude<Selection, { kind: 'none' }>

export interface ViewTab {
  kind: 'view'
  id: string
  sel: ViewSelection
  /** Filled in once the content is loaded (a PR's title). */
  title?: string
}
export interface ClaudeTab {
  kind: 'claude'
  id: string
  title: string
  exited: boolean
  /** Set for a tab that runs a package.json script or a saved command (its output stays) instead of a Claude session. */
  run?: RunTarget
  /** Set for a session that was started for a pull request. */
  pr?: number
  /** A prepared prompt was put into this session and has probably not been sent yet. */
  draft?: boolean
}
export type Tab = ViewTab | ClaudeTab

/**
 * Identity of a viewer tab: opening the same file, PR or change again focuses the tab that has this key.
 * The same path in another comparison (other base or head) is a different change, so it gets its own tab.
 */
export function tabKey(sel: ViewSelection): string {
  switch (sel.kind) {
    case 'preview':
      return `file:${sel.path}`
    case 'pr':
      return `pr:${sel.number}`
    case 'pr-diff':
      return `pr:${sel.number}:${sel.path}`
    case 'git-diff':
      return `diff:${sel.source.base}:${sel.source.head}:${sel.source.path}`
  }
}

const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1)
const dirName = (path: string): string => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')

export function tabLabel(tab: Tab): string {
  if (tab.kind === 'claude') return tab.title
  const sel = tab.sel
  switch (sel.kind) {
    case 'preview':
      return baseName(sel.path)
    case 'pr':
      return tab.title ? `#${sel.number} ${tab.title}` : `PR #${sel.number}`
    case 'pr-diff':
      return `${baseName(sel.path)} (#${sel.number})`
    case 'git-diff':
      return baseName(sel.source.path)
  }
}

export function tabTooltip(tab: Tab): string {
  if (tab.kind === 'claude') return tab.exited ? `${tab.title}: ${tab.run ? 'this command has finished' : 'this session has ended'}` : tab.title
  const sel = tab.sel
  switch (sel.kind) {
    case 'preview':
      return sel.path
    case 'pr':
      return tab.title ? `Pull request #${sel.number}: ${tab.title}` : `Pull request #${sel.number}`
    case 'pr-diff':
      return `${sel.path}\nChange in pull request #${sel.number}`
    case 'git-diff':
      return `${sel.source.path}\nChange: ${sel.source.base} to ${sel.source.head}`
  }
}

export type TabIcon = 'file' | 'changes' | 'pr' | 'claude' | 'terminal'
export function tabIcon(tab: Tab): TabIcon {
  if (tab.kind === 'claude') return tab.run ? 'terminal' : 'claude'
  return tab.sel.kind === 'preview' ? 'file' : tab.sel.kind === 'pr' ? 'pr' : 'changes'
}

/**
 * The folder of a tab's file, for tabs whose label is also the label of another open tab (two README.md files),
 * so they can be told apart. Empty when the label is unique.
 */
export function tabHints(tabs: Tab[]): Record<string, string> {
  const byLabel = new Map<string, Tab[]>()
  for (const t of tabs) {
    const label = tabLabel(t)
    byLabel.set(label, [...(byLabel.get(label) ?? []), t])
  }
  const out: Record<string, string> = {}
  for (const group of byLabel.values()) {
    if (group.length < 2) continue
    for (const t of group) {
      if (t.kind !== 'view' || t.sel.kind === 'pr') continue
      const path = t.sel.kind === 'git-diff' ? t.sel.source.path : t.sel.path
      out[t.id] = dirName(path) || '.'
    }
  }
  return out
}

export type CloseScope = 'one' | 'others' | 'right' | 'all'

/** The ids that a close command on tab `id` closes, in strip order. */
export function closeTargets(tabs: Tab[], id: string, scope: CloseScope): string[] {
  const index = tabs.findIndex((t) => t.id === id)
  if (scope === 'all') return tabs.map((t) => t.id)
  if (index === -1) return []
  if (scope === 'one') return [id]
  if (scope === 'others') return tabs.filter((t) => t.id !== id).map((t) => t.id)
  return tabs.slice(index + 1).map((t) => t.id)
}

/** Move tab `id` so it sits directly before (or after) tab `targetId`. Returns the same array when nothing moves. */
export function moveTab<T extends { id: string }>(tabs: T[], id: string, targetId: string, after: boolean): T[] {
  if (id === targetId) return tabs
  const moving = tabs.find((t) => t.id === id)
  if (!moving || !tabs.some((t) => t.id === targetId)) return tabs
  const rest = tabs.filter((t) => t.id !== id)
  const at = rest.findIndex((t) => t.id === targetId) + (after ? 1 : 0)
  rest.splice(at, 0, moving)
  return rest.every((t, i) => t === tabs[i]) ? tabs : rest
}

/** The tab `step` places further along the strip, wrapping around (Ctrl+Tab). */
export function neighbour(tabs: Tab[], activeId: string | null, step: 1 | -1): string | null {
  if (!tabs.length) return null
  const index = tabs.findIndex((t) => t.id === activeId)
  if (index === -1) return tabs[0].id
  return tabs[(index + step + tabs.length) % tabs.length].id
}

/** Most-recently-used order: `id` moves to the front. */
export function touch(mru: string[], id: string): string[] {
  return [id, ...mru.filter((x) => x !== id)]
}

/** After closing tabs: the tab used most recently that is still open, else the last one in the strip. */
export function fallbackActive(tabs: Tab[], mru: string[]): string | null {
  const open = new Set(tabs.map((t) => t.id))
  return mru.find((id) => open.has(id)) ?? tabs[tabs.length - 1]?.id ?? null
}

/**
 * The running session an "Ask Claude" prompt goes into: the first match in `preferred` (the tab in front, then the ones
 * used last), else the newest one. A prompt about pull request `pr` only matches a session started for that same one
 * that holds no unsent prompt (it would be pasted behind that text, so a /command would no longer run); any other prompt
 * matches every session. Undefined means a new session is needed.
 */
export function pickSession(tabs: ClaudeTab[], preferred: (string | null)[], pr?: number): ClaudeTab | undefined {
  const usable = tabs.filter((t) => !t.run && !t.exited && (pr === undefined || (t.pr === pr && !t.draft)))
  for (const id of preferred) {
    const match = usable.find((t) => t.id === id)
    if (match) return match
  }
  return usable[usable.length - 1]
}

/**
 * What typing `data` does to "the prompt holds unsent text": Enter, Ctrl+C and Esc clear it, printable input (typed or
 * pasted) sets it, anything else (arrows, other control keys, escape sequences) leaves it as it was (undefined).
 */
export function draftAfterInput(data: string): boolean | undefined {
  if (data === '\r' || data === '\x03' || data === '\x1b') return false
  const paste = /^\x1b\[200~([\s\S]*?)(?:\x1b\[201~)?$/.exec(data)
  if (paste) return paste[1] ? true : undefined
  if (data.startsWith('\x1b') || data < ' ') return undefined
  return true
}

/** Where an "Ask Claude" prompt goes: a running session, or the title and pull request of the new one to start. */
export type AskPlan = { session: ClaudeTab } | { session?: undefined; title?: string; pr?: number }

export function planAsk(tabs: ClaudeTab[], preferred: (string | null)[], opts: AskOptions = {}): AskPlan {
  const { pr, newSession } = opts
  const session = newSession ? undefined : pickSession(tabs, preferred, pr)
  if (session) return { session }
  return { title: newSession ?? (pr === undefined ? undefined : `PR #${pr}`), pr }
}

// --- Remembering the open tabs between runs ---

/** The viewer tabs of a workspace as they are stored. Claude sessions are not stored: they end with the window. */
export interface SavedTabs {
  tabs: { sel: ViewSelection; title?: string }[]
  /** Id of the tab that was in front, or null. */
  active: string | null
}

/** What to store: the viewer tabs in strip order, and the viewer tab that is in front (or was used last). */
export function snapshotTabs(tabs: Tab[], activeId: string | null, mru: string[]): SavedTabs {
  const views = tabs.filter((t): t is ViewTab => t.kind === 'view')
  const active = [activeId, ...mru].find((id) => views.some((t) => t.id === id)) ?? null
  return { tabs: views.map((t) => (t.title ? { sel: t.sel, title: t.title } : { sel: t.sel })), active }
}

const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0

/** A stored selection, checked field by field (stored data may be from an older version, or damaged). */
function parseSelection(v: unknown): ViewSelection | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  switch (o.kind) {
    case 'preview':
      return isStr(o.path) ? { kind: 'preview', path: o.path } : null
    case 'pr':
      return Number.isInteger(o.number) ? { kind: 'pr', number: o.number as number } : null
    case 'pr-diff':
      return Number.isInteger(o.number) && isStr(o.path) ? { kind: 'pr-diff', number: o.number as number, path: o.path, title: o.path } : null
    case 'git-diff': {
      const s = o.source as Record<string, unknown> | null
      if (!s || typeof s !== 'object' || !isStr(s.base) || !isStr(s.head) || !isStr(s.path) || !isStr(s.status)) return null
      const source = { base: s.base, head: s.head, path: s.path, status: s.status } as GitSource
      if (isStr(s.oldPath)) source.oldPath = s.oldPath
      return { kind: 'git-diff', title: s.path, source }
    }
    default:
      return null
  }
}

/** Turn stored text back into tabs. Anything that cannot be read is skipped; duplicates collapse into one tab. */
export function restoreTabs(json: string | null): { tabs: ViewTab[]; active: string | null } {
  const tabs: ViewTab[] = []
  let active: string | null = null
  try {
    const data = JSON.parse(json ?? 'null') as { tabs?: unknown; active?: unknown } | null
    for (const entry of Array.isArray(data?.tabs) ? data.tabs : []) {
      const sel = parseSelection((entry as { sel?: unknown } | null)?.sel)
      if (!sel || tabs.some((t) => t.id === tabKey(sel))) continue
      const title = (entry as { title?: unknown }).title
      tabs.push(isStr(title) ? { kind: 'view', id: tabKey(sel), sel, title } : { kind: 'view', id: tabKey(sel), sel })
    }
    if (tabs.some((t) => t.id === data?.active)) active = data!.active as string
  } catch {
    // damaged data: start without tabs
  }
  return { tabs, active: active ?? tabs[tabs.length - 1]?.id ?? null }
}
