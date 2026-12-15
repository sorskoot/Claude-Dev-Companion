import { createHash, randomUUID } from 'node:crypto'
import { closeSync, mkdirSync, openSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { gh } from './cli'
import { assertNumber } from './gh'
import { openInVsCode } from './vscode'

const busy = new Set<string>()

function workspaceKey(cwd: string): string {
  let canonical: string
  try {
    canonical = realpathSync.native(cwd)
  } catch {
    canonical = resolve(cwd)
  }
  if (process.platform === 'win32') canonical = canonical.toLowerCase()
  return createHash('sha256').update(canonical).digest('hex')
}

function isProcessRunning(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export function acquireWorkspaceLock(cwd: string): () => void {
  const key = workspaceKey(cwd)
  const dir = join(tmpdir(), 'claude-dev-companion', 'pr-checkout-locks')
  const file = join(dir, `${key}.lock`)
  mkdirSync(dir, { recursive: true })

  const token = randomUUID()
  const owner = JSON.stringify({ pid: process.pid, token })
  try {
    const fd = openSync(file, 'wx')
    try {
      writeFileSync(fd, owner, 'utf8')
    } catch (e) {
      closeSync(fd)
      unlinkSync(file)
      throw e
    }
    closeSync(fd)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e

    let current: { pid?: number }
    try {
      current = JSON.parse(readFileSync(file, 'utf8')) as { pid?: number }
    } catch (readError) {
      if ((readError as NodeJS.ErrnoException).code === 'ENOENT') {
        return acquireWorkspaceLock(cwd)
      }
      // A lock may be observed while its owner is still writing it; fail closed.
      throw new Error('Another pull request checkout is still running in this workspace.')
    }
    if (typeof current.pid === 'number' && isProcessRunning(current.pid)) {
      throw new Error('Another pull request checkout is still running in this workspace.')
    }
    try {
      unlinkSync(file)
    } catch (unlinkError) {
      if ((unlinkError as NodeJS.ErrnoException).code !== 'ENOENT') throw unlinkError
    }
    return acquireWorkspaceLock(cwd)
  }

  return () => {
    try {
      const current = JSON.parse(readFileSync(file, 'utf8')) as { token?: string }
      if (current.token === token) unlinkSync(file)
    } catch {
      // The lock was already removed.
    }
  }
}

export async function checkoutPrInVsCode(cwd: string, number: number): Promise<void> {
  assertNumber(number)
  const key = workspaceKey(cwd)
  if (busy.has(key)) throw new Error('Another pull request checkout is still running in this workspace.')
  busy.add(key)
  let release: (() => void) | undefined
  try {
    release = acquireWorkspaceLock(cwd)
    try {
      await gh(cwd, ['pr', 'checkout', String(number)], { timeoutMs: 120_000 })
    } catch (e) {
      throw new Error(`Could not check out PR #${number}. Check the current branch before retrying.\n${e instanceof Error ? e.message : String(e)}`)
    }
    try {
      await openInVsCode(cwd)
    } catch (e) {
      throw new Error(`PR #${number} was checked out, but VS Code Insiders could not be opened.\n${e instanceof Error ? e.message : String(e)}`)
    }
  } finally {
    release?.()
    busy.delete(key)
  }
}
