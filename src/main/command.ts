import { existsSync, statSync } from 'node:fs'
import { delimiter, isAbsolute, join } from 'node:path'

export interface Resolved {
  file: string
  args: string[]
}

const isFile = (p: string): boolean => {
  try {
    return statSync(p).isFile()
  } catch {
    return false
  }
}

/**
 * node-pty on Windows needs a real executable path: it does not search PATH or PATHEXT itself.
 * `.cmd`/`.bat` shims (npm-installed CLIs) are run through cmd.exe.
 */
export function resolveCommand(file: string, args: string[], env: NodeJS.ProcessEnv = process.env): Resolved {
  if (process.platform !== 'win32') return { file, args }
  const wrap = (p: string): Resolved => (/\.(cmd|bat)$/i.test(p) ? { file: 'cmd.exe', args: ['/c', p, ...args] } : { file: p, args })
  if (isAbsolute(file) || /[\\/]/.test(file)) {
    if (isFile(file)) return wrap(file)
    throw new Error(`'${file}' was not found`)
  }
  const dirs = (env.PATH ?? env.Path ?? '').split(delimiter).filter(Boolean)
  const exts = ['.exe', '.cmd', '.bat']
  for (const dir of dirs) {
    for (const ext of /\.\w+$/.test(file) ? [''] : exts) {
      const candidate = join(dir, file + ext)
      if (existsSync(candidate) && isFile(candidate)) return wrap(candidate)
    }
  }
  throw new Error(`'${file}' was not found on PATH. Is Claude Code installed?`)
}

/**
 * A saved command line (`aspire run`, `dotnet watch --project Web`) run through the system shell, so pipes, `&&`,
 * quoting and PATH lookup behave as they would in a terminal. On Windows the line is passed to cmd.exe as one raw string
 * (node-pty would otherwise quote an argument array its own way and break the quotes inside the command).
 */
export function shellCommand(command: string, platform: NodeJS.Platform = process.platform): { file: string; args: string | string[] } {
  if (platform === 'win32') return { file: 'cmd.exe', args: `/d /s /c "${command}"` }
  return { file: process.env.SHELL || '/bin/sh', args: ['-c', command] }
}

const SESSION_VARS = /^(CLAUDECODE|CLAUDE_CODE_.*|CLAUDE_AGENT_SDK.*|CLAUDE_PID|CLAUDE_EFFORT|CLAUDE_PREVIEW.*)$/

/**
 * Environment for a new Claude session. When the app itself was started from inside another Claude session
 * (terminal in the Claude app, Claude Code shell), the session-scoped variables must not leak into the new one:
 * they make it think it is a child session (no transcript saved) and point it at the parent's sockets and ids.
 * In a normally started app none of those markers exist, so the user's own CLAUDE_CODE_* settings are untouched.
 */
export function claudeEnv(base: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(base)) if (v !== undefined) env[k] = v
  delete env.ELECTRON_RUN_AS_NODE
  if (env.CLAUDECODE || env.CLAUDE_CODE_CHILD_SESSION || env.CLAUDE_CODE_ENTRYPOINT) {
    for (const k of Object.keys(env)) if (SESSION_VARS.test(k)) delete env[k]
  }
  return env
}

/**
 * Command line for a new Claude session. Defaults to Sonnet, so a session never starts on a more expensive or weaker
 * model by accident (you can still switch with /model inside it). CDC_CLAUDE_CMD replaces the whole command
 * (tests/dev) and is used as is.
 */
export function claudeCommand(override: string | undefined, skillsDir?: string | null): { cmd: string; args: string[] } {
  const custom = override?.trim()
  if (custom) {
    const [cmd, ...args] = custom.split(/\s+/)
    return { cmd, args }
  }
  // --add-dir makes Claude Code load `<skillsDir>/.claude/skills` (the app's own skills) in this session.
  return { cmd: 'claude', args: ['--model', 'sonnet', ...(skillsDir ? ['--add-dir', skillsDir] : [])] }
}
