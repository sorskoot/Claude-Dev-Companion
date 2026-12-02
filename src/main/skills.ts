import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

// App skills: a normal Claude Code `.claude/skills/<name>/SKILL.md` structure that lives next to the app
// (next to the .exe when installed, in the project folder in dev). Claude sessions started by the app get that
// folder through `--add-dir`, which makes Claude Code load its `.claude/skills`. The skills are therefore
// available in the app's sessions only, not in every Claude session of the user, and not added to any repository.

const isDir = (p: string): boolean => {
  try {
    return statSync(p).isDirectory()
  } catch {
    return false
  }
}

const isFile = (p: string): boolean => {
  try {
    return statSync(p).isFile()
  } catch {
    return false
  }
}

/** Names of the skills (sub folders with a SKILL.md) under `<base>/.claude/skills`. */
export function listAppSkills(base: string): string[] {
  const dir = join(base, '.claude', 'skills')
  try {
    return readdirSync(dir)
      .filter((n) => isDir(join(dir, n)) && isFile(join(dir, n, 'SKILL.md')))
      .sort()
  } catch {
    return []
  }
}

/** The folder to pass to `--add-dir`: `base` itself when it holds at least one skill, otherwise null. */
export function skillsAddDir(base: string): string | null {
  return listAppSkills(base).length ? base : null
}
