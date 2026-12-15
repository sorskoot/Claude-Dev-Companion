import { promises as fs } from 'node:fs'
import { join, sep } from 'node:path'
import { listTrackedAndUntracked } from './git'
import { isInside, safeJoin } from './paths'
import { LISTED_EXT as DOC_EXT } from '../shared/fileKinds'
const SKIP_DIRS = new Set(['node_modules', '.git', 'out', 'dist', 'bin', 'obj'])

/** Documents (Markdown, HTML) and images in the workspace (respects .gitignore inside a repo). */
export async function listDocFiles(root: string, isGit: boolean): Promise<string[]> {
  let all: string[]
  if (isGit) {
    all = (await listTrackedAndUntracked(root)).filter((p) => DOC_EXT.test(p))
  } else {
    all = []
    await walk(root, '', 0, all)
  }
  const existing: string[] = []
  for (const p of all) {
    try {
      await fs.access(join(root, p))
      existing.push(p.split(sep).join('/'))
    } catch {
      // listed by git but deleted on disk
    }
  }
  return existing.sort((a, b) => a.localeCompare(b))
}

async function walk(root: string, rel: string, depth: number, out: string[]): Promise<void> {
  if (depth > 8 || out.length > 5000) return
  const entries = await fs.readdir(join(root, rel), { withFileTypes: true }).catch(() => [])
  for (const e of entries) {
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) await walk(root, rel ? `${rel}/${e.name}` : e.name, depth + 1, out)
    } else if (DOC_EXT.test(e.name)) {
      out.push(rel ? `${rel}/${e.name}` : e.name)
    }
  }
}

export async function readTextFile(root: string, rel: string): Promise<string> {
  const abs = safeJoin(root, rel)
  const stat = await fs.stat(abs)
  if (stat.size > 5 * 1024 * 1024) throw new Error('File is too large to show')
  return fs.readFile(abs, 'utf8')
}

/** Resolve an existing workspace file, including its symlinks, before revealing it. */
export async function fileToReveal(root: string, rel: string): Promise<string> {
  const abs = safeJoin(root, rel)
  let real: string
  let realRoot: string
  try {
    ;[realRoot, real] = await Promise.all([fs.realpath(root), fs.realpath(abs)])
  } catch (e) {
    if (e instanceof Error && 'code' in e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')) {
      throw new Error(`File is not available on disk: ${rel}`)
    }
    throw e
  }
  if (!isInside(realRoot, real)) throw new Error(`Path is outside the workspace: ${rel}`)
  if (!(await fs.stat(real)).isFile()) throw new Error(`Not a file: ${rel}`)
  return abs
}
