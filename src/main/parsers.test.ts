import { describe, expect, it } from 'vitest'
import { parseBranches, parseLog, parseNameStatus, parsePrCommits, parsePrList, parseStatus, parseWorktrees } from './parsers'

describe('parseStatus', () => {
  it('parses branch header, changed, renamed, conflicted and untracked entries', () => {
    const out = [
      '# branch.oid 1234567890abcdef',
      '# branch.head feature/x',
      '# branch.upstream origin/feature/x',
      '# branch.ab +2 -1',
      '1 .M N... 100644 100644 100644 aaa bbb src/with space.ts',
      '1 A. N... 000000 100644 100644 000 bbb added.ts',
      '1 .D N... 100644 100644 000000 aaa bbb gone.ts',
      '2 R. N... 100644 100644 100644 aaa bbb R100 new name.ts',
      'old name.ts',
      'u UU N... 100644 100644 100644 100644 a b c conflict.ts',
      '? untracked.md',
      ''
    ].join('\0')
    const s = parseStatus(out)
    expect(s.branch).toBe('feature/x')
    expect(s.oid).toBe('1234567')
    expect(s.upstream).toBe('origin/feature/x')
    expect([s.ahead, s.behind]).toEqual([2, 1])
    const by = Object.fromEntries(s.files.map((f) => [f.path, f]))
    expect(by['src/with space.ts']).toMatchObject({ status: 'M', staged: false, unstaged: true })
    expect(by['added.ts']).toMatchObject({ status: 'A', staged: true, unstaged: false })
    expect(by['gone.ts'].status).toBe('D')
    expect(by['new name.ts']).toMatchObject({ status: 'R', oldPath: 'old name.ts' })
    expect(by['conflict.ts'].status).toBe('U')
    expect(by['untracked.md'].status).toBe('?')
  })

  it('reports a detached head as null branch', () => {
    expect(parseStatus('# branch.oid abcdef0123\0# branch.head (detached)\0').branch).toBeNull()
  })
})

describe('parseNameStatus', () => {
  it('handles modify, add, delete, rename', () => {
    const out = ['M', 'a.ts', 'A', 'b.ts', 'D', 'c.ts', 'R087', 'old.ts', 'new.ts', ''].join('\0')
    expect(parseNameStatus(out)).toEqual([
      { path: 'a.ts', status: 'M' },
      { path: 'b.ts', status: 'A' },
      { path: 'c.ts', status: 'D' },
      { path: 'new.ts', oldPath: 'old.ts', status: 'R' }
    ])
  })
})

describe('parseBranches', () => {
  it('parses local and remote branches and skips remote HEAD', () => {
    const f = (...c: string[]) => c.join('\x1f')
    const out = [
      f('refs/heads/main', 'main', '*', 'origin/main', '[ahead 1]', 'abc1234', '2026-01-01T00:00:00+00:00', 'subj', 'C:/repo'),
      f('refs/heads/wt', 'wt', ' ', '', '', 'abc1234', '2026-01-01T00:00:00+00:00', 'subj', 'C:/repo/.worktrees/wt'),
      f('refs/remotes/origin/HEAD', 'origin', ' ', '', '', 'abc1234', '2026-01-01T00:00:00+00:00', 'subj', ''),
      f('refs/remotes/origin/main', 'origin/main', ' ', '', '', 'abc1234', '2026-01-01T00:00:00+00:00', 'subj', '')
    ].join('\n')
    const b = parseBranches(out, 'C:\\repo')
    expect(b.map((x) => x.name)).toEqual(['main', 'wt', 'origin/main'])
    expect(b[0]).toMatchObject({ isCurrent: true, isRemote: false, track: '[ahead 1]', otherWorktree: null })
    expect(b[1].otherWorktree).toBe('C:/repo/.worktrees/wt')
    expect(b[2].isRemote).toBe(true)
  })
})

describe('parseLog', () => {
  it('parses commits with refs', () => {
    const out =
      'h1\x1fs1\x1fAnn\x1f2026-01-01T00:00:00+00:00\x1fone\x1fHEAD -> main, origin/main\x1e\nh2\x1fs2\x1fBob\x1f2026-01-02T00:00:00+00:00\x1ftwo\x1f\x1e'
    const c = parseLog(out)
    expect(c).toHaveLength(2)
    expect(c[0].refs).toEqual(['HEAD -> main', 'origin/main'])
    expect(c[1]).toMatchObject({ hash: 'h2', subject: 'two', refs: [] })
  })
})

describe('parseWorktrees', () => {
  it('parses main, linked, detached and prunable worktrees (NUL separated)', () => {
    const out = [
      'worktree C:/repo', 'HEAD 1111111aaaaaaa', 'branch refs/heads/master', '',
      'worktree C:/repo/.worktrees/feat x', 'HEAD 2222222bbbbbbb', 'branch refs/heads/feat/x', 'locked reason', '',
      'worktree C:/repo/.worktrees/det', 'HEAD 3333333ccccccc', 'detached', '',
      'worktree C:/gone', 'HEAD 4444444ddddddd', 'detached', 'prunable gitdir file points to non-existent location', '',
      ''
    ].join('\0')
    const w = parseWorktrees(out)
    expect(w.map((x) => x.path)).toEqual(['C:/repo', 'C:/repo/.worktrees/feat x', 'C:/repo/.worktrees/det', 'C:/gone'])
    expect(w[0]).toMatchObject({ isMain: true, branch: 'master', head: '1111111' })
    expect(w[1]).toMatchObject({ isMain: false, branch: 'feat/x', locked: true })
    expect(w[2].branch).toBeNull()
    expect(w[3].prunable).toBe(true)
  })
})

describe('parsePrList', () => {
  it('reads logins of the author, requested reviewers and reviewers, and drops teams and deleted users', () => {
    const out = JSON.stringify([
      {
        number: 12,
        title: 'Add x',
        author: { login: 'ann', is_bot: false },
        headRefName: 'feat/x',
        baseRefName: 'main',
        isDraft: false,
        updatedAt: '2026-01-02T00:00:00Z',
        url: 'https://github.com/acme/shop/pull/12',
        reviewDecision: 'REVIEW_REQUIRED',
        mergeable: 'MERGEABLE',
        reviewRequests: [{ __typename: 'User', login: 'bob' }, { __typename: 'Team', name: 'Core', slug: 'core' }],
        latestReviews: [{ author: { login: 'cas' }, state: 'APPROVED', body: 'ok' }, { author: null, state: 'COMMENTED' }, { author: { login: 'cas' } }]
      },
      { number: 13, title: 'Old', author: null, headRefName: 'old', baseRefName: 'main', isDraft: true, updatedAt: '', url: '', reviewDecision: null, mergeable: null }
    ])
    const [a, b] = parsePrList(out)
    expect(a).toMatchObject({ number: 12, author: 'ann', reviewRequests: ['bob'], reviewedBy: ['cas'], reviewDecision: 'REVIEW_REQUIRED' })
    expect(a).not.toHaveProperty('latestReviews')
    expect(b).toMatchObject({ author: 'ghost', reviewRequests: [], reviewedBy: [], reviewDecision: '', mergeable: '' })
  })
})

describe('parsePrCommits', () => {
  it('reads one commit per line, using the first message line and the login when there is one', () => {
    const out = [
      JSON.stringify({ sha: 'a'.repeat(40), commit: { message: 'feat: one\n\nbody', author: { name: 'Ann', date: '2026-01-01T00:00:00Z' } }, author: { login: 'ann' } }),
      JSON.stringify({ sha: 'b'.repeat(40), commit: { message: 'fix: two', author: { name: 'Bob', date: '2026-01-02T00:00:00Z' } }, author: null })
    ].join('\n')
    const c = parsePrCommits(out + '\n')
    expect(c).toHaveLength(2)
    expect(c[0]).toMatchObject({ short: 'aaaaaaa', subject: 'feat: one', author: 'ann' })
    expect(c[1]).toMatchObject({ subject: 'fix: two', author: 'Bob', date: '2026-01-02T00:00:00Z' })
  })
  it('returns nothing for empty output', () => expect(parsePrCommits('')).toEqual([]))
})
