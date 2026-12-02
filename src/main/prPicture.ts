import { app } from 'electron'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import type { PrPictureResult } from '../shared/api'
import { gh } from './cli'
import { runClaudeJson } from './claudeHeadless'
import { prFilesAll, repoRef } from './gh'
import { buildPicturePrompt, parsePicture, PICTURE_INSTRUCTION, PICTURE_SCHEMA, PICTURE_SYSTEM_PROMPT } from './picture'
import { budgetDiff } from './risk'

// The PR picture: the headless Claude CLI reads the PR diff and describes up to three diagrams (or says why none helps).
// Same route as the risk analysis (prRisk.ts): gh fetches, the diff is piped in, no tools, the answer is JSON.
// Results are saved per PR (one file, overwritten) so reopening the PR shows them at once.

// Picking the right picture is a judgement call, so this runs on Sonnet (risk triage runs on Haiku).
const MODEL = 'sonnet'

const running = new Map<string, Promise<PrPictureResult>>()

async function cacheFile(cwd: string, number: number): Promise<string> {
  const repo = await repoRef(cwd)
  const safe = (s: string) => s.replace(/[^\w.-]/g, '_')
  return join(app.getPath('userData'), 'pr-picture', `${safe(repo.owner)}__${safe(repo.name)}__${number}.json`)
}

export async function cachedPicture(cwd: string, number: number): Promise<{ result: PrPictureResult | null; running: boolean }> {
  const file = await cacheFile(cwd, number)
  let result: PrPictureResult | null = null
  try {
    result = JSON.parse(await fs.readFile(file, 'utf8')) as PrPictureResult
  } catch {
    // none saved yet
  }
  return { result, running: running.has(file) }
}

export async function drawPicture(cwd: string, number: number): Promise<PrPictureResult> {
  if (!Number.isInteger(number) || number <= 0) throw new Error(`Invalid PR number: ${number}`)
  const file = await cacheFile(cwd, number)
  const busy = running.get(file)
  if (busy) return busy
  const job = (async () => {
    const result = await describePr(cwd, number)
    await fs.mkdir(join(file, '..'), { recursive: true })
    await fs.writeFile(file, JSON.stringify(result, null, 1), 'utf8')
    return result
  })().finally(() => running.delete(file))
  running.set(file, job)
  return job
}

async function describePr(cwd: string, number: number): Promise<PrPictureResult> {
  // Head commit first: if someone pushes while this runs, the result is marked out of date rather than looking current.
  const view = await gh(cwd, ['pr', 'view', String(number), '--json', 'title,body,headRefOid'])
  const pr = JSON.parse(view.stdout) as { title: string; body: string | null; headRefOid: string }
  const files = await prFilesAll(cwd, number)
  if (!files.length) throw new Error('This PR has no changed files')
  const raw = await gh(cwd, ['pr', 'diff', String(number), '--color', 'never'], { maxBuffer: 200 * 1024 * 1024, timeoutMs: 120_000 })
  const { text, trimmed } = budgetDiff(raw.stdout)
  const prompt = buildPicturePrompt({ number, title: pr.title, body: pr.body ?? '', files, diff: text })

  const out = await runClaudeJson({
    instruction: PICTURE_INSTRUCTION,
    schema: PICTURE_SCHEMA,
    systemPrompt: PICTURE_SYSTEM_PROMPT,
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
    ...parsePicture(out.structured, files.map((f) => f.path))
  }
}
