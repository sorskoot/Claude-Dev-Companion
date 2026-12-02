import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { branches, compare, fetch, pull, worktrees } from './git'

// Integration tests against real git in throwaway repositories (no network, a local bare repo is the "remote").
const sh = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=T', '-c', 'core.autocrlf=false', ...args], {
    cwd,
    encoding: 'utf8'
  }).trim()

function commit(dir: string, file: string, text: string): void {
  writeFileSync(join(dir, file), text)
  sh(dir, 'add', '-A')
  sh(dir, 'commit', '-qm', `edit ${file}`)
}

let a: string // the clone under test
let b: string // a second clone that pushes new work

beforeAll(() => {
  const root = mkdtempSync(join(tmpdir(), 'cdc-git-'))
  const origin = join(root, 'origin.git')
  a = join(root, 'a')
  b = join(root, 'b')
  sh(root, 'init', '-q', '--bare', '-b', 'main', origin)
  sh(root, 'clone', '-q', origin, a)
  commit(a, 'one.txt', '1\n')
  sh(a, 'branch', '-M', 'main')
  sh(a, 'push', '-q', '-u', 'origin', 'main')
  sh(a, 'switch', '-q', '-c', 'feat')
  commit(a, 'feat.txt', 'f1\n')
  sh(a, 'push', '-q', '-u', 'origin', 'feat')
  sh(a, 'switch', '-q', 'main')
  sh(root, 'clone', '-q', origin, b)
})

// Real git on Windows can be slow when the machine is busy: allow generous time per test.
describe('pull', { timeout: 60_000 }, () => {
  it('shows a branch as behind after fetch, then fast-forwards the current branch', async () => {
    sh(b, 'switch', '-q', 'main')
    commit(b, 'two.txt', '2\n')
    sh(b, 'push', '-q', 'origin', 'main')

    await fetch(a)
    const before = (await branches(a)).find((x) => x.name === 'main')!
    expect(before.track).toContain('behind 1')

    await pull(a, 'main')
    expect(sh(a, 'rev-parse', 'main')).toBe(sh(a, 'rev-parse', 'origin/main'))
    expect((await branches(a)).find((x) => x.name === 'main')!.track).toBe('')
  })

  it('fast-forwards a branch that is not checked out, without switching to it', async () => {
    sh(b, 'switch', '-q', 'feat')
    commit(b, 'feat2.txt', 'f2\n')
    sh(b, 'push', '-q', 'origin', 'feat')
    await fetch(a)
    expect((await branches(a)).find((x) => x.name === 'feat')!.track).toContain('behind 1')

    await pull(a, 'feat')
    expect(sh(a, 'rev-parse', 'feat')).toBe(sh(a, 'rev-parse', 'origin/feat'))
    expect(sh(a, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('main')
  })

  it('refuses a diverged branch instead of merging', async () => {
    commit(a, 'local.txt', 'local\n')
    sh(b, 'switch', '-q', 'main')
    sh(b, 'pull', '-q', '--ff-only')
    commit(b, 'remote.txt', 'remote\n')
    sh(b, 'push', '-q', 'origin', 'main')
    await fetch(a)
    const head = sh(a, 'rev-parse', 'HEAD')
    await expect(pull(a, 'main')).rejects.toThrow()
    expect(sh(a, 'rev-parse', 'HEAD')).toBe(head)
  })

  it('rejects unknown branches and branches without upstream', async () => {
    await expect(pull(a, 'nope')).rejects.toThrow(/Unknown/)
    sh(a, 'branch', 'local-only')
    await expect(pull(a, 'local-only')).rejects.toThrow(/no upstream/)
  })
})

describe('compare to the working tree and worktrees', { timeout: 60_000 }, () => {
  let repo: string
  let wt: string

  beforeAll(() => {
    const root = mkdtempSync(join(tmpdir(), 'cdc-wt-'))
    repo = join(root, 'repo')
    wt = join(root, 'repo-feat')
    sh(root, 'init', '-q', '-b', 'master', repo)
    commit(repo, 'base.txt', 'base\n')
    commit(repo, 'keep.txt', 'keep\n')
    sh(repo, 'worktree', 'add', '-q', '-b', 'feat', wt)
    commit(wt, 'committed.txt', 'on the branch\n') // committed work on the branch
    writeFileSync(join(wt, 'keep.txt'), 'keep\nedited\n') // uncommitted edit
    writeFileSync(join(wt, 'new.txt'), 'untracked\n') // untracked file
  })

  it('lists committed, uncommitted and untracked changes against a base', async () => {
    const r = await compare(wt, 'master', 'WORKTREE', true)
    const by = Object.fromEntries(r.files.map((f) => [f.path, f.status]))
    expect(by).toEqual({ 'committed.txt': 'A', 'keep.txt': 'M', 'new.txt': '?' })
    expect(r.head).toBe('WORKTREE')
    expect(r.base).toBe(sh(wt, 'merge-base', 'master', 'HEAD'))
  })

  it('uses the merge base, so progress on master does not show up as a change', async () => {
    commit(repo, 'later-on-master.txt', 'x\n')
    const r = await compare(wt, 'master', 'WORKTREE', true)
    expect(r.files.map((f) => f.path)).not.toContain('later-on-master.txt')
  })

  it('on the base branch itself it shows only the uncommitted work', async () => {
    writeFileSync(join(repo, 'wip.txt'), 'w\n')
    const r = await compare(repo, 'master', 'WORKTREE', true)
    expect(r.files).toEqual([{ path: 'wip.txt', status: '?' }])
  })

  it('lists the worktrees with branch and uncommitted counts', async () => {
    const list = await worktrees(repo)
    expect(list).toHaveLength(2)
    const main = list.find((w) => w.isMain)!
    const linked = list.find((w) => !w.isMain)!
    expect(main).toMatchObject({ branch: 'master', isCurrent: true })
    expect(linked).toMatchObject({ branch: 'feat', isCurrent: false, changes: 2 }) // keep.txt edit + new.txt
  })
})
