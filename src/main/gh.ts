import { CliError, gh, ghBytes, git } from './cli'
import { commitFiles } from './git'
import { PR_LIST_FIELDS, parseMergeSettings, parsePrCommits, parsePrList, type RawRepo } from './parsers'
import { imageMime, isViewableBinary } from '../shared/fileKinds'
import { PR_LIST_LIMIT } from '../shared/api'
import type {
  DiffFiles,
  PrCommit,
  FileBlobs,
  FileSides,
  MergeSettings,
  PrCheck,
  PrComment,
  PrDetail,
  PrFile,
  PrReview,
  PrSummary,
  PrThread
} from '../shared/api'

interface Author {
  login?: string
}

const login = (a: Author | null | undefined): string => a?.login ?? 'ghost'

export async function ghUser(cwd: string): Promise<{ ok: boolean; user: string | null }> {
  try {
    const { stdout, stderr } = await gh(cwd, ['auth', 'status', '--active'])
    const m = /account (\S+)/.exec(stdout + stderr)
    return { ok: true, user: m ? m[1] : null }
  } catch (e) {
    if (e instanceof CliError && e.kind === 'not-found') throw e
    return { ok: false, user: null }
  }
}

export async function prList(cwd: string): Promise<PrSummary[]> {
  const { stdout } = await gh(cwd, [
    'pr',
    'list',
    '--state',
    'open',
    '--limit',
    String(PR_LIST_LIMIT),
    '--json',
    PR_LIST_FIELDS
  ])
  return parsePrList(stdout)
}

export interface RepoRef {
  owner: string
  name: string
}

export async function repoRef(cwd: string): Promise<RepoRef> {
  const { stdout } = await gh(cwd, ['repo', 'view', '--json', 'owner,name'])
  const r = JSON.parse(stdout) as { owner: { login: string }; name: string }
  return { owner: r.owner.login, name: r.name }
}

/** The repository plus what it allows when a PR is merged. */
export async function repoInfo(cwd: string): Promise<RepoRef & { mergeSettings: MergeSettings }> {
  const { stdout } = await gh(cwd, [
    'repo',
    'view',
    '--json',
    'owner,name,mergeCommitAllowed,squashMergeAllowed,rebaseMergeAllowed,viewerDefaultMergeMethod,viewerPermission,deleteBranchOnMerge'
  ])
  const r = JSON.parse(stdout) as RawRepo & { owner: { login: string }; name: string }
  return { owner: r.owner.login, name: r.name, mergeSettings: parseMergeSettings(r) }
}

const THREADS_QUERY = `query($owner:String!,$repo:String!,$number:Int!){
  repository(owner:$owner,name:$repo){
    pullRequest(number:$number){
      reviewThreads(first:100){
        nodes{
          isResolved isOutdated path line originalLine
          comments(first:50){ nodes{ author{login} body createdAt url } }
        }
      }
    }
  }
}`

async function threads(cwd: string, repo: RepoRef, number: number): Promise<PrThread[]> {
  try {
    const { stdout } = await gh(cwd, [
      'api',
      'graphql',
      '-f',
      `query=${THREADS_QUERY}`,
      '-f',
      `owner=${repo.owner}`,
      '-f',
      `repo=${repo.name}`,
      '-F',
      `number=${number}`
    ])
    const data = JSON.parse(stdout)
    const nodes = data.data.repository.pullRequest.reviewThreads.nodes as Array<{
      isResolved: boolean
      isOutdated: boolean
      path: string
      line: number | null
      originalLine: number | null
      comments: { nodes: Array<{ author: Author | null; body: string; createdAt: string; url: string }> }
    }>
    return nodes.map((n) => ({
      path: n.path,
      line: n.line ?? n.originalLine,
      isResolved: n.isResolved,
      isOutdated: n.isOutdated,
      comments: n.comments.nodes.map((c) => ({
        author: login(c.author),
        body: c.body,
        createdAt: c.createdAt,
        url: c.url
      }))
    }))
  } catch {
    return [] // review threads are a bonus; do not fail the whole PR view
  }
}

interface RawCheck {
  __typename?: string
  name?: string
  context?: string
  status?: string
  conclusion?: string
  state?: string
  detailsUrl?: string
  targetUrl?: string
}

/** `gh pr view --json files` returns at most this many files. */
const GH_VIEW_FILES_LIMIT = 100

export async function prDetail(cwd: string, number: number): Promise<PrDetail> {
  assertNumber(number)
  const fields =
    'number,title,body,author,state,isDraft,url,headRefName,baseRefName,reviewDecision,mergeable,mergeStateStatus,createdAt,labels,additions,deletions,statusCheckRollup,comments,reviews,files,changedFiles,headRefOid,isCrossRepository'
  const [view, repo] = await Promise.all([
    gh(cwd, ['pr', 'view', String(number), '--json', fields]),
    repoInfo(cwd)
  ])
  const pr = JSON.parse(view.stdout)
  const th = await threads(cwd, repo, number)
  // `gh pr view --json files` stops at 100 files; a PR that reaches that gets the full, paged list.
  const files: PrFile[] =
    (pr.files ?? []).length >= GH_VIEW_FILES_LIMIT
      ? await prFilesAll(cwd, number)
      : (pr.files ?? [])
  const checks: PrCheck[] = ((pr.statusCheckRollup ?? []) as RawCheck[]).map((c) => ({
    name: c.name ?? c.context ?? 'check',
    state: (c.conclusion || c.state || c.status || '').toLowerCase(),
    url: c.detailsUrl ?? c.targetUrl ?? ''
  }))
  const comments: PrComment[] = (pr.comments ?? []).map(
    (c: { author: Author; body: string; createdAt: string; url: string }) => ({
      author: login(c.author),
      body: c.body,
      createdAt: c.createdAt,
      url: c.url
    })
  )
  const reviews: PrReview[] = (pr.reviews ?? []).map(
    (r: { author: Author; state: string; body: string; submittedAt: string }) => ({
      author: login(r.author),
      state: r.state,
      body: r.body,
      createdAt: r.submittedAt
    })
  )
  return {
    number: pr.number,
    title: pr.title,
    body: pr.body ?? '',
    author: login(pr.author),
    state: pr.state,
    isDraft: pr.isDraft,
    url: pr.url,
    headRefName: pr.headRefName,
    baseRefName: pr.baseRefName,
    reviewDecision: pr.reviewDecision ?? '',
    mergeable: pr.mergeable ?? '',
    mergeStateStatus: pr.mergeStateStatus ?? '',
    mergeSettings: repo.mergeSettings,
    createdAt: pr.createdAt,
    labels: (pr.labels ?? []).map((l: { name: string }) => l.name),
    additions: pr.additions ?? 0,
    deletions: pr.deletions ?? 0,
    checks,
    comments,
    reviews,
    threads: th,
    files: files.map((f) => ({ path: f.path, additions: f.additions, deletions: f.deletions })),
    changedFiles: pr.changedFiles ?? files.length,
    headRefOid: pr.headRefOid ?? '',
    isCrossRepository: !!pr.isCrossRepository
  }
}

export function assertNumber(n: number): void {
  if (!Number.isInteger(n) || n <= 0) throw new Error(`Invalid PR number: ${n}`)
}

// Old/new contents of a PR file come from the GitHub contents API, so the local repo is never touched.
const shaCache = new Map<string, { head: string; base: string }>()

async function prShas(cwd: string, repo: RepoRef, number: number): Promise<{ head: string; base: string }> {
  const key = `${cwd}#${number}`
  const hit = shaCache.get(key)
  if (hit) return hit
  const { stdout } = await gh(cwd, ['pr', 'view', String(number), '--json', 'headRefOid,baseRefName'])
  const pr = JSON.parse(stdout) as { headRefOid: string; baseRefName: string }
  const cmp = await gh(cwd, [
    'api',
    `repos/${repo.owner}/${repo.name}/compare/${encodeURIComponent(pr.baseRefName)}...${pr.headRefOid}`,
    '--jq',
    '.merge_base_commit.sha'
  ])
  const value = { head: pr.headRefOid, base: cmp.stdout.trim() }
  shaCache.set(key, value)
  return value
}

export function forgetPrCache(cwd: string, number: number): void {
  shaCache.delete(`${cwd}#${number}`)
}

async function contentsAt(cwd: string, repo: RepoRef, path: string, ref: string): Promise<string> {
  const encoded = path.split('/').map(encodeURIComponent).join('/')
  try {
    const { stdout } = await gh(
      cwd,
      [
        'api',
        '-H',
        'Accept: application/vnd.github.raw+json',
        `repos/${repo.owner}/${repo.name}/contents/${encoded}?ref=${ref}`
      ],
      { maxBuffer: 5 * 1024 * 1024 }
    )
    return stdout
  } catch (e) {
    if (e instanceof CliError && /404|Not Found/i.test(e.message)) return '' // added or deleted in the PR
    if (e instanceof CliError && e.kind === 'too-large') throw new Error('File is too large to show')
    throw e
  }
}

export async function prFileSides(cwd: string, number: number, path: string): Promise<FileSides> {
  assertNumber(number)
  const repo = await repoRef(cwd)
  const { head, base } = await prShas(cwd, repo, number)
  const [original, modified] = await Promise.all([
    contentsAt(cwd, repo, path, base),
    contentsAt(cwd, repo, path, head)
  ])
  const binary = original.includes('\0') || modified.includes('\0')
  return binary ? { original: '', modified: '', binary: true } : { original, modified, binary: false }
}

const MAX_IMAGE_BYTES = 25 * 1024 * 1024

async function imageAt(cwd: string, repo: RepoRef, path: string, ref: string): Promise<string | null> {
  const encoded = path.split('/').map(encodeURIComponent).join('/')
  try {
    const bytes = await ghBytes(
      cwd,
      ['api', '-H', 'Accept: application/vnd.github.raw+json', `repos/${repo.owner}/${repo.name}/contents/${encoded}?ref=${ref}`],
      { maxBuffer: MAX_IMAGE_BYTES, timeoutMs: 60_000 }
    )
    return `data:${imageMime(path) ?? 'application/octet-stream'};base64,${bytes.toString('base64')}`
  } catch (e) {
    if (e instanceof CliError && /404|Not Found/i.test(e.message)) return null // added or deleted in the PR
    if (e instanceof CliError && e.kind === 'too-large') throw new Error('File is too large to show')
    throw e
  }
}

/** Old and new version of an image file of a PR, as data: URLs (null when the file was added or deleted). */
export async function prFileBlobs(cwd: string, number: number, path: string): Promise<FileBlobs> {
  assertNumber(number)
  if (!isViewableBinary(path)) throw new Error('Not an image or 3D model file')
  const repo = await repoRef(cwd)
  const { head, base } = await prShas(cwd, repo, number)
  const [original, modified] = await Promise.all([imageAt(cwd, repo, path, base), imageAt(cwd, repo, path, head)])
  return { original, modified }
}

/** All changed files of a PR. `gh pr view --json files` stops at 100; the REST list pages up to GitHub's 3000. */
export async function prFilesAll(cwd: string, number: number): Promise<Array<{ path: string; additions: number; deletions: number }>> {
  assertNumber(number)
  const repo = await repoRef(cwd)
  const { stdout } = await gh(
    cwd,
    ['api', '--paginate', `repos/${repo.owner}/${repo.name}/pulls/${number}/files?per_page=100`, '--jq', '.[] | {path: .filename, additions, deletions}'],
    { timeoutMs: 120_000 }
  )
  return stdout
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as { path: string; additions: number; deletions: number })
}

/** The commits of a PR, oldest first (GitHub pages up to 250). */
export async function prCommits(cwd: string, number: number): Promise<PrCommit[]> {
  assertNumber(number)
  const repo = await repoRef(cwd)
  const { stdout } = await gh(cwd, ['api', '--paginate', `repos/${repo.owner}/${repo.name}/pulls/${number}/commits?per_page=100`, '--jq', '.[]'], {
    timeoutMs: 60_000
  })
  return parsePrCommits(stdout)
}

/** Files one commit of the PR changed. A commit that is not in the local repo yet is fetched with the PR head. */
export async function prCommitFiles(cwd: string, number: number, sha: string): Promise<DiffFiles> {
  assertNumber(number)
  if (!/^[0-9a-f]{7,64}$/i.test(sha)) throw new Error(`Invalid commit: ${sha}`)
  try {
    await git(cwd, ['cat-file', '-e', `${sha}^{commit}`])
  } catch {
    // From the repository the PR belongs to (not necessarily `origin`, which may be a fork).
    const repo = await repoRef(cwd)
    // Over HTTPS with gh's credentials, so a private repository works even when `origin` is SSH.
    await git(
      cwd,
      ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential', 'fetch', '--quiet', `https://github.com/${repo.owner}/${repo.name}.git`, `refs/pull/${number}/head`],
      { timeoutMs: 120_000 }
    )
  }
  return commitFiles(cwd, sha)
}
