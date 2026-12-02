import { app, BrowserWindow, dialog, Menu } from 'electron'
import { statSync } from 'node:fs'
import { resolve } from 'node:path'
import { registerPrivilegedScheme, registerProtocol } from './protocol'
import { registerGhImageProtocol } from './ghImage'
import { registerIpc, focusedWindowState } from './ipc'
import { allWindows, createWindow, openExternalSafe, openWorkspace, switchWorkspace } from './windows'
import { FEEDBACK_REPO, type FeedbackKind } from '../shared/api'
import { openInVsCode } from './vscode'

// No single-instance lock on purpose: every launch is its own window, one workspace per window.
registerPrivilegedScheme()

function folderFromArgv(): string | null {
  // When started as `electron <appPath> [folder]` the app path is also in argv: never treat it as the workspace.
  const appPath = resolve(app.getAppPath()).toLowerCase()
  let found: string | null = null
  for (const a of process.argv.slice(1)) {
    if (a.startsWith('-')) continue
    try {
      const abs = resolve(a)
      if (abs.toLowerCase() !== appPath && statSync(abs).isDirectory()) found = abs
    } catch {
      // not a path
    }
  }
  return found
}

/** Ask the window in front to show its bug / idea dialog. */
function askFeedback(kind: FeedbackKind): void {
  const win = BrowserWindow.getFocusedWindow() ?? allWindows()[0]?.win
  win?.webContents.send('open-feedback', kind)
}

/** Ask the window in front to show its list of scripts and saved commands. */
function askScripts(): void {
  const win = BrowserWindow.getFocusedWindow() ?? allWindows()[0]?.win
  win?.webContents.send('open-scripts')
}

/** Ask the window in front to show what can be cleaned up. */
function askCleanup(): void {
  const win = BrowserWindow.getFocusedWindow() ?? allWindows()[0]?.win
  win?.webContents.send('open-cleanup')
}

function buildMenu(): void {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: 'File',
        submenu: [
          {
            label: 'Open Folder in New Window...',
            accelerator: 'Ctrl+O',
            click: async () => {
              const win = BrowserWindow.getFocusedWindow()
              const r = await (win
                ? dialog.showOpenDialog(win, { properties: ['openDirectory'] })
                : dialog.showOpenDialog({ properties: ['openDirectory'] }))
              if (!r.canceled) await openWorkspace(focusedWindowState(), r.filePaths[0]).catch(showError)
            }
          },
          {
            label: 'Open Folder in Current Window...',
            accelerator: 'Ctrl+Shift+O',
            click: async () => {
              // Capture the window now: focus can move while the dialogs are open.
              const win = BrowserWindow.getFocusedWindow()
              const state = focusedWindowState()
              const r = await (win
                ? dialog.showOpenDialog(win, { properties: ['openDirectory'] })
                : dialog.showOpenDialog({ properties: ['openDirectory'] }))
              if (r.canceled) return
              // Replaces the project of the window it was started from; without a window it opens a new one.
              if (!state) return void (await openWorkspace(null, r.filePaths[0]).catch(showError))
              if (!win || win.isDestroyed()) return
              const running = state.terms.size
              if (running > 0) {
                const c = await dialog.showMessageBox(win, {
                  type: 'warning',
                  buttons: ['Open Folder', 'Cancel'],
                  defaultId: 1,
                  cancelId: 1,
                  message: `Opening another folder ends the ${running} running Claude session${running === 1 ? '' : 's'} and commands in this window. Continue?`
                })
                if (c.response !== 0 || win.isDestroyed()) return
              }
              await switchWorkspace(state, r.filePaths[0]).catch(showError)
            }
          },
          { label: 'New Window', accelerator: 'Ctrl+Shift+N', click: () => void createWindow(null) },
          { type: 'separator' },
          {
            label: 'Open in VS Code Insiders',
            accelerator: 'Ctrl+Shift+E',
            click: () => {
              const ws = focusedWindowState()?.workspace
              if (!ws) return showError(new Error('Open a folder first, then it can be opened in VS Code Insiders.'))
              openInVsCode(ws.path).catch(showError)
            }
          },
          { type: 'separator' },
          // Ctrl+W closes a tab (handled in the window), so closing the window is Ctrl+Shift+W.
          { role: 'close', accelerator: 'Ctrl+Shift+W' },
          { role: 'quit' }
        ]
      },
      {
        label: 'View',
        submenu: [
          { role: 'reload' },
          { role: 'toggleDevTools' },
          { type: 'separator' },
          { role: 'resetZoom' },
          { role: 'zoomIn' },
          { role: 'zoomOut' },
          { role: 'togglefullscreen' }
        ]
      },
      {
        label: 'Git',
        submenu: [{ label: 'Clean Up Branches and Worktrees...', click: askCleanup }]
      },
      {
        label: 'Run',
        submenu: [{ label: 'Run Script or Command...', accelerator: 'Ctrl+Shift+R', click: askScripts }]
      },
      {
        label: 'Help',
        submenu: [
          { label: 'Report a Bug...', click: () => askFeedback('bug') },
          { label: 'Suggest an Idea...', click: () => askFeedback('idea') },
          { type: 'separator' },
          { label: 'View Issues on GitHub', click: () => openExternalSafe(`https://github.com/${FEEDBACK_REPO}/issues`) }
        ]
      }
    ])
  )
}

function showError(e: unknown): void {
  dialog.showErrorBox('Claude Dev Companion', e instanceof Error ? e.message : String(e))
}

app.whenReady().then(async () => {
  app.setAppUserModelId('com.claude-dev-companion') // taskbar grouping and icon
  registerProtocol()
  registerGhImageProtocol()
  registerIpc()
  buildMenu()
  await createWindow(folderFromArgv()).catch(showError)
  app.on('activate', () => {
    if (allWindows().length === 0) void createWindow(null)
  })
})

app.on('window-all-closed', () => app.quit())
