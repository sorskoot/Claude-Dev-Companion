import { isAbsolute, relative, resolve } from 'node:path'

export function isInside(root: string, abs: string): boolean {
  const r = relative(resolve(root), resolve(abs))
  return r === '' || (!r.startsWith('..') && !isAbsolute(r))
}

/** Resolves a workspace-relative path and refuses anything that escapes the workspace. */
export function safeJoin(root: string, rel: string): string {
  if (!rel || isAbsolute(rel) || rel.includes('\0')) throw new Error(`Invalid path: ${rel}`)
  const abs = resolve(root, rel)
  if (!isInside(root, abs)) throw new Error(`Path is outside the workspace: ${rel}`)
  return abs
}
