import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'

const NOT_FOUND = 'VS Code Insiders was not found. Install it, or add `code-insiders` to PATH.'

/**
 * Finds a way to start VS Code Insiders. On Windows `code-insiders` is a `.cmd` shim; Node will not run those
 * without a shell, so prefer the real `Code - Insiders.exe` that sits next to the shim's `bin` folder.
 */
function findVsCode(): string {
  if (process.platform !== 'win32') return 'code-insiders'

  const exeName = 'Code - Insiders.exe'
  const exes: string[] = []
  const dirs = (process.env.PATH ?? process.env.Path ?? '').split(delimiter).filter(Boolean)
  for (const dir of dirs) {
    if (existsSync(join(dir, 'code-insiders.cmd'))) exes.push(join(dirname(dir), exeName))
  }
  if (process.env.LOCALAPPDATA) exes.push(join(process.env.LOCALAPPDATA, 'Programs', 'Microsoft VS Code Insiders', exeName))
  if (process.env.ProgramFiles) exes.push(join(process.env.ProgramFiles, 'Microsoft VS Code Insiders', exeName))

  const exe = exes.find((p) => existsSync(p))
  if (!exe) throw new Error(NOT_FOUND)
  return exe
}

/** Open a folder in VS Code Insiders (a new window, or the existing one if it already has that folder open). */
export function openInVsCode(folder: string): Promise<void> {
  const file = findVsCode()
  return new Promise((resolve, reject) => {
    const child = spawn(file, [folder], { detached: true, stdio: 'ignore' })
    child.once('error', (e: NodeJS.ErrnoException) => reject(new Error(e.code === 'ENOENT' ? NOT_FOUND : e.message)))
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}
