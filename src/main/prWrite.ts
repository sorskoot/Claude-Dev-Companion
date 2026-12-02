// The only code that changes pull requests on GitHub: approve and merge. Both are started by the user from a
// confirmation dialog, and both check the PR again on fresh data first.
//
// They call the REST API through `gh api` instead of `gh pr review` / `gh pr merge`: the API takes the commit that
// was reviewed (`commit_id`, `sha`), and it only ever does the one thing asked. `gh pr merge` can fall back to
// auto-merge or a merge queue and can delete branches. The request body goes to gh on stdin, so a comment is never
// part of a command line.

import { CliError, gh } from './cli'
import { assertNumber, repoInfo } from './gh'
import { MERGE_METHODS, approveBlocker, mergeBlocker } from '../shared/prActions'
import { PR_COMMENT_MAX, type ApproveRequest, type MergeRequest, type MergeSettings } from '../shared/api'

interface FreshPr {
  state: string
  author: string
  isDraft: boolean
  mergeable: string
  mergeStateStatus: string
  reviewDecision: string
  baseRefName: string
  headRefOid: string
  mergeSettings: MergeSettings
}

async function freshPr(cwd: string, number: number): Promise<{ pr: FreshPr; path: string }> {
  const [view, repo] = await Promise.all([
    gh(cwd, ['pr', 'view', String(number), '--json', 'state,author,isDraft,mergeable,mergeStateStatus,reviewDecision,baseRefName,headRefOid']),
    repoInfo(cwd)
  ])
  const raw = JSON.parse(view.stdout)
  return {
    pr: { ...raw, author: raw.author?.login ?? 'ghost', reviewDecision: raw.reviewDecision ?? '', mergeSettings: repo.mergeSettings },
    path: `repos/${repo.owner}/${repo.name}/pulls/${number}`
  }
}

function assertHead(oid: unknown): void {
  if (typeof oid !== 'string' || !/^[0-9a-f]{40}$/i.test(oid)) throw new Error('The reviewed commit is not known. Refresh the pull request.')
}

function assertUnchanged(pr: FreshPr, headRefOid: string): void {
  if (pr.headRefOid !== headRefOid) {
    throw new Error('The pull request has new commits since you looked at it. Refresh, review them, and try again.')
  }
}

/** GitHub puts the useful part of a refusal in the response body, which gh prints on stdout. */
export function apiError(e: unknown): unknown {
  if (!(e instanceof CliError)) return e
  if (e.kind === 'timeout') return new Error(`${e.message}. It may still have gone through: check the pull request before you try again.`)
  let details: string[] = []
  try {
    const body = JSON.parse(e.stdout) as { message?: string; errors?: Array<string | { message?: string }> }
    details = [body.message ?? '', ...(body.errors ?? []).map((x) => (typeof x === 'string' ? x : (x.message ?? '')))]
  } catch {
    // no JSON body: the message from stderr is all there is
  }
  const extra = details.filter((d) => d && !e.message.includes(d))
  return extra.length ? new Error([e.message, ...extra].join('\n')) : e
}

async function send(cwd: string, method: 'POST' | 'PUT', path: string, body: Record<string, string>): Promise<void> {
  try {
    await gh(cwd, ['api', '--method', method, path, '--input', '-'], { input: JSON.stringify(body), timeoutMs: 60_000 })
  } catch (e) {
    throw apiError(e)
  }
}

// One write per pull request at a time, also when two windows show the same one.
const busy = new Set<string>()

async function exclusive(cwd: string, number: number, fn: () => Promise<void>): Promise<void> {
  const key = `${cwd}#${number}`
  if (busy.has(key)) throw new Error('Another action on this pull request is still running.')
  busy.add(key)
  try {
    await fn()
  } finally {
    busy.delete(key)
  }
}

export async function approvePr(cwd: string, request: ApproveRequest): Promise<void> {
  const { number, headRefOid, comment } = request
  assertNumber(number)
  assertHead(headRefOid)
  if (typeof comment !== 'string') throw new Error('Invalid comment')
  if (comment.length > PR_COMMENT_MAX) throw new Error(`The comment is too long (max ${PR_COMMENT_MAX} characters)`)
  await exclusive(cwd, number, async () => {
    const { pr, path } = await freshPr(cwd, number)
    // Your own PR is left to GitHub to refuse: the login is not looked up again here.
    const blocker = approveBlocker(pr, null)
    if (blocker) throw new Error(blocker)
    assertUnchanged(pr, headRefOid)
    const body: Record<string, string> = { event: 'APPROVE', commit_id: headRefOid }
    if (comment.trim()) body.body = comment.trim()
    await send(cwd, 'POST', `${path}/reviews`, body)
  })
}

export async function mergePr(cwd: string, request: MergeRequest): Promise<void> {
  const { number, headRefOid, baseRefName, method } = request
  assertNumber(number)
  assertHead(headRefOid)
  if (!MERGE_METHODS.includes(method)) throw new Error('Unknown merge method')
  await exclusive(cwd, number, async () => {
    const { pr, path } = await freshPr(cwd, number)
    // Checked here too, so a merge never relies on rights that would bypass the branch rules.
    const blocker = mergeBlocker(pr)
    if (blocker) throw new Error(`Not merged. ${blocker}`)
    assertUnchanged(pr, headRefOid)
    if (pr.baseRefName !== baseRefName) throw new Error(`Not merged. The base branch changed to ${pr.baseRefName}. Refresh and check again.`)
    if (!pr.mergeSettings.methods.includes(method)) throw new Error('Not merged. The repository does not allow this merge method.')
    // `sha` makes GitHub refuse (409) when a commit was pushed after the check above.
    await send(cwd, 'PUT', `${path}/merge`, { sha: headRefOid, merge_method: method })
  })
}
