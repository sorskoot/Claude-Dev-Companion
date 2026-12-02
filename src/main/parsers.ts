import type { Branch, ChangedFile, ChangeStatus, Commit, DiffFile, MergeMethod, MergeSettings, PrCommit, PrSummary, StatusResult, Worktree } from '../shared/api'
import { MERGE_METHODS } from '../shared/prActions'

/** Fields `parsePrList` reads; pass to `gh pr list --json`. */
export const PR_LIST_FIELDS =
  'number,title,author,headRefName,baseRefName,isDraft,updatedAt,url,reviewDecision,mergeable,reviewRequests,latestReviews'

interface RawPr extends Omit<PrSummary, 'author' | 'reviewRequests' | 'reviewedBy'> {
  author?: { login?: string } | null
  /** Users have a login, teams a slug. */
  reviewRequests?: Array<{ login?: string }> | null
  latestReviews?: Array<{ author?: { login?: string } | null }> | null
}

const logins = (list: Array<string | undefined>): string[] => [...new Set(list.filter((l): l is string => !!l))]

/** `gh pr list --json <PR_LIST_FIELDS>` */
export function parsePrList(out: string): PrSummary[] {
  return (JSON.parse(out) as RawPr[]).map(({ latestReviews, ...r }) => ({
    ...r,
    author: r.author?.login ?? 'ghost',
    reviewDecision: r.reviewDecision ?? '',
    mergeable: r.mergeable ?? '',
    reviewRequests: logins((r.reviewRequests ?? []).map((q) => q.login)),
    reviewedBy: logins((latestReviews ?? []).map((v) => v.author?.login))
  }))
}

/** `git status --porcelain=v2 -z --branch` */
export function parseStatus(out: string): StatusResult {
  const result: StatusResult = { branch: null, oid: '', upstream: null, ahead: 0, behind: 0, files: [] }
  const tokens = out.split('\0')
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (!t) continue
    if (t.startsWith('# branch.oid ')) {
      result.oid = t.slice(13, 20)
    } else if (t.startsWith('# branch.head ')) {
      const head = t.slice(14)
      result.branch = head === '(detached)' ? null : head
    } else if (t.startsWith('# branch.upstream ')) {
      result.upstream = t.slice(18)
    } else if (t.startsWith('# branch.ab ')) {
      const m = /\+(\d+) -(\d+)/.exec(t)
      if (m) {
        result.ahead = Number(m[1])
        result.behind = Number(m[2])
      }
    } else if (t.startsWith('1 ')) {
      const f = t.split(' ')
      result.files.push(file(f[1], f.slice(8).join(' ')))
    } else if (t.startsWith('2 ')) {
      const f = t.split(' ')
      const oldPath = tokens[++i]
      result.files.push(file(f[1], f.slice(9).join(' '), oldPath))
    } else if (t.startsWith('u ')) {
      const f = t.split(' ')
      result.files.push({ path: f.slice(10).join(' '), status: 'U', staged: false, unstaged: true })
    } else if (t.startsWith('? ')) {
      result.files.push({ path: t.slice(2), status: '?', staged: false, unstaged: true })
    }
  }
  result.files.sort((a, b) => a.path.localeCompare(b.path))
  return result
}

function file(xy: string, path: string, oldPath?: string): ChangedFile {
  const x = xy[0]
  const y = xy[1]
  // Status relative to HEAD (what "changes" means when comparing HEAD with the working tree).
  let status: ChangeStatus
  if (x === 'A') status = 'A'
  else if (x === 'R' || x === 'C') status = 'R'
  else if (x === 'D' || y === 'D') status = 'D'
  else status = 'M'
  return { path, oldPath, status, staged: x !== '.', unstaged: y !== '.' }
}

/** `git diff --name-status -z -M` */
export function parseNameStatus(out: string): DiffFile[] {
  const t = out.split('\0')
  const files: DiffFile[] = []
  for (let i = 0; i < t.length; i++) {
    const code = t[i]
    if (!code) continue
    const letter = code[0]
    if (letter === 'R' || letter === 'C') {
      const oldPath = t[++i]
      const path = t[++i]
      files.push(letter === 'R' ? { path, oldPath, status: 'R' } : { path, status: 'A' })
    } else {
      const path = t[++i]
      const status: ChangeStatus = letter === 'A' ? 'A' : letter === 'D' ? 'D' : letter === 'U' ? 'U' : 'M'
      files.push({ path, status })
    }
  }
  return files.sort((a, b) => a.path.localeCompare(b.path))
}

export const BRANCH_FORMAT = [
  '%(refname)',
  '%(refname:short)',
  '%(HEAD)',
  '%(upstream:short)',
  '%(upstream:track)',
  '%(objectname:short)',
  '%(committerdate:iso8601-strict)',
  '%(subject)',
  '%(worktreepath)'
].join('%1f')

export function parseBranches(out: string, root: string): Branch[] {
  const same = (a: string, b: string) => a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase()
  const branches: Branch[] = []
  for (const line of out.split('\n')) {
    if (!line) continue
    const [ref, name, head, upstream, track, sha, date, subject, worktree] = line.split('\x1f')
    if (ref.endsWith('/HEAD')) continue
    const isRemote = ref.startsWith('refs/remotes/')
    branches.push({
      name,
      isCurrent: head === '*',
      isRemote,
      upstream: upstream || null,
      track: track || '',
      sha,
      date,
      subject,
      otherWorktree: worktree && !same(worktree, root) ? worktree : null
    })
  }
  return branches
}

/** `git worktree list --porcelain -z`: attributes end with NUL, entries with an extra NUL. */
export function parseWorktrees(out: string): Worktree[] {
  const list: Worktree[] = []
  let cur: Worktree | null = null
  const finish = (): void => {
    if (cur) list.push(cur)
    cur = null
  }
  for (const token of out.split('\0')) {
    if (token === '') {
      finish()
      continue
    }
    if (token.startsWith('worktree ')) {
      finish()
      cur = {
        path: token.slice(9),
        branch: null,
        head: '',
        isMain: list.length === 0,
        isCurrent: false,
        locked: false,
        prunable: false,
        changes: null,
        upstream: null,
        ahead: 0,
        behind: 0
      }
    } else if (cur) {
      const w: Worktree = cur
      if (token.startsWith('HEAD ')) w.head = token.slice(5, 12)
      else if (token.startsWith('branch ')) w.branch = token.slice(7).replace(/^refs\/heads\//, '')
      else if (token === 'locked' || token.startsWith('locked ')) w.locked = true
      else if (token === 'prunable' || token.startsWith('prunable ')) w.prunable = true
    }
  }
  finish()
  return list
}

/** Output of `gh api repos/o/r/pulls/N/commits --jq '.[]'` (one JSON object per line) as commits. */
export function parsePrCommits(out: string): PrCommit[] {
  return out
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => {
      const c = JSON.parse(l) as { sha: string; commit: { message?: string; author?: { name?: string; date?: string } }; author?: { login?: string } | null }
      return {
        sha: c.sha,
        short: c.sha.slice(0, 7),
        author: c.author?.login ?? c.commit.author?.name ?? 'ghost',
        date: c.commit.author?.date ?? '',
        subject: (c.commit.message ?? '').split('\n')[0]
      }
    })
}

export const LOG_FORMAT = '%H%x1f%h%x1f%an%x1f%aI%x1f%s%x1f%D%x1e'

export function parseLog(out: string): Commit[] {
  const commits: Commit[] = []
  for (const rec of out.split('\x1e')) {
    const r = rec.replace(/^\n+/, '')
    if (!r) continue
    const [hash, short, author, date, subject, refs] = r.split('\x1f')
    commits.push({
      hash,
      short,
      author,
      date,
      subject,
      refs: refs ? refs.split(', ').filter(Boolean) : []
    })
  }
  return commits
}

/** The merge-related fields of `gh repo view --json`. */
export interface RawRepo {
  mergeCommitAllowed?: boolean
  squashMergeAllowed?: boolean
  rebaseMergeAllowed?: boolean
  viewerDefaultMergeMethod?: string
  viewerPermission?: string
  deleteBranchOnMerge?: boolean
}

export function parseMergeSettings(r: RawRepo): MergeSettings {
  const allowed: Record<MergeMethod, boolean> = {
    merge: r.mergeCommitAllowed === true,
    squash: r.squashMergeAllowed === true,
    rebase: r.rebaseMergeAllowed === true
  }
  const methods = MERGE_METHODS.filter((m) => allowed[m])
  const preferred = r.viewerDefaultMergeMethod?.toLowerCase()
  return {
    methods,
    defaultMethod: methods.find((m) => m === preferred) ?? methods[0] ?? null,
    canMerge: ['ADMIN', 'MAINTAIN', 'WRITE'].includes(r.viewerPermission ?? ''),
    deleteBranchOnMerge: r.deleteBranchOnMerge === true
  }
}
