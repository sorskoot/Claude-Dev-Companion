import { promises as fs } from 'node:fs'
import { CliError, git, gitBytes } from './cli'
import { imageMime, isViewableBinary } from '../shared/fileKinds'
import { BRANCH_FORMAT, LOG_FORMAT, parseBranches, parseLog, parseNameStatus, parseStatus, parseWorktrees } from './parsers'
import { realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import { safeJoin } from './paths'
import { withWorkspaceCheckout } from './workspaceCheckout'
import {
  EMPTY_TREE,
  WORKTREE,
  type Branch,
  type Commit,
  type DiffFiles,
  type FileBlobs,
  type FileSides,
  type GitSource,
  type StatusResult,
  type Worktree
} from '../shared/api'

const MAX_FILE_BYTES = 5 * 1024 * 1024

/** Refs/revs come from the UI: refuse anything that could be read as a git option. */
function assertRev(rev: string): void {
  if (!rev || rev.startsWith('-') || /[\0\s]/.test(rev)) throw new Error(`Invalid revision: ${rev}`)
}

export async function toplevel(dir: string): Promise<string | null> {
  try {
    const { stdout } = await git(dir, ['rev-parse', '--show-toplevel'])
    return stdout.trim() || null
  } catch {
    return null
  }
}

export async function status(cwd: string): Promise<StatusResult> {
  const { stdout } = await git(cwd, ['status', '--porcelain=v2', '-z', '--branch', '--untracked-files=all'])
  return parseStatus(stdout)
}

export async function branches(cwd: string): Promise<Branch[]> {
  const { stdout } = await git(cwd, [
    'for-each-ref',
    `--format=${BRANCH_FORMAT}`,
    '--sort=-committerdate',
    'refs/heads',
    'refs/remotes'
  ])
  return parseBranches(stdout, cwd)
}

export async function checkout(cwd: string, name: string): Promise<void> {
  await withWorkspaceCheckout(cwd, async () => {
    const all = await branches(cwd)
    const target = all.find((b) => b.name === name)
    if (!target) throw new Error(`Unknown branch: ${name}`)
    if (target.isCurrent) return
    if (target.otherWorktree) throw new Error(`'${name}' is checked out in another worktree: ${target.otherWorktree}`)
    if (!target.isRemote) {
      await git(cwd, ['switch', name])
      return
    }
    const local = name.slice(name.indexOf('/') + 1)
    const existing = all.find((b) => !b.isRemote && b.name === local)
    if (existing) await git(cwd, ['switch', local])
    else await git(cwd, ['switch', '--track', name])
  })
}

export async function fetch(cwd: string): Promise<void> {
  await git(cwd, ['fetch', '--prune'], { timeoutMs: 120_000 })
}

/**
 * Bring a local branch up to date with its upstream, fast-forward only: no merge commits, no rebase,
 * and git refuses when the branch has diverged or local changes would be overwritten.
 */
export async function pull(cwd: string, name: string): Promise<void> {
  const target = (await branches(cwd)).find((b) => !b.isRemote && b.name === name)
  if (!target) throw new Error(`Unknown local branch: ${name}`)
  if (!target.upstream) throw new Error(`'${name}' has no upstream branch to pull from`)
  if (target.isCurrent) {
    await git(cwd, ['pull', '--ff-only'], { timeoutMs: 120_000 })
    return
  }
  if (target.otherWorktree) throw new Error(`'${name}' is checked out in another worktree: ${target.otherWorktree}`)
  // A branch that is not checked out is updated by fetching straight into it (without a '+', so only fast-forwards).
  const { stdout } = await git(cwd, [
    'for-each-ref',
    '--format=%(upstream:remotename)%1f%(upstream:remoteref)',
    `refs/heads/${name}`
  ])
  const [remote, remoteRef] = stdout.trim().split('\x1f')
  if (!remote || !remoteRef) throw new Error(`Cannot work out the upstream of '${name}'`)
  await git(cwd, ['fetch', remote, `${remoteRef}:refs/heads/${name}`], { timeoutMs: 120_000 })
}

export async function defaultBase(cwd: string): Promise<string | null> {
  try {
    const { stdout } = await git(cwd, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'])
    if (stdout.trim()) return stdout.trim()
  } catch {
    // fall through to guesses
  }
  const names = new Set((await branches(cwd)).map((b) => b.name))
  return ['origin/main', 'origin/master', 'main', 'master'].find((n) => names.has(n)) ?? null
}

export async function log(cwd: string, ref: string | null, skip: number, count: number): Promise<Commit[]> {
  const rev = ref ?? 'HEAD'
  assertRev(rev)
  try {
    const { stdout } = await git(cwd, [
      'log',
      `--format=${LOG_FORMAT}`,
      `--skip=${Math.max(0, Math.floor(skip))}`,
      `-n`,
      String(Math.min(500, Math.max(1, Math.floor(count)))),
      rev,
      '--'
    ])
    return parseLog(stdout)
  } catch (e) {
    // Empty repository (no commits yet).
    if (e instanceof CliError && /does not have any commits|unknown revision/.test(e.message)) return []
    throw e
  }
}

async function diffFiles(cwd: string, base: string, head: string): Promise<DiffFiles> {
  assertRev(base)
  assertRev(head)
  const { stdout } = await git(cwd, ['diff', '--name-status', '-z', '-M', base, head, '--'])
  return { base, head, files: parseNameStatus(stdout) }
}

export async function commitFiles(cwd: string, hash: string): Promise<DiffFiles> {
  assertRev(hash)
  let base = EMPTY_TREE
  try {
    const { stdout } = await git(cwd, ['rev-parse', '--verify', '--quiet', `${hash}^1`])
    base = stdout.trim() || EMPTY_TREE
  } catch {
    // root commit
  }
  return diffFiles(cwd, base, hash)
}

export async function compare(cwd: string, base: string, head: string, threeDot: boolean): Promise<DiffFiles> {
  assertRev(base)
  if (head === WORKTREE) return compareToWorktree(cwd, base, threeDot)
  assertRev(head)
  let from = base
  if (threeDot) {
    const { stdout } = await git(cwd, ['merge-base', base, head])
    from = stdout.trim() || base
  }
  return diffFiles(cwd, from, head)
}

/**
 * Everything that differs between `base` (or its merge base with HEAD) and the files on disk: commits on this branch
 * plus uncommitted and untracked work. This is the "what am I about to push / review" view.
 */
async function compareToWorktree(cwd: string, base: string, threeDot: boolean): Promise<DiffFiles> {
  let from = base
  if (threeDot) {
    const { stdout } = await git(cwd, ['merge-base', base, 'HEAD'])
    from = stdout.trim() || base
  }
  const tracked = parseNameStatus((await git(cwd, ['diff', '--name-status', '-z', '-M', from, '--'])).stdout)
  const known = new Set(tracked.map((f) => f.path))
  const untracked = (await git(cwd, ['ls-files', '-z', '--others', '--exclude-standard'])).stdout
    .split('\0')
    .filter((p) => p && !known.has(p))
    .slice(0, 2000)
    .map((path) => ({ path, status: '?' as const }))
  const files = [...tracked, ...untracked].sort((a, b) => a.path.localeCompare(b.path))
  return { base: from, head: WORKTREE, files }
}

/** All worktrees with their state; each folder is asked in parallel (a missing/locked one is reported, not fatal). */
export async function worktrees(cwd: string): Promise<Worktree[]> {
  const { stdout } = await git(cwd, ['worktree', 'list', '--porcelain', '-z'])
  const list = parseWorktrees(stdout)
  // Compare real paths: the same folder can be spelled with a short 8.3 name or different casing.
  const real = (p: string): string => {
    try {
      return realpathSync.native(p).toLowerCase()
    } catch {
      return resolve(p).toLowerCase()
    }
  }
  const same = (a: string, b: string) => real(a) === real(b)
  await Promise.all(
    list.map(async (w) => {
      w.path = resolve(w.path)
      w.isCurrent = same(w.path, cwd)
      if (w.prunable) return
      try {
        const s = parseStatus(
          (await git(w.path, ['status', '--porcelain=v2', '-z', '--branch', '--untracked-files=normal'], { timeoutMs: 15_000 })).stdout
        )
        w.changes = s.files.length
        w.upstream = s.upstream
        w.ahead = s.ahead
        w.behind = s.behind
      } catch {
        // folder gone or unreadable: leave the counts empty
      }
    })
  )
  return list
}

async function show(cwd: string, rev: string, path: string): Promise<string> {
  assertRev(rev)
  try {
    const { stdout } = await git(cwd, ['show', `${rev}:${path}`], { maxBuffer: MAX_FILE_BYTES })
    return stdout
  } catch (e) {
    if (e instanceof CliError && e.kind === 'too-large') throw new Error('File is too large to show')
    throw e
  }
}

export async function fileSides(cwd: string, src: GitSource): Promise<FileSides> {
  const missingOld = src.status === 'A' || src.status === '?' || src.base === EMPTY_TREE
  const missingNew = src.status === 'D'
  const original = missingOld ? '' : await show(cwd, src.base, src.oldPath ?? src.path)
  let modified = ''
  if (!missingNew) {
    if (src.head === WORKTREE) {
      const abs = safeJoin(cwd, src.path)
      const stat = await fs.stat(abs)
      if (stat.size > MAX_FILE_BYTES) throw new Error('File is too large to show')
      modified = (await fs.readFile(abs)).toString('utf8')
    } else {
      modified = await show(cwd, src.head, src.path)
    }
  }
  const binary = original.includes('\0') || modified.includes('\0')
  return binary ? { original: '', modified: '', binary: true } : { original, modified, binary: false }
}

const MAX_IMAGE_BYTES = 25 * 1024 * 1024

const dataUrl = (path: string, bytes: Buffer): string => `data:${imageMime(path) ?? 'application/octet-stream'};base64,${bytes.toString('base64')}`

async function showBytes(cwd: string, rev: string, path: string): Promise<Buffer> {
  assertRev(rev)
  try {
    return await gitBytes(cwd, ['show', `${rev}:${path}`], { maxBuffer: MAX_IMAGE_BYTES })
  } catch (e) {
    if (e instanceof CliError && e.kind === 'too-large') throw new Error('File is too large to show')
    throw e
  }
}

/** The old and new version of an image, as data: URLs (the old one from git, the new one from git or from disk). */
export async function fileBlobs(cwd: string, src: GitSource): Promise<FileBlobs> {
  if (!isViewableBinary(src.path)) throw new Error('Not an image or 3D model file')
  const missingOld = src.status === 'A' || src.status === '?' || src.base === EMPTY_TREE
  const missingNew = src.status === 'D'
  const oldPath = src.oldPath ?? src.path
  const original = missingOld ? null : dataUrl(oldPath, await showBytes(cwd, src.base, oldPath))
  let modified: string | null = null
  if (!missingNew) {
    if (src.head === WORKTREE) {
      const abs = safeJoin(cwd, src.path)
      const stat = await fs.stat(abs)
      if (stat.size > MAX_IMAGE_BYTES) throw new Error('File is too large to show')
      modified = dataUrl(src.path, await fs.readFile(abs))
    } else {
      modified = dataUrl(src.path, await showBytes(cwd, src.head, src.path))
    }
  }
  return { original, modified }
}

export async function listTrackedAndUntracked(cwd: string): Promise<string[]> {
  const { stdout } = await git(cwd, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'])
  return stdout.split('\0').filter(Boolean)
}
