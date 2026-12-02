// The only code that deletes local branches and worktrees. `scanCleanup` builds the preview and changes nothing.
// `runCleanup` removes what the user ticked: right before each item it reads the repository again, judges that item
// with the same rules, and skips it when anything no longer matches what the preview showed.
//
// It never forces a worktree removal, never touches a remote, and never removes the current or default branch, the
// main or current worktree, or a worktree that is locked or open in an app window.

import { existsSync, promises as fs, realpathSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { CliError, gh, git } from './cli'
import { parseStatus, parseWorktrees } from './parsers'
import type { CleanupChoice, CleanupItem, CleanupResult, CleanupScan, Worktree } from '../shared/api'

export interface MergedPr {
  number: number
  headRefName: string
  headRefOid: string
  baseRefName: string
}

export interface CleanupDeps {
  /** Folders that are open in an app window. Asked again before every removal. */
  openPaths: () => Promise<string[]>
  mergedPrs?: (cwd: string) => Promise<MergedPr[]>
}

const PR_LIMIT = 1000

async function ghMergedPrs(cwd: string): Promise<MergedPr[]> {
  const { stdout } = await gh(cwd, ['pr', 'list', '--state', 'merged', '--limit', String(PR_LIMIT), '--json', 'number,headRefName,headRefOid,baseRefName'], {
    timeoutMs: 60_000
  })
  return JSON.parse(stdout) as MergedPr[]
}

interface Prs {
  list: MergedPr[]
  warning: string | null
}

async function loadPrs(cwd: string, deps: CleanupDeps): Promise<Prs> {
  try {
    return { list: await (deps.mergedPrs ?? ghMergedPrs)(cwd), warning: null }
  } catch (e) {
    const detail = (e instanceof Error ? e.message : String(e)).split('\n')[0]
    return { list: [], warning: `Merged pull requests could not be checked, so squash-merged branches may be missing: ${detail}` }
  }
}

/** git's own words are matched below ("[gone]", "was abc1234"), so they must not be translated. */
const plain = { env: { LC_ALL: 'C' } }

/** The same folder can be spelled with a short 8.3 name, another casing or through a link. */
function real(path: string): string {
  let p: string
  try {
    p = realpathSync.native(path)
  } catch {
    p = resolve(path)
  }
  return process.platform === 'win32' ? p.toLowerCase() : p
}

const within = (child: string, parent: string): boolean => child === parent || child.startsWith(parent.endsWith(sep) ? parent : parent + sep)

interface LocalRef {
  name: string
  oid: string
  upstream: string
  gone: boolean
}

interface Tree extends Worktree {
  headOid: string
  /** A rebase, merge, cherry-pick, revert or bisect is going on. */
  operation: boolean
  /** Branch that operation will return to: in use although it is not checked out. */
  operationBranch: string | null
}

interface Snapshot {
  cwd: string
  trees: Tree[]
  refs: Map<string, LocalRef>
  /** Short name of the default branch, like `main`. */
  defaultName: string | null
  /** Full refs that hold the default branch: the remote-tracking one and the local one, as far as they exist. */
  defaultRefs: string[]
  /** For each local branch that is merged by history: the first default ref that contains it. */
  mergedInto: Map<string, string>
  /** Commits on the first-parent line of the default refs: where new branches usually start. */
  mainLine: Set<string>
  protected: Set<string>
  currentBranch: string | null
  prs: MergedPr[]
  open: string[]
  /** Filled by `unconfirmedBranches` when first needed. */
  unconfirmed?: Promise<LocalRef[]>
}

const shortRef = (ref: string): string => ref.replace(/^refs\/(heads|remotes)\//, '')

async function refExists(cwd: string, ref: string): Promise<boolean> {
  try {
    await git(cwd, ['show-ref', '--verify', '--quiet', ref])
    return true
  } catch {
    return false
  }
}

async function findDefault(cwd: string): Promise<{ name: string | null; refs: string[] }> {
  let name: string | null = null
  try {
    const target = (await git(cwd, ['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD'])).stdout.trim()
    name = target.replace(/^refs\/remotes\/origin\//, '') || null
  } catch {
    // origin/HEAD is not set: guess below
  }
  for (const guess of name ? [name] : ['main', 'master']) {
    const refs: string[] = []
    for (const ref of [`refs/remotes/origin/${guess}`, `refs/heads/${guess}`]) if (await refExists(cwd, ref)) refs.push(ref)
    if (refs.length) return { name: guess, refs }
  }
  return { name, refs: [] }
}

async function readFileOrEmpty(path: string): Promise<string> {
  return (await fs.readFile(path, 'utf8').catch(() => '')).trim()
}

type OperationState = Pick<Tree, 'operation' | 'operationBranch'>

/** git's folder for a linked worktree (`.git/worktrees/<name>`), found without using the worktree's own folder. */
async function adminDir(commonDir: string, path: string): Promise<string> {
  const base = join(commonDir, 'worktrees')
  for (const name of await fs.readdir(base)) {
    const dir = join(base, name)
    // `gitdir` names the worktree's .git file, relative to this folder in some setups.
    const link = await readFileOrEmpty(join(dir, 'gitdir'))
    if (link && real(dirname(resolve(dir, link))) === real(path)) return dir
  }
  throw new Error(`git has no record of ${path}`)
}

async function operationState(gitDir: string): Promise<OperationState> {
  const markers = ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'BISECT_LOG', 'rebase-merge', 'rebase-apply', 'sequencer']
  const operation = markers.some((m) => existsSync(join(gitDir, m)))
  if (!operation) return { operation, operationBranch: null }
  for (const file of ['rebase-merge/head-name', 'rebase-apply/head-name', 'BISECT_START']) {
    const text = await readFileOrEmpty(join(gitDir, file))
    if (text) return { operation, operationBranch: text.replace(/^refs\/heads\//, '') }
  }
  return { operation, operationBranch: null }
}

async function gitCommonDir(cwd: string): Promise<string> {
  return (await git(cwd, ['rev-parse', '--path-format=absolute', '--git-common-dir'])).stdout.trim()
}

async function readTrees(cwd: string): Promise<Tree[]> {
  const { stdout } = await git(cwd, ['worktree', 'list', '--porcelain', '-z'])
  // The full HEAD of each entry, in the same order (`parseWorktrees` keeps only the short one).
  const oids: string[] = []
  for (const token of stdout.split('\0')) {
    if (token.startsWith('worktree ')) oids.push('')
    else if (token.startsWith('HEAD ')) oids[oids.length - 1] = token.slice(5)
  }
  const here = real(cwd)
  const commonDir = await gitCommonDir(cwd)
  return Promise.all(
    parseWorktrees(stdout).map(async (w, i): Promise<Tree> => {
      const path = resolve(w.path)
      // An unreadable state counts as busy: better to keep a worktree than to guess.
      // The main worktree's folder is where git itself lives, so it has no record under `worktrees`.
      const gitDir =
        !w.isMain && (w.prunable || !existsSync(path))
          ? adminDir(commonDir, path)
          : git(path, ['rev-parse', '--absolute-git-dir']).then((r) => r.stdout.trim())
      const state = await gitDir.then(operationState).catch(() => ({ operation: true, operationBranch: null }))
      return { ...w, path, isCurrent: real(path) === here, headOid: oids[i] ?? '', ...state }
    })
  )
}

async function snapshot(cwd: string, prs: MergedPr[], deps: CleanupDeps): Promise<Snapshot> {
  const [trees, refOut, def, open] = await Promise.all([
    readTrees(cwd),
    git(cwd, ['for-each-ref', '--format=%(refname)%1f%(objectname)%1f%(upstream:short)%1f%(upstream:track)%1f%(symref)', 'refs/heads'], plain),
    findDefault(cwd),
    deps.openPaths()
  ])
  const refs = new Map<string, LocalRef>()
  for (const line of refOut.stdout.split('\n')) {
    if (!line) continue
    const [ref, oid, upstream, track, symref] = line.split('\x1f')
    if (symref) continue
    const name = ref.replace(/^refs\/heads\//, '')
    refs.set(name, { name, oid, upstream, gone: track === '[gone]' })
  }
  const mergedInto = new Map<string, string>()
  for (const target of def.refs) {
    const { stdout } = await git(cwd, ['for-each-ref', `--merged=${target}`, '--format=%(refname)', 'refs/heads'])
    for (const ref of stdout.split('\n').filter(Boolean)) {
      const name = ref.replace(/^refs\/heads\//, '')
      if (!mergedInto.has(name)) mergedInto.set(name, target)
    }
  }
  const mainLine = new Set<string>()
  if (def.refs.length) {
    const { stdout } = await git(cwd, ['rev-list', '--first-parent', ...def.refs, '--'])
    for (const oid of stdout.split('\n')) if (oid) mainLine.add(oid)
  }
  // main and master stay even when another branch is the default.
  const protectedNames = new Set(['main', 'master', ...(def.name ? [def.name] : [])])
  const currentBranch = trees.find((t) => t.isCurrent)?.branch ?? null
  return {
    cwd,
    trees,
    refs,
    defaultName: def.name,
    defaultRefs: def.refs,
    mergedInto,
    mainLine,
    protected: protectedNames,
    currentBranch,
    prs,
    open: open.map(real)
  }
}

interface Proof {
  reason: string
  proven: boolean
  /** Nothing is lost by removing it, but it may be new work that has not started yet: not ticked. */
  untouched?: boolean
}

const UNTOUCHED =
  'It may be new work that has not started yet: by history, a branch without commits of its own can look like one merged by fast-forward'

const prAt = (s: Snapshot, oid: string, names: string[]): MergedPr | undefined => {
  const at = s.prs.filter((p) => p.headRefOid === oid)
  // The same commit can be the head of several merged PRs: one into the default branch counts most.
  const rank = (p: MergedPr) => (p.baseRefName === s.defaultName ? 2 : 0) + (names.includes(p.headRefName) ? 1 : 0)
  return at.sort((a, b) => rank(b) - rank(a))[0]
}

function prProof(s: Snapshot, pr: MergedPr): Proof {
  return pr.baseRefName === s.defaultName
    ? { proven: true, reason: `PR #${pr.number} is merged, and this is the commit that was merged` }
    : { proven: false, reason: `PR #${pr.number} was merged into ${pr.baseRefName}, not into the default branch` }
}

/** Why a branch counts as unused, or null when it does not. */
async function branchProof(s: Snapshot, ref: LocalRef): Promise<Proof | null> {
  const target = s.mergedInto.get(ref.name)
  if (target) {
    const tip = (await git(s.cwd, ['rev-parse', target])).stdout.trim()
    return {
      proven: true,
      // A merged pull request of exactly this commit shows that there was work, and that it is done.
      untouched: s.mainLine.has(ref.oid) && prAt(s, ref.oid, [ref.name])?.baseRefName !== s.defaultName,
      reason: tip === ref.oid ? `No commits of its own: it is at the same commit as ${shortRef(target)}` : `Merged into ${shortRef(target)}`
    }
  }
  const remoteName = ref.upstream.slice(ref.upstream.indexOf('/') + 1)
  const pr = prAt(s, ref.oid, [ref.name, remoteName])
  if (pr) {
    const proof = prProof(s, pr)
    if (proof.proven || !ref.gone) return proof
    return { proven: false, reason: `${proof.reason}. Its upstream ${ref.upstream} is gone` }
  }
  if (!ref.gone) return null
  const other = s.prs.find((p) => p.headRefName === ref.name || p.headRefName === remoteName)
  return {
    proven: false,
    reason:
      `Its upstream ${ref.upstream} is gone, which does not prove that the work is merged` +
      (other ? `. PR #${other.number} of this name was merged, but from another commit` : '')
  }
}

/** Commits of `oid` that no remote-tracking branch, tag or local branch other than the `without` ones holds. */
async function onlyOn(cwd: string, oid: string, without: string[]): Promise<number> {
  const exclude = without.map((name) => `--exclude=${name}`)
  const { stdout } = await git(cwd, ['rev-list', '--count', oid, '--not', ...exclude, '--branches', '--remotes', '--tags', '--'])
  return Number(stdout.trim())
}

/** The branches that can be deleted although their work is not confirmed as merged. */
function unconfirmedBranches(s: Snapshot): Promise<LocalRef[]> {
  return (s.unconfirmed ??= (async () => {
    const list: LocalRef[] = []
    for (const ref of s.refs.values()) {
      if (s.protected.has(ref.name) || ref.name === s.currentBranch) continue
      if (s.trees.some((t) => t.branch === ref.name && (t.isMain || t.isCurrent))) continue
      const proof = await branchProof(s, ref)
      if (proof && !proof.proven) list.push(ref)
    }
    return list
  })())
}

async function mergeBase(cwd: string, a: string, b: string): Promise<string | null> {
  try {
    return (await git(cwd, ['merge-base', a, b])).stdout.trim()
  } catch (e) {
    if (e instanceof CliError && e.exitCode === 1) return null
    throw e
  }
}

/**
 * What deleting an unconfirmed branch can discard. Other unconfirmed branches can be deleted in the same run, so
 * commits that only they also hold are named too: counting those as safe would hide the loss of all of them together.
 */
async function lossWarnings(s: Snapshot, ref: LocalRef): Promise<string[]> {
  const unconfirmed = await unconfirmedBranches(s)
  const names = unconfirmed.map((r) => r.name)
  const alone = await onlyOn(s.cwd, ref.oid, [ref.name])
  const shared = (await onlyOn(s.cwd, ref.oid, names)) - alone
  const warnings: string[] = []
  if (alone > 0) {
    warnings.push(`${alone} commit${alone === 1 ? ' is' : 's are'} on no other branch or tag: deleting it discards ${alone === 1 ? 'it' : 'them'}`)
  }
  if (shared > 0) {
    const sharers: string[] = []
    for (const other of unconfirmed) {
      if (other.name === ref.name) continue
      const base = await mergeBase(s.cwd, ref.oid, other.oid)
      if (base && (await onlyOn(s.cwd, base, names)) > 0) sharers.push(other.name)
    }
    warnings.push(
      `${shared} commit${shared === 1 ? ' is' : 's are'} kept only by this and other unconfirmed branches (${sharers.join(', ')}): ` +
        `deleting every branch that holds ${shared === 1 ? 'it discards it' : 'them discards them'}`
    )
  }
  return warnings
}

async function isAncestor(cwd: string, oid: string, ref: string): Promise<boolean> {
  try {
    await git(cwd, ['merge-base', '--is-ancestor', oid, ref])
    return true
  } catch (e) {
    if (e instanceof CliError && e.exitCode === 1) return false
    throw e
  }
}

/**
 * A folder link (junction or directory symlink) in the worktree that points outside it. Some versions of Git for Windows
 * follow these when they remove a worktree and delete the files at the other end.
 */
async function outsideLink(root: string): Promise<string | null> {
  const base = real(root)
  const todo = [root]
  while (todo.length) {
    const dir = todo.pop()!
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) todo.push(path)
      else if (entry.isSymbolicLink()) {
        const target = await fs.stat(path).catch(() => null)
        if (target?.isDirectory() && !within(real(path), base)) return relative(root, path)
      }
    }
  }
  return null
}

/** Why this worktree must not be removed, looking at its files. */
async function dirtyReason(path: string): Promise<string | null> {
  // The flags beat the user's config: status.showUntrackedFiles=no would otherwise hide new files.
  const status = parseStatus(
    (await git(path, ['status', '--porcelain=v2', '-z', '--branch', '--untracked-files=all', '--ignore-submodules=none'])).stdout
  )
  if (status.files.length) return `It has ${status.files.length} uncommitted or untracked file${status.files.length === 1 ? '' : 's'}`
  // `git status` says nothing about edits to files marked assume-unchanged (a lower case tag) or skip-worktree (S).
  const tagged = (await git(path, ['ls-files', '-v', '-z'])).stdout.split('\0')
  const hidden = tagged.find((line) => /^[a-zS] /.test(line) && existsSync(join(path, line.slice(2))))
  if (hidden) return `git status is told to ignore changes to ${hidden.slice(2)} (assume-unchanged or skip-worktree)`
  const link = await outsideLink(path)
  if (link) return `It has a folder link that points outside it (${link}). Remove the link first`
  return null
}

async function ignoredWarning(path: string): Promise<string | null> {
  const { stdout } = await git(path, ['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory'])
  const entries = stdout.split('\0').filter(Boolean)
  if (!entries.length) return null
  const shown = entries.slice(0, 5).join(', ')
  const more = entries.length > 5 ? ` and ${entries.length - 5} more` : ''
  return `Ignored files are deleted with the folder and cannot be restored: ${shown}${more}`
}

const CLAUDE_FOLDER = /[\\/]\.claude[\\/]worktrees[\\/]/i

/** A linked worktree as a cleanup candidate, or null when it is not unused (or never removable: main and current). */
async function judgeTree(s: Snapshot, tree: Tree): Promise<CleanupItem | null> {
  if (tree.isMain || tree.isCurrent) return null
  const gone = tree.prunable
  let proof: Proof | null = null
  const ref = tree.branch ? s.refs.get(tree.branch) : undefined
  if (ref && !s.protected.has(ref.name) && ref.name !== s.currentBranch) {
    const branch = await branchProof(s, ref)
    if (branch) proof = { ...branch, reason: `Its branch ${ref.name}: ${branch.reason}` }
  } else if (!tree.branch && !gone) {
    let target: string | null = null
    for (const r of s.defaultRefs) {
      if (await isAncestor(s.cwd, tree.headOid, r)) {
        target = r
        break
      }
    }
    const pr = prAt(s, tree.headOid, [])
    if (target) {
      const untouched = s.mainLine.has(tree.headOid) && pr?.baseRefName !== s.defaultName
      proof = { proven: true, untouched, reason: `Detached at a commit that is in ${shortRef(target)}` }
    } else if (pr) proof = prProof(s, pr)
  }
  // Without a usable folder a worktree is only a record in git, which is unused whatever its branch is.
  const broken = gone && existsSync(tree.path)
  if (gone) {
    const reason = broken ? 'Git can no longer use its folder' : 'Its folder no longer exists, so only the record in git is left'
    proof = { proven: true, reason }
  }
  if (!proof) return null

  const warnings: string[] = []
  let blocked: string | null = null
  const here = real(tree.path)
  if (tree.locked) blocked = 'It is locked'
  else if (s.open.some((p) => within(p, here))) blocked = 'It is open in an app window'
  else if (s.trees.some((t) => t !== tree && within(real(t.path), here))) blocked = 'Another worktree is inside its folder'
  else if (broken) blocked = 'Its folder is still there, but its .git file is missing or broken, so its files cannot be checked'
  // Also without a folder: git's record holds the state, and removing the record would lose it.
  else if (tree.operation) blocked = 'A rebase, merge, cherry-pick, revert or bisect is in progress in it'
  else if (gone) {
    // Only git's record is left. A detached HEAD in it may be the last thing that points at its commits.
    if (!tree.branch && (await onlyOn(s.cwd, tree.headOid, [])) > 0) blocked = 'Its detached HEAD has commits that nothing else points at'
    warnings.push('If you moved the folder, or it is on a drive that is not connected, keep this')
  } else {
    try {
      blocked = await dirtyReason(tree.path)
      if (!blocked) {
        const ignored = await ignoredWarning(tree.path)
        if (ignored) warnings.push(ignored)
      }
    } catch (e) {
      blocked = `Its state could not be read: ${(e instanceof Error ? e.message : String(e)).split('\n')[0]}`
    }
  }
  const claude = CLAUDE_FOLDER.test(tree.path)
  if (claude) warnings.push('It may be in use by a Claude session (.claude/worktrees)')
  const { proven, reason, untouched } = proof
  if (untouched) warnings.push(UNTOUCHED)
  return {
    kind: 'worktree',
    id: tree.path,
    branch: tree.branch,
    sha: tree.headOid,
    reason,
    proven,
    // A missing parent folder looks more like an unplugged drive than like a deleted worktree.
    preselected: proven && !untouched && !blocked && !claude &&(!gone || existsSync(dirname(tree.path))),
    blocked,
    warnings,
    requires: []
  }
}

/** A local branch as a cleanup candidate, or null when it is not unused (or never removable: current and default). */
async function judgeBranch(s: Snapshot, ref: LocalRef): Promise<CleanupItem | null> {
  if (s.protected.has(ref.name) || ref.name === s.currentBranch) return null
  const users = s.trees.filter((t) => t.branch === ref.name)
  if (users.some((t) => t.isMain || t.isCurrent)) return null
  const proof = await branchProof(s, ref)
  if (!proof) return null

  const warnings: string[] = []
  let blocked: string | null = null
  let preselected = proof.proven && !proof.untouched
  if (proof.untouched) warnings.push(UNTOUCHED)
  const rebasing = s.trees.find((t) => t.operationBranch === ref.name)
  if (rebasing) blocked = `A rebase or bisect of it is in progress in ${rebasing.path}`
  for (const tree of users) {
    const item = await judgeTree(s, tree)
    if (!item || item.blocked) blocked ??= `It is checked out in ${tree.path}, which is kept`
    if (!item?.preselected) preselected = false
  }
  if (!proof.proven) warnings.push(...(await lossWarnings(s, ref)))
  return {
    kind: 'branch',
    id: ref.name,
    branch: ref.name,
    sha: ref.oid,
    reason: proof.reason,
    proven: proof.proven,
    preselected: preselected && !blocked,
    blocked,
    warnings,
    requires: users.map((t) => t.path)
  }
}

export async function scanCleanup(cwd: string, deps: CleanupDeps): Promise<CleanupScan> {
  const prs = await loadPrs(cwd, deps)
  const s = await snapshot(cwd, prs.list, deps)
  const items: CleanupItem[] = []
  // One at a time: a repository can have many of these, and each takes a few git processes.
  for (const tree of s.trees) {
    const item = await judgeTree(s, tree)
    if (item) items.push(item)
  }
  for (const ref of s.refs.values()) {
    const item = await judgeBranch(s, ref)
    if (item) items.push(item)
  }
  const warnings: string[] = []
  if (!s.defaultRefs.length) warnings.push('No default branch was found, so nothing counts as merged into it.')
  if (prs.warning) warnings.push(prs.warning)
  if (prs.list.length >= PR_LIMIT) warnings.push(`Only the last ${PR_LIMIT} merged pull requests were checked.`)
  const target = s.defaultRefs[0]
  return { defaultBranch: target ? shortRef(target) : null, items, warnings }
}

async function removeTree(cwd: string, item: CleanupItem): Promise<string> {
  // No --force: git itself refuses a worktree with changes. The config makes that check see untracked files too.
  await git(cwd, ['-c', 'status.showUntrackedFiles=normal', 'worktree', 'remove', item.id], { timeoutMs: 120_000 })
  return existsSync(item.id) ? `Removed from git, but some files are left in ${item.id}` : 'Worktree removed'
}

async function deleteBranch(cwd: string, item: CleanupItem): Promise<string> {
  // -D because git's own "is it merged" test looks at HEAD and does not see squash merges; the proof was checked above.
  // Unlike `update-ref -d` it refuses a branch that any worktree is using.
  const { stdout } = await git(cwd, ['branch', '-D', '--', item.id], plain)
  const was = /\(was ([0-9a-f]+)\)/.exec(stdout)?.[1]
  if (was && !item.sha.startsWith(was)) {
    await git(cwd, ['branch', '--', item.id, was])
    throw new Error('It got a new commit while it was being deleted. It was put back')
  }
  return `Branch deleted (was ${item.sha.slice(0, 10)}; \`git branch <name> ${item.sha.slice(0, 10)}\` brings it back while git still has the commit)`
}

async function removeOne(cwd: string, choice: CleanupChoice, prs: MergedPr[], deps: CleanupDeps): Promise<string> {
  const s = await snapshot(cwd, prs, deps)
  let item: CleanupItem | null = null
  if (choice.kind === 'worktree') {
    const tree = s.trees.find((t) => t.path === choice.id)
    if (tree) item = await judgeTree(s, tree)
  } else {
    const ref = s.refs.get(choice.id)
    if (ref) item = await judgeBranch(s, ref)
  }
  if (!item) throw new Error('Skipped: it is gone, or it no longer counts as unused')
  if (item.blocked) throw new Error(`Skipped: ${item.blocked}`)
  if (item.sha !== choice.sha || item.branch !== choice.branch) throw new Error('Skipped: it changed since the preview. Scan again')
  if (choice.proven && !item.proven) throw new Error(`Skipped: it is no longer certain that the work is merged. ${item.reason}`)
  if (item.requires.length) throw new Error(`Skipped: it is still checked out in ${item.requires.join(', ')}`)
  return item.kind === 'worktree' ? removeTree(cwd, item) : deleteBranch(cwd, item)
}

// One clean-up per repository folder at a time.
const busy = new Set<string>()

export async function runCleanup(cwd: string, choices: CleanupChoice[], deps: CleanupDeps): Promise<CleanupResult[]> {
  if (!Array.isArray(choices) || choices.some((c) => !c || (c.kind !== 'worktree' && c.kind !== 'branch') || typeof c.id !== 'string')) {
    throw new Error('Invalid selection')
  }
  const key = real(await gitCommonDir(cwd))
  if (busy.has(key)) throw new Error('A clean-up of this repository is already running')
  busy.add(key)
  try {
    // Asked once per run: a merged pull request stays merged, and the branch tips are compared again for every item.
    const prs = await loadPrs(cwd, deps)
    const results: CleanupResult[] = []
    // Worktrees first: a branch can only go once nothing has it checked out.
    const ordered = [...choices].sort((a, b) => Number(a.kind === 'branch') - Number(b.kind === 'branch'))
    for (const choice of ordered) {
      const { kind, id } = choice
      try {
        results.push({ kind, id, ok: true, message: await removeOne(cwd, choice, prs.list, deps) })
      } catch (e) {
        results.push({ kind, id, ok: false, message: e instanceof Error ? e.message : String(e) })
      }
    }
    return results
  } finally {
    busy.delete(key)
  }
}
