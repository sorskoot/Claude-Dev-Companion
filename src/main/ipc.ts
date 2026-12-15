import { app, BrowserWindow, clipboard, ClipboardItem, dialog, ipcMain, shell, type IpcMainInvokeEvent } from 'electron'
import { promises as fsp, watch } from 'node:fs'
import { spawn } from 'node-pty'
import { runCleanup, scanCleanup, type CleanupDeps } from './cleanup'
import { claudeCommand, claudeEnv, resolveCommand, shellCommand } from './command'
import { addCommand, listCommands, removeCommand } from './commands'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { API_METHODS, type Api, type Health } from '../shared/api'
import { run } from './cli'
import * as gitSvc from './git'
import * as ghSvc from './gh'
import { approvePr, mergePr } from './prWrite'
import { checkoutPrInVsCode } from './prCheckout'
import { analyzeRisk, cachedRisk } from './prRisk'
import { cachedPicture, drawPicture } from './prPicture'
import { createFeedbackIssue } from './feedback'
import { readScripts, scriptCommand } from './scripts'
import { skillsAddDir } from './skills'
import { fileToReveal, listDocFiles, readTextFile } from './files'
import { safeJoin } from './paths'
import { createWindow, openExternalSafe, openWorkspace, openWorkspacePaths, recentWorkspaces, stateFor, switchWorkspace, type WindowState } from './windows'

type Ctx = { event: IpcMainInvokeEvent; state: WindowState }

type Handlers = { [K in keyof Api]: (ctx: Ctx, ...args: Parameters<Api[K]>) => ReturnType<Api[K]> }

function root(ctx: Ctx): string {
  if (!ctx.state.workspace) throw new Error('No workspace open')
  return ctx.state.workspace.path
}

function gitRoot(ctx: Ctx): string {
  const ws = ctx.state.workspace
  if (!ws) throw new Error('No workspace open')
  if (!ws.isGit) throw new Error('This folder is not a git repository')
  return ws.path
}

async function version(cmd: 'git' | 'gh'): Promise<string | null> {
  try {
    const { stdout } = await run(cmd, ['--version'], { timeoutMs: 10_000 })
    return stdout.split('\n')[0].trim()
  } catch {
    return null
  }
}

/** What saveExport may write, by extension. */
const EXPORT_TYPES: Record<string, string> = { svg: 'SVG image', png: 'PNG image', html: 'HTML page' }
const MAX_EXPORT_CHARS = 40 * 1024 * 1024

/** Where `.claude/skills` is looked for: next to the .exe when installed, the project folder in dev. CDC_SKILLS_DIR overrides it. */
const appSkillsBase = (): string => process.env.CDC_SKILLS_DIR?.trim() || (app.isPackaged ? dirname(process.execPath) : app.getAppPath())

const cleanupDeps: CleanupDeps = { openPaths: openWorkspacePaths }

const commandsFile = (): string => join(app.getPath('userData'), 'commands.json')

const handlers: Handlers = {
  async health(ctx): Promise<Health> {
    const [git, gh] = await Promise.all([version('git'), version('gh')])
    let ghAuth = false
    let ghUser: string | null = null
    if (gh) {
      const r = await ghSvc.ghUser(ctx.state.workspace?.path ?? process.cwd())
      ghAuth = r.ok
      ghUser = r.user
    }
    return { git, gh, ghAuth, ghUser }
  },
  workspaceInfo: async (ctx) => ctx.state.workspace,
  recentWorkspaces: async () => recentWorkspaces(),
  async pickFolder(ctx) {
    const r = await dialog.showOpenDialog(ctx.state.win, { properties: ['openDirectory'] })
    return r.canceled ? null : r.filePaths[0]
  },
  openWorkspace: async (ctx, path) => openWorkspace(ctx.state, path),
  async newWindow() {
    await createWindow(null)
  },
  async openExternal(_ctx, url) {
    openExternalSafe(url)
  },
  async openPath(ctx, rel) {
    const err = await shell.openPath(safeJoin(root(ctx), rel))
    if (err) throw new Error(err)
  },
  async revealFile(ctx, rel) {
    shell.showItemInFolder(await fileToReveal(root(ctx), rel))
  },

  gitStatus: async (ctx) => gitSvc.status(gitRoot(ctx)),
  gitBranches: async (ctx) => gitSvc.branches(gitRoot(ctx)),
  gitCheckout: async (ctx, name) => gitSvc.checkout(gitRoot(ctx), name),
  gitFetch: async (ctx) => gitSvc.fetch(gitRoot(ctx)),
  gitPull: async (ctx, name) => gitSvc.pull(gitRoot(ctx), name),
  gitDefaultBase: async (ctx) => gitSvc.defaultBase(gitRoot(ctx)),
  gitWorktrees: async (ctx) => gitSvc.worktrees(gitRoot(ctx)),
  gitCleanupScan: async (ctx) => scanCleanup(gitRoot(ctx), cleanupDeps),
  gitCleanupRun: async (ctx, choices) => runCleanup(gitRoot(ctx), choices, cleanupDeps),
  async switchWorkspace(ctx, path) {
    // Only another worktree of this very repository is a valid target.
    const known = await gitSvc.worktrees(gitRoot(ctx))
    const target = resolve(path).toLowerCase()
    if (!known.some((w) => resolve(w.path).toLowerCase() === target)) throw new Error('Not a worktree of this repository')
    return switchWorkspace(ctx.state, path)
  },
  gitLog: async (ctx, ref, skip, count) => gitSvc.log(gitRoot(ctx), ref, skip, count),
  gitCommitFiles: async (ctx, hash) => gitSvc.commitFiles(gitRoot(ctx), hash),
  gitCompare: async (ctx, base, head, threeDot) => gitSvc.compare(gitRoot(ctx), base, head, threeDot),
  gitFileSides: async (ctx, src) => gitSvc.fileSides(gitRoot(ctx), src),
  gitFileBlobs: async (ctx, src) => gitSvc.fileBlobs(gitRoot(ctx), src),

  ghPrList: async (ctx) => ghSvc.prList(gitRoot(ctx)),
  async ghPrDetail(ctx, number) {
    ghSvc.forgetPrCache(gitRoot(ctx), number)
    return ghSvc.prDetail(gitRoot(ctx), number)
  },
  ghPrFileSides: async (ctx, number, path) => ghSvc.prFileSides(gitRoot(ctx), number, path),
  ghPrCommits: async (ctx, number) => ghSvc.prCommits(gitRoot(ctx), number),
  ghPrCommitFiles: async (ctx, number, sha) => ghSvc.prCommitFiles(gitRoot(ctx), number, sha),
  ghPrFileBlobs: async (ctx, number, path) => ghSvc.prFileBlobs(gitRoot(ctx), number, path),
  ghPrApprove: async (ctx, request) => approvePr(gitRoot(ctx), request),
  ghPrMerge: async (ctx, request) => mergePr(gitRoot(ctx), request),
  ghPrCheckoutInVsCode: async (ctx, number) => checkoutPrInVsCode(gitRoot(ctx), number),
  ghPrRiskCached: async (ctx, number) => cachedRisk(gitRoot(ctx), number),
  ghPrRiskAnalyze: async (ctx, number) => analyzeRisk(gitRoot(ctx), number),
  ghPrPictureCached: async (ctx, number) => cachedPicture(gitRoot(ctx), number),
  ghPrPictureDraw: async (ctx, number) => drawPicture(gitRoot(ctx), number),

  // Exports of a PR picture. The only file the app writes outside its own data folder, and only where the save dialog says.
  async saveExport(ctx, suggestedName, content, encoding) {
    const ext = extname(suggestedName).slice(1).toLowerCase()
    if (!(ext in EXPORT_TYPES)) throw new Error(`Cannot export a .${ext} file`)
    if (encoding !== 'utf8' && encoding !== 'base64') throw new Error('Invalid encoding')
    if (typeof content !== 'string' || content.length > MAX_EXPORT_CHARS) throw new Error('Export is too large')
    const r = await dialog.showSaveDialog(ctx.state.win, {
      defaultPath: basename(suggestedName).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_'),
      filters: [{ name: EXPORT_TYPES[ext], extensions: [ext] }]
    })
    if (r.canceled || !r.filePath) return null
    // The dialog lets the name be typed freely: keep the type that was asked for.
    const path = extname(r.filePath).toLowerCase() === `.${ext}` ? r.filePath : `${r.filePath}.${ext}`
    await fsp.writeFile(path, encoding === 'base64' ? Buffer.from(content, 'base64') : content, encoding === 'base64' ? undefined : 'utf8')
    return path
  },
  createFeedbackIssue: async (_ctx, kind, title, description) => createFeedbackIssue(kind, title, description),
  async copyImage(_ctx, pngBase64) {
    if (typeof pngBase64 !== 'string' || pngBase64.length > MAX_EXPORT_CHARS) throw new Error('Image is too large')
    const png = Buffer.from(pngBase64, 'base64')
    // Every PNG starts with these eight bytes.
    if (!png.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) throw new Error('Not a PNG image')
    await clipboard.write([new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) })])
  },

  listScripts: async (ctx) => readScripts(root(ctx)),
  listCommands: async (ctx) => listCommands(commandsFile(), root(ctx)),
  saveCommand: async (ctx, name, command) => addCommand(commandsFile(), root(ctx), name, command),
  deleteCommand: async (ctx, id) => removeCommand(commandsFile(), root(ctx), String(id)),
  async termStart(ctx, id, cols, rows, run) {
    const ws = ctx.state.workspace
    if (!ws) throw new Error('No workspace open')
    if (!/^[0-9a-f-]{36}$/i.test(id) || ctx.state.terms.has(id)) throw new Error('Invalid terminal id')
    const env = claudeEnv()
    let file: string
    let args: string | string[]
    if (!run) {
      // CDC_CLAUDE_CMD lets tests/dev swap the command (default: the claude CLI on PATH, on Sonnet).
      const { cmd, args: cmdArgs } = claudeCommand(process.env.CDC_CLAUDE_CMD, skillsAddDir(appSkillsBase()))
      ;({ file, args } = resolveCommand(cmd, cmdArgs, env))
    } else if (run.kind === 'script') {
      // A package.json script: only a name that is really in this workspace's package.json is run.
      const info = await readScripts(ws.path)
      if (!info.scripts.some((s) => s.name === run.name)) throw new Error(`There is no script '${String(run.name)}' in package.json`)
      const { cmd, args: cmdArgs } = scriptCommand(info.manager, run.name)
      ;({ file, args } = resolveCommand(cmd, cmdArgs, env))
    } else {
      // A saved command: looked up by id, so the renderer can only start what this workspace has saved.
      const saved = (await listCommands(commandsFile(), ws.path)).find((c) => c.id === run.id)
      if (!saved) throw new Error('This command is no longer saved')
      ;({ file, args } = shellCommand(saved.command))
    }
    const pty = spawn(file, args, {
      name: 'xterm-256color',
      cols: Math.min(500, Math.max(20, Math.floor(cols))),
      rows: Math.min(200, Math.max(5, Math.floor(rows))),
      cwd: ws.path,
      env
    })
    const sender = ctx.event.sender
    ctx.state.terms.set(id, pty)
    pty.onData((d) => !sender.isDestroyed() && sender.send('term-data', id, d))
    pty.onExit(({ exitCode }) => {
      ctx.state.terms.delete(id)
      if (!sender.isDestroyed()) sender.send('term-exit', id, exitCode)
    })
  },
  async termWrite(ctx, id, data) {
    ctx.state.terms.get(id)?.write(data)
  },
  async termResize(ctx, id, cols, rows) {
    ctx.state.terms.get(id)?.resize(Math.max(2, Math.floor(cols)), Math.max(1, Math.floor(rows)))
  },
  async termKill(ctx, id) {
    ctx.state.terms.get(id)?.kill()
    ctx.state.terms.delete(id)
  },

  listFiles: async (ctx) => listDocFiles(root(ctx), ctx.state.workspace!.isGit),
  readFile: async (ctx, rel) => readTextFile(root(ctx), rel),
  // One watcher per document that is open in a preview tab; the renderer sends the full list whenever it changes.
  async watchFiles(ctx, rels) {
    const watchers = ctx.state.watchers
    const wanted = new Set(rels)
    for (const [rel, w] of watchers) {
      if (wanted.has(rel)) continue
      w.close()
      watchers.delete(rel)
    }
    for (const rel of wanted) {
      if (watchers.has(rel)) continue
      const abs = safeJoin(root(ctx), rel)
      const name = basename(abs)
      let timer: NodeJS.Timeout | undefined
      try {
        // Watch the folder (not the file) so editors that replace the file on save keep working.
        const w = watch(dirname(abs), { persistent: false }, (_ev, changed) => {
          if (changed !== name) return
          clearTimeout(timer)
          timer = setTimeout(() => {
            if (!ctx.event.sender.isDestroyed()) ctx.event.sender.send('file-changed', rel)
          }, 150)
        })
        // A folder that disappears must not take the app down: just stop watching that document.
        w.on('error', () => {
          w.close()
          if (watchers.get(rel) === w) watchers.delete(rel)
        })
        watchers.set(rel, w)
      } catch {
        // The folder is gone (deleted file, switched branch): the tab stays open without live reload.
      }
    }
  }
}

export function registerIpc(): void {
  for (const name of API_METHODS) {
    ipcMain.handle(`api:${name}`, (event, ...args) => {
      // Only the app's own top frame may call; a previewed HTML page must never reach this.
      if (event.senderFrame !== event.sender.mainFrame) throw new Error('Forbidden')
      const state = stateFor(event.sender)
      const handler = handlers[name] as (ctx: Ctx, ...a: unknown[]) => Promise<unknown>
      return handler({ event, state }, ...args)
    })
  }
}

export function focusedWindowState(): WindowState | null {
  const win = BrowserWindow.getFocusedWindow()
  return win ? stateFor(win.webContents) : null
}
