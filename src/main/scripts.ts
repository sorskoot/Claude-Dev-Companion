import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import type { PackageManager, PackageScript, ScriptsInfo } from '../shared/api'

/**
 * Script names that are safe to hand to a package manager as one argument (and through cmd.exe on Windows):
 * no spaces, quotes or shell characters, and nothing that could read as an option.
 */
const SAFE_NAME = /^[A-Za-z0-9_][A-Za-z0-9_:.@/-]*$/

export const isSafeScriptName = (name: string): boolean => SAFE_NAME.test(name)

/** The scripts of a package.json, in file order. Anything that cannot be run safely is left out. */
export function parseScripts(json: string): { scripts: PackageScript[]; packageManager?: string } {
  let data: unknown
  try {
    data = JSON.parse(json)
  } catch {
    return { scripts: [] }
  }
  if (!data || typeof data !== 'object') return { scripts: [] }
  const pkg = data as { scripts?: unknown; packageManager?: unknown }
  const scripts: PackageScript[] = []
  if (pkg.scripts && typeof pkg.scripts === 'object') {
    for (const [name, command] of Object.entries(pkg.scripts)) {
      if (typeof command === 'string' && isSafeScriptName(name)) scripts.push({ name, command })
    }
  }
  return { scripts, packageManager: typeof pkg.packageManager === 'string' ? pkg.packageManager : undefined }
}

/** Which package manager the project uses: its "packageManager" field first, then the lock file, else npm. */
export function detectManager(packageManagerField: string | undefined, files: string[]): PackageManager {
  const declared = packageManagerField?.split('@')[0]
  if (declared === 'npm' || declared === 'pnpm' || declared === 'yarn' || declared === 'bun') return declared
  if (files.includes('pnpm-lock.yaml')) return 'pnpm'
  if (files.includes('yarn.lock')) return 'yarn'
  if (files.includes('bun.lock') || files.includes('bun.lockb')) return 'bun'
  return 'npm'
}

/** The command line that runs one script. */
export function scriptCommand(manager: PackageManager, name: string): { cmd: string; args: string[] } {
  return { cmd: manager, args: ['run', name] }
}

/** The scripts of the package.json in the workspace folder (none when there is no package.json). */
export async function readScripts(root: string): Promise<ScriptsInfo> {
  const text = await fs.readFile(join(root, 'package.json'), 'utf8').catch(() => null)
  if (text === null) return { manager: 'npm', scripts: [], hasPackageJson: false }
  const { scripts, packageManager } = parseScripts(text.replace(/^﻿/, ''))
  const files = await fs.readdir(root).catch(() => [] as string[])
  return { manager: detectManager(packageManager, files), scripts, hasPackageJson: true }
}
