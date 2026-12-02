import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { runCleanup, scanCleanup, type CleanupDeps, type MergedPr } from './cleanup'
import type { CleanupChoice, CleanupItem, CleanupScan } from '../shared/api'

// Real git in throwaway repositories under the temp folder (a local bare repo is the "remote"). GitHub is faked:
// `prs` stands in for `gh pr list --state merged`. Nothing here may ever run against another repository.
const sh = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=T', '-c', 'core.autocrlf=false', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  }).trim()

let root: string
let origin: string
let repo: string
let prs: MergedPr[]
let open: string[]
const deps: CleanupDeps = { openPaths: async () => open, mergedPrs: async () => prs }

function commit(dir: string, file: string, text = file): string {
  writeFileSync(join(dir, file), text)
  sh(dir, 'add', '-A')
  sh(dir, 'commit', '-qm', `edit ${file}`)
  return sh(dir, 'rev-parse', 'HEAD')
}

/** A branch off main with one commit of its own; main stays checked out. */
function feature(name: string): string {
  sh(repo, 'switch', '-q', '-c', name, 'main')
  const oid = commit(repo, `${name.replace(/\//g, '-')}.txt`)
  sh(repo, 'switch', '-q', 'main')
  return oid
}

function merge(name: string): void {
  sh(repo, 'merge', '-q', '--no-ff', '-m', `merge ${name}`, name)
  sh(repo, 'push', '-q', 'origin', 'main')
}

/** Push the branch, then delete it on the remote and prune: its upstream is then "gone". */
function loseUpstream(name: string): void {
  sh(repo, 'push', '-q', '-u', 'origin', name)
  sh(origin, 'branch', '-q', '-D', name)
  sh(repo, 'fetch', '-q', '--prune')
}

function addWorktree(name: string, ...args: string[]): string {
  const path = join(root, name)
  sh(repo, 'worktree', 'add', '-q', path, ...args)
  return path
}

/** A merged branch checked out in its own worktree. */
function mergedWorktree(name: string, folder = `wt-${name}`): string {
  feature(name)
  merge(name)
  return addWorktree(folder, name)
}

const branchNames = () => sh(repo, 'for-each-ref', '--format=%(refname:short)', 'refs/heads').split('\n').sort()
const find = (scan: CleanupScan, kind: CleanupItem['kind'], id: string): CleanupItem | undefined =>
  scan.items.find((i) => i.kind === kind && (kind === 'branch' ? i.id === id : resolve(i.id).toLowerCase() === resolve(id).toLowerCase()))
const branch = (scan: CleanupScan, name: string) => find(scan, 'branch', name)
const tree = (scan: CleanupScan, path: string) => find(scan, 'worktree', path)
const choose = (...items: (CleanupItem | undefined)[]): CleanupChoice[] =>
  items.map((i) => {
    const { kind, id, branch, sha, proven } = i!
    return { kind, id, branch, sha, proven }
  })
const scan = () => scanCleanup(repo, deps)
const run = (choices: CleanupChoice[]) => runCleanup(repo, choices, deps)

beforeEach(() => {
  // The long form of the path: git reports it that way, the temp variable may use a short 8.3 name.
  root = realpathSync.native(mkdtempSync(join(tmpdir(), 'cdc-clean-')))
  origin = join(root, 'origin.git')
  repo = join(root, 'repo')
  prs = []
  open = []
  sh(root, 'init', '-q', '--bare', '-b', 'main', origin)
  sh(root, 'clone', '-q', origin, repo)
  // The app's own git calls need an identity and untouched line endings too.
  sh(repo, 'config', 'core.autocrlf', 'false')
  commit(repo, 'base.txt')
  sh(repo, 'branch', '-M', 'main')
  sh(repo, 'push', '-q', '-u', 'origin', 'main')
  sh(repo, 'remote', 'set-head', 'origin', 'main')
})

// Real git on Windows can be slow when the machine is busy: allow generous time per test.
const slow = { timeout: 120_000 }

describe('which branches count as unused', slow, () => {
  it('lists a merged branch with the reason, ticked, and leaves unfinished work out', async () => {
    feature('done')
    merge('done')
    feature('active')
    const r = await scan()
    expect(r.defaultBranch).toBe('origin/main')
    expect(branch(r, 'done')).toMatchObject({ proven: true, preselected: true, blocked: null, reason: 'Merged into origin/main' })
    expect(branch(r, 'active')).toBeUndefined()
    expect(branch(r, 'main')).toBeUndefined()
    expect(r.warnings).toEqual([])
  })

  it('finds a squash-merged branch only when its tip is the commit the PR merged', async () => {
    const same = feature('squashed')
    const old = feature('moved-on')
    sh(repo, 'switch', '-q', 'moved-on')
    commit(repo, 'after-the-merge.txt')
    sh(repo, 'switch', '-q', 'main')
    prs = [
      { number: 1, headRefName: 'squashed', headRefOid: same, baseRefName: 'main' },
      { number: 2, headRefName: 'moved-on', headRefOid: old, baseRefName: 'main' }
    ]
    const r = await scan()
    expect(branch(r, 'squashed')).toMatchObject({ proven: true, preselected: true })
    expect(branch(r, 'squashed')!.reason).toContain('PR #1')
    expect(branch(r, 'moved-on')).toBeUndefined()
  })

  it('does not tick a branch whose PR went into another branch', async () => {
    const oid = feature('stacked')
    prs = [{ number: 3, headRefName: 'stacked', headRefOid: oid, baseRefName: 'some-feature' }]
    expect(branch(await scan(), 'stacked')).toMatchObject({ proven: false, preselected: false })
  })

  it('lists a branch with a gone upstream unticked, and says what deleting it would discard', async () => {
    const old = feature('gone')
    prs = [{ number: 4, headRefName: 'gone', headRefOid: old, baseRefName: 'main' }]
    sh(repo, 'switch', '-q', 'gone')
    commit(repo, 'extra.txt')
    sh(repo, 'switch', '-q', 'main')
    loseUpstream('gone')
    const item = branch(await scan(), 'gone')!
    expect(item).toMatchObject({ proven: false, preselected: false, blocked: null })
    expect(item.reason).toContain('does not prove')
    expect(item.reason).toContain('PR #4')
    expect(item.warnings[0]).toContain('2 commits are on no other branch or tag')
  })

  it('warns about commits that only unconfirmed branches share', async () => {
    feature('twin-a')
    sh(repo, 'branch', 'twin-b', 'twin-a')
    loseUpstream('twin-a')
    loseUpstream('twin-b')
    const r = await scan()
    expect(branch(r, 'twin-a')!.warnings.join()).toContain('1 commit is kept only by this and other unconfirmed branches (twin-b)')
    expect(branch(r, 'twin-b')!.warnings.join()).toContain('(twin-a)')
  })

  it('counts own and shared commits of stacked branches apart', async () => {
    feature('lower')
    sh(repo, 'switch', '-q', '-c', 'upper', 'lower')
    commit(repo, 'upper-only.txt')
    sh(repo, 'switch', '-q', 'main')
    loseUpstream('lower')
    loseUpstream('upper')
    const warnings = branch(await scan(), 'upper')!.warnings
    expect(warnings[0]).toContain('1 commit is on no other branch or tag')
    expect(warnings[1]).toContain('(lower)')
  })

  it('lists but does not tick a branch without commits of its own', async () => {
    sh(repo, 'branch', 'fresh')
    const path = addWorktree('wt-fresh', '-b', 'fresh-tree')
    const check = async (): Promise<void> => {
      const r = await scan()
      for (const item of [branch(r, 'fresh'), branch(r, 'fresh-tree'), tree(r, path)]) {
        expect(item).toMatchObject({ proven: true, preselected: false, blocked: null })
        expect(item!.warnings.join()).toContain('not started yet')
      }
    }
    await check()
    // Still so after the default branch has moved on.
    commit(repo, 'later.txt')
    await check()
  })

  it('never lists the current branch, the default branch, or master', async () => {
    sh(repo, 'branch', 'master')
    sh(repo, 'switch', '-q', '-c', 'here')
    const names = (await scan()).items.map((i) => i.id)
    expect(names).toEqual([])
  })

  it('protects a default branch with another name', async () => {
    sh(repo, 'push', '-q', 'origin', 'main:trunk')
    sh(repo, 'fetch', '-q')
    sh(repo, 'remote', 'set-head', 'origin', 'trunk')
    sh(repo, 'branch', 'trunk', 'main')
    expect(branch(await scan(), 'trunk')).toBeUndefined()
  })

  it('still scans when the pull requests cannot be read, and says so', async () => {
    feature('done')
    merge('done')
    const r = await scanCleanup(repo, {
      ...deps,
      mergedPrs: async () => {
        throw new Error('gh is not logged in')
      }
    })
    expect(branch(r, 'done')).toBeDefined()
    expect(r.warnings[0]).toContain('gh is not logged in')
  })
})

describe('which worktrees can be removed', slow, () => {
  it('ticks a clean worktree of a merged branch together with the branch, and names ignored files', async () => {
    const path = mergedWorktree('done')
    writeFileSync(join(repo, '.git', 'info', 'exclude'), 'secret.env\n')
    writeFileSync(join(path, 'secret.env'), 'key')
    const r = await scan()
    expect(tree(r, path)).toMatchObject({ branch: 'done', proven: true, preselected: true, blocked: null })
    expect(tree(r, path)!.warnings.join()).toContain('secret.env')
    expect(branch(r, 'done')!.requires).toHaveLength(1)
    expect(branch(r, 'done')!.preselected).toBe(true)
  })

  it('keeps worktrees with changed or untracked files, also when git is told to hide untracked files', async () => {
    const untracked = mergedWorktree('untracked')
    const edited = mergedWorktree('edited')
    sh(repo, 'config', 'status.showUntrackedFiles', 'no')
    writeFileSync(join(untracked, 'new.txt'), 'new')
    writeFileSync(join(edited, 'base.txt'), 'changed')
    const r = await scan()
    for (const path of [untracked, edited]) expect(tree(r, path)!.blocked).toContain('uncommitted or untracked')
    expect(branch(r, 'untracked')).toMatchObject({ preselected: false })
    expect(branch(r, 'untracked')!.blocked).toContain('which is kept')
  })

  it('keeps a worktree with an edit that git status was told to ignore', async () => {
    const path = mergedWorktree('hidden')
    sh(path, 'update-index', '--assume-unchanged', 'base.txt')
    writeFileSync(join(path, 'base.txt'), 'edited out of sight')
    expect(tree(await scan(), path)!.blocked).toContain('base.txt')
  })

  it('keeps locked worktrees, and worktrees open in an app window (also a folder inside one)', async () => {
    const locked = mergedWorktree('locked')
    sh(repo, 'worktree', 'lock', locked)
    const shown = mergedWorktree('shown')
    const nested = mergedWorktree('inner-open')
    mkdirSync(join(nested, 'sub'))
    open = [shown, join(nested, 'sub')]
    const r = await scan()
    expect(tree(r, locked)!.blocked).toBe('It is locked')
    expect(tree(r, shown)!.blocked).toBe('It is open in an app window')
    expect(tree(r, nested)!.blocked).toBe('It is open in an app window')
  })

  it('does not tick a worktree under .claude/worktrees, nor its branch', async () => {
    mkdirSync(join(root, '.claude', 'worktrees'), { recursive: true })
    const path = mergedWorktree('claude', join('.claude', 'worktrees', 'claude'))
    const r = await scan()
    expect(tree(r, path)).toMatchObject({ preselected: false, blocked: null })
    expect(tree(r, path)!.warnings.join()).toContain('Claude session')
    expect(branch(r, 'claude')!.preselected).toBe(false)
  })

  it('keeps a worktree that has another worktree inside it', async () => {
    writeFileSync(join(repo, '.git', 'info', 'exclude'), 'nested/\n')
    const outer = mergedWorktree('outer')
    feature('inner')
    sh(repo, 'worktree', 'add', '-q', join(outer, 'nested'), 'inner')
    expect(tree(await scan(), outer)!.blocked).toBe('Another worktree is inside its folder')
  })

  it('keeps a worktree with a folder link that leads outside it', async () => {
    writeFileSync(join(repo, '.git', 'info', 'exclude'), 'linked\n')
    const path = mergedWorktree('links')
    const outside = join(root, 'outside')
    mkdirSync(outside)
    symlinkSync(outside, join(path, 'linked'), 'junction')
    expect(tree(await scan(), path)!.blocked).toContain('points outside')
  })

  it('keeps a worktree in the middle of a rebase, and the branch being rebased', async () => {
    const path = mergedWorktree('rebasing')
    // Stops at the first commit with a clean, detached worktree.
    execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=T', 'rebase', '-q', '-i', 'HEAD~1'], {
      cwd: path,
      env: { ...process.env, GIT_SEQUENCE_EDITOR: 'sed -i s/^pick/edit/' },
      stdio: 'ignore'
    })
    const r = await scan()
    expect(tree(r, path)!.blocked).toContain('in progress')
    expect(branch(r, 'rebasing')!.blocked).toContain('rebase')
  })

  it('keeps a missing worktree with an unfinished rebase, and its branch', async () => {
    const path = mergedWorktree('rebasing')
    execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=T', 'rebase', '-q', '-i', 'HEAD~1'], {
      cwd: path,
      env: { ...process.env, GIT_SEQUENCE_EDITOR: 'sed -i s/^pick/edit/' },
      stdio: 'ignore'
    })
    rmSync(path, { recursive: true, force: true })
    const r = await scan()
    expect(tree(r, path)!.blocked).toContain('in progress')
    expect(branch(r, 'rebasing')!.blocked).toContain('rebase')
  })

  it('keeps a worktree whose folder is there but has lost its .git file', async () => {
    const path = mergedWorktree('broken')
    rmSync(join(path, '.git'))
    const item = tree(await scan(), path)!
    expect(item).toMatchObject({ preselected: false, reason: 'Git can no longer use its folder' })
    expect(item.blocked).toContain('still there')
  })

  it('judges a detached worktree by its commit', async () => {
    feature('done')
    merge('done')
    const merged = addWorktree('detached-merged', '--detach', 'done')
    const start = addWorktree('detached-start', '--detach', 'main')
    const own = addWorktree('detached-own', '--detach', 'main')
    commit(own, 'only-here.txt')
    const r = await scan()
    expect(tree(r, merged)).toMatchObject({ branch: null, proven: true, preselected: true })
    expect(tree(r, start)).toMatchObject({ proven: true, preselected: false })
    expect(tree(r, own)).toBeUndefined()
  })

  it('lists a worktree whose folder is gone, and keeps it when that would orphan commits', async () => {
    feature('active')
    const gone = addWorktree('gone-folder', 'active')
    const orphan = addWorktree('orphan', '--detach', 'main')
    commit(orphan, 'only-here.txt')
    rmSync(gone, { recursive: true, force: true })
    rmSync(orphan, { recursive: true, force: true })
    const r = await scan()
    expect(tree(r, gone)).toMatchObject({ preselected: true, blocked: null })
    expect(tree(r, orphan)!.blocked).toContain('nothing else points at')
    // Blocked for another reason as well: still listed, not a crash.
    open = [orphan]
    expect(tree(await scan(), orphan)!.blocked).toBe('It is open in an app window')
    open = []
    const [result] = await run(choose(tree(r, gone)))
    expect(result).toMatchObject({ ok: true })
    expect(sh(repo, 'worktree', 'list')).not.toContain('gone-folder')
    expect(branchNames()).toContain('active')
  })

  it('does not offer the main worktree or the current one when the window is on a linked worktree', async () => {
    const path = mergedWorktree('window')
    const r = await scanCleanup(path, deps)
    expect(r.items).toEqual([])
  })
})

describe('deleting', slow, () => {
  it('removes only what was chosen, worktrees before their branches, and leaves the remote alone', async () => {
    const path = mergedWorktree('done')
    feature('also-done')
    merge('also-done')
    sh(repo, 'push', '-q', '-u', 'origin', 'done')
    const squashed = feature('squashed')
    prs = [{ number: 1, headRefName: 'squashed', headRefOid: squashed, baseRefName: 'main' }]
    const r = await scan()
    // The branch comes first on purpose: the order of the choices must not matter.
    const results = await run(choose(branch(r, 'done'), tree(r, path), branch(r, 'squashed')))
    expect(results.map((x) => [x.kind, x.ok])).toEqual([
      ['worktree', true],
      ['branch', true],
      ['branch', true]
    ])
    expect(results[2].message).toContain(squashed.slice(0, 10))
    expect(existsSync(path)).toBe(false)
    expect(branchNames()).toEqual(['also-done', 'main'])
    expect(sh(origin, 'for-each-ref', '--format=%(refname:short)', 'refs/heads').split('\n')).toContain('done')
  })

  it('deletes an unconfirmed branch when it was chosen as such', async () => {
    feature('gone')
    loseUpstream('gone')
    const [result] = await run(choose(branch(await scan(), 'gone')))
    expect(result.ok).toBe(true)
    expect(branchNames()).toEqual(['main'])
  })

  it('skips whatever changed after the preview, and says why per item', async () => {
    const dirty = mergedWorktree('dirty')
    const opened = mergedWorktree('opened')
    const locked = mergedWorktree('locked')
    feature('moved')
    merge('moved')
    feature('checked-out')
    merge('checked-out')
    feature('fine')
    merge('fine')
    const r = await scan()
    const choices = choose(
      tree(r, dirty),
      tree(r, opened),
      tree(r, locked),
      branch(r, 'dirty'),
      branch(r, 'moved'),
      branch(r, 'checked-out'),
      branch(r, 'fine')
    )

    writeFileSync(join(dirty, 'late.txt'), 'late')
    open = [opened]
    sh(repo, 'worktree', 'lock', locked)
    sh(repo, 'switch', '-q', 'moved')
    commit(repo, 'late-commit.txt')
    sh(repo, 'switch', '-q', 'checked-out')

    const results = await run(choices)
    const by = Object.fromEntries(results.map((x) => [x.kind === 'worktree' ? x.id.split(/[\\/]/).pop()! : x.id, x]))
    expect(by['wt-dirty'].message).toContain('uncommitted or untracked')
    expect(by['wt-opened'].message).toContain('open in an app window')
    expect(by['wt-locked'].message).toContain('locked')
    expect(by['dirty'].message).toContain('which is kept')
    expect(by['moved'].ok).toBe(false)
    expect(by['checked-out'].ok).toBe(false)
    expect(by['fine'].ok).toBe(true)
    for (const path of [dirty, opened, locked]) expect(existsSync(path)).toBe(true)
    expect(branchNames()).toEqual(['checked-out', 'dirty', 'locked', 'main', 'moved', 'opened'])
  })

  it('skips a branch with a new commit although it still counts as merged', async () => {
    feature('done')
    merge('done')
    const item = branch(await scan(), 'done')
    sh(repo, 'branch', '-f', 'done', 'main')
    const [result] = await run(choose(item))
    expect(result.message).toContain('changed since the preview')
    expect(branchNames()).toContain('done')
  })

  it('skips a branch when the merge can no longer be confirmed', async () => {
    const oid = feature('squashed')
    prs = [{ number: 1, headRefName: 'squashed', headRefOid: oid, baseRefName: 'main' }]
    loseUpstream('squashed')
    const item = branch(await scan(), 'squashed')
    prs = []
    const [result] = await run(choose(item))
    expect(result.message).toContain('no longer certain')
    expect(branchNames()).toContain('squashed')
  })

  it('does not delete a branch whose worktree was not chosen', async () => {
    const path = mergedWorktree('done')
    const [result] = await run(choose(branch(await scan(), 'done')))
    expect(result.message).toContain('still checked out')
    expect(branchNames()).toContain('done')
    expect(existsSync(path)).toBe(true)
  })

  it('refuses protected things even when they are asked for', async () => {
    sh(repo, 'switch', '-q', '-c', 'here')
    const head = sh(repo, 'rev-parse', 'HEAD')
    const ask = (kind: CleanupItem['kind'], id: string, name: string): CleanupChoice => ({ kind, id, branch: name, sha: head, proven: false })
    const results = await run([ask('branch', 'main', 'main'), ask('branch', 'here', 'here'), ask('worktree', repo, 'here'), ask('branch', '-D', '-D')])
    expect(results.map((x) => x.ok)).toEqual([false, false, false, false])
    expect(branchNames()).toEqual(['here', 'main'])
    expect(existsSync(repo)).toBe(true)
  })
})
