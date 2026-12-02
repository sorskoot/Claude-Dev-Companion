import type { PrRiskFile, PrRiskLevel } from '../shared/api'
import { GENERATED } from '../shared/prShape'

// Pure parts of the PR risk analysis: trimming the diff to a budget, the prompt, and reading the answer back.
// The process/disk side lives in prRisk.ts.

export const RISK_LEVELS: readonly PrRiskLevel[] = ['high', 'medium', 'low']

/** JSON schema for `claude -p --json-schema`. Kept free of cmd.exe metacharacters (| & < > ^) in case claude is a .cmd shim. */
export const RISK_SCHEMA = JSON.stringify({
  type: 'object',
  properties: {
    files: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          level: { type: 'string', enum: RISK_LEVELS },
          reason: { type: 'string' }
        },
        required: ['path', 'level', 'reason'],
        additionalProperties: false
      }
    }
  },
  required: ['files'],
  additionalProperties: false
})

/** Whole diff budget in characters (about 75k tokens), well inside the model's context. */
export const TOTAL_BUDGET = 300_000
const PER_FILE_MAX = 12_000
const PER_FILE_MIN = 1_500

export interface DiffChunk {
  /** Path from the diff header (new side), or '' when it cannot be read. */
  path: string
  text: string
}

/** Split `gh pr diff` output into one chunk per file. */
export function splitDiff(diff: string): DiffChunk[] {
  const parts = diff.split(/^(?=diff --git )/m).filter((p) => p.startsWith('diff --git '))
  return parts.map((text) => ({ path: chunkPath(text), text }))
}

function chunkPath(text: string): string {
  const plus = /^\+\+\+ b\/(.+)$/m.exec(text)
  if (plus) return plus[1].trimEnd()
  const renamed = /^rename to (.+)$/m.exec(text)
  if (renamed) return renamed[1].trimEnd()
  const minus = /^--- a\/(.+)$/m.exec(text) // deleted file
  if (minus) return minus[1].trimEnd()
  const head = /^diff --git a\/(.+) b\/(.+)$/m.exec(text)
  return head ? head[2].trimEnd() : ''
}

/** Cut one file's diff to `max` characters at a line boundary, saying how much was left out. */
export function trimChunk(text: string, max: number): string {
  if (text.length <= max) return text
  const lines = text.split('\n')
  let used = 0
  let i = 0
  while (i < lines.length && used + lines[i].length + 1 <= max) used += lines[i++].length + 1
  return `${lines.slice(0, i).join('\n')}\n... [${lines.length - i} more lines of this file left out]\n`
}

/** Fit the diff into the budget: generated files are reduced to their header, the rest share the budget evenly. */
export function budgetDiff(diff: string, total = TOTAL_BUDGET): { text: string; trimmed: boolean } {
  const chunks = splitDiff(diff)
  if (!chunks.length) return { text: diff.slice(0, total), trimmed: diff.length > total }
  const perFile = Math.max(PER_FILE_MIN, Math.min(PER_FILE_MAX, Math.floor(total / chunks.length)))
  let trimmed = false
  let used = 0
  const out: string[] = []
  for (const c of chunks) {
    const header = c.text.split('\n')[0]
    let piece: string
    if (GENERATED.test(c.path)) {
      piece = `${header}\n[generated or lock file: diff left out]\n`
    } else if (used >= total) {
      piece = `${header}\n[diff left out: the PR is too large to send in full]\n`
    } else {
      piece = trimChunk(c.text, Math.min(perFile, total - used))
    }
    if (piece !== c.text) trimmed = true
    used += piece.length
    out.push(piece)
  }
  return { text: out.join(''), trimmed }
}

export interface PromptInput {
  number: number
  title: string
  body: string
  files: Array<{ path: string; additions: number; deletions: number }>
  diff: string
}

export const SYSTEM_PROMPT =
  'You triage pull request changes for a human code reviewer. You only read the input and answer in the requested JSON format.'

export function buildPrompt(p: PromptInput): string {
  const body = p.body.trim() ? p.body.trim().slice(0, 4000) : '(no description)'
  const list = p.files.map((f) => `- ${f.path} (+${f.additions} -${f.deletions})`).join('\n')
  return `Classify every changed file of pull request #${p.number} by how much attention a reviewer should give it.

Levels (risk of breaking something combined with the reach of the change):
- high: changes behaviour that is easy to get wrong or affects much: security, authentication or authorization, data or schema migrations, persistence, money or tax calculations, concurrency, public APIs or contracts, configuration or deployment, error handling on important paths, deleted safety checks.
- medium: real logic changes with a limited reach, or a moderate change in a central place.
- low: docs, comments, formatting, renames, tests only, small UI text or style tweaks, generated or lock files.

Return one entry for every file in the list below, with its path exactly as listed, and a reason of one short sentence that names the concrete thing a reviewer should look at (or why it is safe to skim). Where a diff was left out or cut short, judge from the name, the size and the rest of the PR.

Title: ${p.title}

Description:
${body}

Changed files:
${list}

Diff:
${p.diff}`
}

/** Read the structured answer back, keeping only paths that are in the PR and valid levels. */
export function parseRisk(output: unknown, knownPaths: string[]): Record<string, PrRiskFile> {
  const files = (output as { files?: unknown } | null)?.files
  if (!Array.isArray(files)) throw new Error('Claude returned no file list')
  const exact = new Set(knownPaths)
  const lower = new Map(knownPaths.map((p) => [p.toLowerCase(), p]))
  const out: Record<string, PrRiskFile> = {}
  for (const f of files as Array<{ path?: unknown; level?: unknown; reason?: unknown }>) {
    if (typeof f?.path !== 'string' || !RISK_LEVELS.includes(f.level as PrRiskLevel)) continue
    const path = exact.has(f.path) ? f.path : lower.get(f.path.toLowerCase())
    if (!path) continue
    out[path] = { level: f.level as PrRiskLevel, reason: typeof f.reason === 'string' ? f.reason.trim().slice(0, 400) : '' }
  }
  return out
}
