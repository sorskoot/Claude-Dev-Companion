import { app, BrowserWindow, shell, type WebContents } from 'electron'
import { randomBytes } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { existsSync } from 'node:fs'
import type { FSWatcher } from 'node:fs'
import type { IPty } from 'node-pty'
import { toplevel } from './git'
import { otherOpenPaths, publishOpen } from './presence'
import type { WorkspaceInfo } from '../shared/api'
import { windowTitle } from '../shared/title'

export interface WindowState {
  win: BrowserWindow
  workspace: WorkspaceInfo | null
  /** Watchers for the documents open in preview tabs, keyed by workspace-relative path. */
  watchers: Map<string, FSWatcher>
  /** Running Claude terminal sessions of this window. */
  terms: Map<string, IPty>
}

/** One entry per window (keyed by webContents id). Workspace state lives here, never in the renderer. */
const states = new Map<number, WindowState>()
const tokens = new Map<string, string>()

export function stateFor(sender: WebContents): WindowState {
  const s = states.get(sender.id)
  if (!s) throw new Error('Unknown window')
  return s
}

export function rootForToken(token: string): string | undefined {
  return tokens.get(token)
}

const norm = (p: string) => resolve(p).replace(/\\/g, '/').toLowerCase()

async function resolveWorkspace(input: string): Promise<WorkspaceInfo> {
  const abs = resolve(input)
  const stat = await fs.stat(abs).catch(() => null)
  if (!stat?.isDirectory()) throw new Error(`Not a folder: ${input}`)
  const top = await toplevel(abs)
  const path = top ? resolve(top) : abs
  const existing = [...tokens.entries()].find(([, p]) => norm(p) === norm(path))
  const token = existing?.[0] ?? randomBytes(8).toString('hex')
  tokens.set(token, path)
  return { path, name: basename(path), isGit: top !== null, token }
}

// ---- what is open, also in other processes of the app ----
const presenceDir = () => join(app.getPath('userData'), 'open-windows')
const ownPaths = (): string[] => [...states.values()].flatMap((s) => (s.workspace ? [s.workspace.path] : []))

/** Call after every change of what a window shows. */
function publishWorkspaces(): void {
  try {
    publishOpen(presenceDir(), process.pid, ownPaths())
  } catch (e) {
    console.error('Could not record the open folders', e)
  }
}

/** Every folder that is open in a window of any running copy of the app. */
export async function openWorkspacePaths(): Promise<string[]> {
  return [...ownPaths(), ...(await otherOpenPaths(presenceDir(), process.pid))]
}

// ---- recent workspaces ----
const recentFile = () => join(app.getPath('userData'), 'recent.json')

export async function recentWorkspaces(): Promise<string[]> {
  try {
    const list = JSON.parse(await fs.readFile(recentFile(), 'utf8')) as string[]
    return list.filter((p) => typeof p === 'string')
  } catch {
    return []
  }
}

async function remember(path: string): Promise<void> {
  const list = (await recentWorkspaces()).filter((p) => norm(p) !== norm(path))
  list.unshift(path)
  await fs.writeFile(recentFile(), JSON.stringify(list.slice(0, 15)), 'utf8').catch(() => undefined)
}

// ---- windows ----
function loadRenderer(win: BrowserWindow): void {
  const dev = process.env['ELECTRON_RENDERER_URL']
  if (dev) void win.loadURL(dev)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
}

// build/icon.ico is generated from assets/icon.svg (npm run icons).
const iconPath = join(__dirname, '../../build/icon.ico')

export async function createWindow(workspacePath?: string | null): Promise<BrowserWindow> {
  let workspace: WorkspaceInfo | null = null
  if (workspacePath) {
    workspace = await resolveWorkspace(workspacePath)
    const open = findWindow(workspace.path)
    if (open) {
      focus(open)
      return open
    }
    await remember(workspace.path)
  }

  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 800,
    minHeight: 500,
    show: false,
    icon: existsSync(iconPath) ? iconPath : undefined,
    title: windowTitle(workspace?.name),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  const id = win.webContents.id
  states.set(id, { win, workspace, watchers: new Map(), terms: new Map() })
  publishWorkspaces()
  win.on('closed', () => {
    const st = states.get(id)
    st?.watchers.forEach((w) => w.close())
    st?.terms.forEach((t) => t.kill())
    st?.terms.clear()
    states.delete(id)
    publishWorkspaces()
  })
  win.once('ready-to-show', () => {
    win.show()
    // Windows' focus-stealing prevention can leave a window started from a terminal behind other apps.
    win.setAlwaysOnTop(true)
    win.focus()
    win.setAlwaysOnTop(false)
  })

  // Never let the app window navigate away or spawn windows: external links go to the default browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternalSafe(url)
    return { action: 'deny' }
  })
  // CSP does not reliably restrict a frame navigating itself. Only the trusted app frame may initiate
  // subframe navigation; otherwise even a sandboxed preview could send data in a navigation URL.
  win.webContents.on('will-frame-navigate', (event) => {
    if (!event.isMainFrame && event.initiator !== win.webContents.mainFrame) event.preventDefault()
  })
  win.webContents.on('will-navigate', (event, url) => {
    const dev = process.env['ELECTRON_RENDERER_URL']
    if (dev && url.startsWith(dev)) return
    event.preventDefault()
    openExternalSafe(url)
  })

  loadRenderer(win)
  return win
}

export function openExternalSafe(url: string): void {
  try {
    const u = new URL(url)
    if (u.protocol === 'https:' || u.protocol === 'http:') void shell.openExternal(u.toString())
  } catch {
    // ignore malformed URLs
  }
}

function findWindow(path: string): BrowserWindow | undefined {
  for (const s of states.values()) if (s.workspace && norm(s.workspace.path) === norm(path)) return s.win
  return undefined
}

function focus(win: BrowserWindow): void {
  if (win.isMinimized()) win.restore()
  win.focus()
}

/** Open a folder: in this window when it has none yet, else in its own window (focus it if already open). */
export async function openWorkspace(from: WindowState | null, path: string): Promise<void> {
  const workspace = await resolveWorkspace(path)
  const open = findWindow(workspace.path)
  if (open) return focus(open)
  if (from && !from.workspace) {
    from.workspace = workspace
    publishWorkspaces()
    await remember(workspace.path)
    from.win.setTitle(windowTitle(workspace.name))
    from.win.webContents.reload()
    return
  }
  await createWindow(workspace.path)
}

/** Change this window to another folder (a worktree): its sessions end, the page reloads on the new workspace. */
export async function switchWorkspace(state: WindowState, path: string): Promise<'switched' | 'focused'> {
  const workspace = await resolveWorkspace(path)
  const open = findWindow(workspace.path)
  if (open && open !== state.win) {
    focus(open)
    return 'focused'
  }
  if (open === state.win) return 'switched'
  state.watchers.forEach((w) => w.close())
  state.watchers.clear()
  state.terms.forEach((t) => t.kill())
  state.terms.clear()
  state.workspace = workspace
  publishWorkspaces()
  await remember(workspace.path)
  state.win.setTitle(windowTitle(workspace.name))
  state.win.webContents.reload()
  return 'switched'
}

export function allWindows(): WindowState[] {
  return [...states.values()]
}
