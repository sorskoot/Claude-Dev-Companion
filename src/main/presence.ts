// Every launch of the app is its own process, so one process only knows its own windows. Each writes the folders it has
// open to `<dir>/<pid>.json`, so the clean-up never removes a worktree that another running app window shows.

import { mkdirSync, promises as fs, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** Synchronous on purpose: it must be on disk before the next step, also while the app is quitting. */
export function publishOpen(dir: string, pid: number, paths: string[]): void {
  const file = join(dir, `${pid}.json`)
  if (!paths.length) return rmSync(file, { force: true })
  mkdirSync(dir, { recursive: true })
  // Written aside and renamed, so that another process never reads half a file.
  writeFileSync(`${file}.tmp`, JSON.stringify(paths), 'utf8')
  renameSync(`${file}.tmp`, file)
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    // EPERM: it exists but belongs to someone else.
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** The folders that other running processes of the app have open. Files left by ended processes are removed. */
export async function otherOpenPaths(dir: string, ownPid: number, alive: (pid: number) => boolean = isRunning): Promise<string[]> {
  const names = await fs.readdir(dir).catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') return [] as string[]
    throw e
  })
  const paths: string[] = []
  for (const name of names) {
    const pid = Number(/^(\d+)\.json$/.exec(name)?.[1])
    if (!pid || pid === ownPid) continue
    if (!alive(pid)) {
      await fs.rm(join(dir, name), { force: true })
      continue
    }
    const file = join(dir, name)
    let list: unknown
    try {
      list = JSON.parse(await fs.readFile(file, 'utf8'))
    } catch (e) {
      // Gone since the folder was listed: that process closed its last window.
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') continue
      // Anything else must not pass for "nothing open": a worktree in use could be removed.
      throw new Error(`Cannot tell which folders another app window has open (${file}): ${(e as Error).message}`)
    }
    if (Array.isArray(list)) paths.push(...list.filter((p): p is string => typeof p === 'string'))
  }
  return paths
}
