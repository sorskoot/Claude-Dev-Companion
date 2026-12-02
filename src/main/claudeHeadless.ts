import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { claudeEnv, resolveCommand } from './command'

// One headless Claude call (`claude -p`): no terminal, no tools, the user's own Claude login.
// The input goes in on stdin and the answer comes back as JSON that matches the given schema.
// Used by the PR risk analysis (prRisk.ts) and the PR picture (prPicture.ts).

export interface HeadlessRequest {
  /** The short task line passed as the `-p` prompt; the data itself goes in `input`. */
  instruction: string
  /** JSON schema as text. Keep it free of cmd.exe metacharacters (| & < > ^) in case claude is a .cmd shim. */
  schema: string
  systemPrompt: string
  /** Model alias for `--model`, for example 'haiku' or 'sonnet'. */
  model: string
  /** Piped to stdin. */
  input: string
  timeoutMs?: number
}

export interface HeadlessResult {
  /** The answer, already parsed; its shape still has to be checked by the caller. */
  structured: unknown
  costUsd: number | null
}

interface ClaudeJson {
  is_error?: boolean
  result?: string
  structured_output?: unknown
  total_cost_usd?: number
}

const DEFAULT_TIMEOUT_MS = 5 * 60_000

export function runClaudeJson(req: HeadlessRequest): Promise<HeadlessResult> {
  const timeoutMs = req.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const env = claudeEnv()
  const { file, args } = resolveCommand(
    'claude',
    [
      '-p',
      req.instruction,
      '--output-format',
      'json',
      '--json-schema',
      req.schema,
      '--model',
      req.model,
      '--tools',
      '',
      '--system-prompt',
      req.systemPrompt,
      '--no-session-persistence',
      '--strict-mcp-config',
      '--disable-slash-commands'
    ],
    env
  )
  return new Promise((resolve, reject) => {
    // Run outside the repo so no project CLAUDE.md or project settings are loaded: the input is all it needs.
    const child = spawn(file, args, { cwd: tmpdir(), env, windowsHide: true })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error(`Claude did not answer within ${Math.round(timeoutMs / 60_000)} minutes`))
    }, timeoutMs)
    child.stdout.setEncoding('utf8').on('data', (d: string) => (stdout += d))
    child.stderr.setEncoding('utf8').on('data', (d: string) => (stderr += d))
    child.on('error', (e) => {
      clearTimeout(timer)
      reject(e)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      let json: ClaudeJson | null = null
      try {
        json = JSON.parse(stdout) as ClaudeJson
      } catch {
        // not JSON: report stderr below
      }
      if (json && !json.is_error && json.structured_output) {
        return resolve({ structured: json.structured_output, costUsd: typeof json.total_cost_usd === 'number' ? json.total_cost_usd : null })
      }
      const detail = (json?.result || stderr || stdout).trim().slice(0, 500)
      reject(new Error(`Claude analysis failed${code ? ` (exit ${code})` : ''}: ${detail || 'no output'}`))
    })
    child.stdin.on('error', () => {}) // the process may exit before reading everything; 'close' reports why
    child.stdin.end(req.input, 'utf8')
  })
}
