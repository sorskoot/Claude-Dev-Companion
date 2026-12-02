import { app } from 'electron'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import type { PrRiskResult } from '../shared/api'
import { gh } from './cli'
import { runClaudeJson } from './claudeHeadless'
import { prFilesAll, repoRef } from './gh'
import { budgetDiff, buildPrompt, parseRisk, RISK_SCHEMA, SYSTEM_PROMPT } from './risk'

// PR risk triage with the headless Claude CLI (`claude -p`): no terminal, no tools, uses the user's own Claude login.
// The app fetches the PR and its diff with gh and pipes them in; Claude answers JSON that matches RISK_SCHEMA.
// Results are saved per PR (one file, overwritten) so reopening the PR shows them at once.

const MODEL = 'haiku'

const running = new Map<string, Promise<PrRiskResult>>()

async function cacheFile(cwd: string, number: number): Promise<string> {
  const repo = await repoRef(cwd)
  const safe = (s: string) => s.replace(/[^\w.-]/g, '_')
  return join(app.getPath('userData'), 'pr-risk', `${safe(repo.owner)}__${safe(repo.name)}__${number}.json`)
}

export async function cachedRisk(cwd: string, number: number): Promise<{ result: PrRiskResult | null; running: boolean }> {
  const file = await cacheFile(cwd, number)
  let result: PrRiskResult | null = null
  try {
    result = JSON.parse(await fs.readFile(file, 'utf8')) as PrRiskResult
  } catch {
    // none saved yet
  }
  return { result, running: running.has(file) }
}

export async function analyzeRisk(cwd: string, number: number): Promise<PrRiskResult> {
  if (!Number.isInteger(number) || number <= 0) throw new Error(`Invalid PR number: ${number}`)
  const file = await cacheFile(cwd, number)
  const busy = running.get(file)
  if (busy) return busy
  const job = (async () => {
    const result = await runAnalysis(cwd, number)
    await fs.mkdir(join(file, '..'), { recursive: true })
    await fs.writeFile(file, JSON.stringify(result, null, 1), 'utf8')
    return result
  })().finally(() => running.delete(file))
  running.set(file, job)
  return job
}

async function runAnalysis(cwd: string, number: number): Promise<PrRiskResult> {
  // Head commit first: if someone pushes while this runs, the result is marked out of date rather than looking current.
  const view = await gh(cwd, ['pr', 'view', String(number), '--json', 'title,body,headRefOid'])
  const pr = JSON.parse(view.stdout) as {
    title: string
    body: string | null
    headRefOid: string
  }
  const files = await prFilesAll(cwd, number)
  if (!files.length) throw new Error('This PR has no changed files')
  const raw = await gh(cwd, ['pr', 'diff', String(number), '--color', 'never'], { maxBuffer: 200 * 1024 * 1024, timeoutMs: 120_000 })
  const { text, trimmed } = budgetDiff(raw.stdout)
  const prompt = buildPrompt({ number, title: pr.title, body: pr.body ?? '', files, diff: text })

  const out = await runClaudeJson({
    instruction: 'Classify the changed files of the pull request given on stdin.',
    schema: RISK_SCHEMA,
    systemPrompt: SYSTEM_PROMPT,
    model: MODEL,
    input: prompt
  })
  return {
    number,
    headRefOid: pr.headRefOid,
    model: MODEL,
    createdAt: new Date().toISOString(),
    trimmed,
    costUsd: out.costUsd,
    files: parseRisk(out.structured, files.map((f) => f.path))
  }
}
