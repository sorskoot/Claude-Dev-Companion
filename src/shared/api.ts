// Shared contract between main, preload and renderer. Types only plus the method-name list.

export interface Health {
  git: string | null
  gh: string | null
  ghAuth: boolean
  ghUser: string | null
}

export interface WorkspaceInfo {
  /** Absolute path (git top-level when the folder is inside a repo). */
  path: string
  name: string
  isGit: boolean
  /** Token used in cdc:// URLs to address files of this workspace. */
  token: string
}

export type ChangeStatus = 'A' | 'M' | 'D' | 'R' | 'U' | '?'

export interface ChangedFile {
  path: string
  oldPath?: string
  status: ChangeStatus
  staged: boolean
  unstaged: boolean
}

export interface StatusResult {
  /** Branch name, or null when detached. */
  branch: string | null
  /** Short commit id (useful when detached). */
  oid: string
  upstream: string | null
  ahead: number
  behind: number
  files: ChangedFile[]
}

export interface Branch {
  name: string
  isCurrent: boolean
  isRemote: boolean
  upstream: string | null
  track: string
  sha: string
  date: string
  subject: string
  /** Checked out in another worktree (path), if any. */
  otherWorktree: string | null
}

export interface Commit {
  hash: string
  short: string
  author: string
  date: string
  subject: string
  refs: string[]
}

export interface DiffFile {
  path: string
  oldPath?: string
  status: ChangeStatus
}

export interface DiffFiles {
  base: string
  head: string
  files: DiffFile[]
}

/** Describes one file comparison done through git. head === 'WORKTREE' means the file on disk. */
export interface GitSource {
  base: string
  head: string
  path: string
  oldPath?: string
  status: ChangeStatus
}

export interface FileSides {
  original: string
  modified: string
  binary: boolean
}

/** Both versions of an image or 3D model as data: URLs. null = that side does not exist (added or deleted file). */
export interface FileBlobs {
  original: string | null
  modified: string | null
}

export interface Worktree {
  path: string
  /** Checked-out branch, or null when detached. */
  branch: string | null
  head: string
  isMain: boolean
  /** This is the folder the window has open. */
  isCurrent: boolean
  locked: boolean
  prunable: boolean
  /** Uncommitted changes (null when the folder could not be read). */
  changes: number | null
  upstream: string | null
  ahead: number
  behind: number
}

/** One local branch or linked worktree that looks unused (File > Clean Up Branches and Worktrees). */
export interface CleanupItem {
  kind: 'worktree' | 'branch'
  /** Worktree: its folder. Branch: its name. */
  id: string
  /** The branch, or null for a detached worktree. */
  branch: string | null
  /** Full commit id of the branch tip or the worktree HEAD. Nothing is removed when it has changed since. */
  sha: string
  /** Why it counts as unused. */
  reason: string
  /** The work is known to be merged into the default branch (for a prunable worktree: nothing is lost). */
  proven: boolean
  /** Ticked when the preview opens. */
  preselected: boolean
  /** Why it is kept and cannot be selected, or null. */
  blocked: string | null
  warnings: string[]
  /** Branch only: worktrees that have it checked out. They must be removed first. */
  requires: string[]
}

export interface CleanupScan {
  /** What "merged" was checked against, like `origin/main`, or null when no default branch was found. */
  defaultBranch: string | null
  items: CleanupItem[]
  warnings: string[]
}

/** What the user ticked, with what the preview showed for it. */
export type CleanupChoice = Pick<CleanupItem, 'kind' | 'id' | 'branch' | 'sha' | 'proven'>

export interface CleanupResult {
  kind: CleanupItem['kind']
  id: string
  ok: boolean
  message: string
}

export interface PrSummary {
  number: number
  title: string
  author: string
  headRefName: string
  baseRefName: string
  isDraft: boolean
  updatedAt: string
  url: string
  reviewDecision: string
  /** GitHub's mergeable state: MERGEABLE, CONFLICTING or UNKNOWN (still being computed). */
  mergeable: string
  /** Logins asked for a review that have not reviewed yet. Team requests are left out. */
  reviewRequests: string[]
  /** Logins that submitted a review. The author shows up here too after replying in a review thread. */
  reviewedBy: string[]
}

/** `gh pr list` is asked for at most this many PRs; a list of this length may be cut off. */
export const PR_LIST_LIMIT = 100

export interface PrComment {
  author: string
  body: string
  createdAt: string
  url?: string
}

export interface PrReview {
  author: string
  state: string
  body: string
  createdAt: string
}

export interface PrThread {
  path: string
  line: number | null
  isResolved: boolean
  isOutdated: boolean
  comments: PrComment[]
}

export interface PrCheck {
  name: string
  state: string
  url: string
}

export interface PrFile {
  path: string
  additions: number
  deletions: number
}

/** One commit of a pull request, oldest first. */
export interface PrCommit {
  sha: string
  short: string
  author: string
  date: string
  /** First line of the message. */
  subject: string
}

export type MergeMethod = 'merge' | 'squash' | 'rebase'

/** What the repository allows when a PR is merged. */
export interface MergeSettings {
  /** The allowed merge methods only. */
  methods: MergeMethod[]
  /** Preselected in the confirmation; one of `methods`, or null when there are none. */
  defaultMethod: MergeMethod | null
  /** Your login has write access or more. */
  canMerge: boolean
  /** Repository setting: GitHub itself removes the head branch after a merge. */
  deleteBranchOnMerge: boolean
}

export interface ApproveRequest {
  number: number
  /** The head commit that was on screen. The approval is for this commit, and is refused when the PR has moved on. */
  headRefOid: string
  /** May be empty. */
  comment: string
}

export interface MergeRequest {
  number: number
  /** The head commit that was on screen: nothing else is merged. */
  headRefOid: string
  /** The base branch named in the confirmation. */
  baseRefName: string
  method: MergeMethod
}

/** GitHub's limit for the text of a review. */
export const PR_COMMENT_MAX = 65_536

export interface PrDetail {
  number: number
  title: string
  body: string
  author: string
  state: string
  isDraft: boolean
  url: string
  headRefName: string
  baseRefName: string
  reviewDecision: string
  mergeable: string
  /** GitHub's merge state: CLEAN, UNSTABLE, HAS_HOOKS, BLOCKED, BEHIND, DIRTY, DRAFT or UNKNOWN. */
  mergeStateStatus: string
  mergeSettings: MergeSettings
  createdAt: string
  labels: string[]
  additions: number
  deletions: number
  checks: PrCheck[]
  comments: PrComment[]
  reviews: PrReview[]
  threads: PrThread[]
  files: PrFile[]
  /** How many files the PR changes in all; more than `files.length` when GitHub's list is cut off (3000). */
  changedFiles: number
  /** Commit the PR head points at; a risk analysis of another commit is out of date. */
  headRefOid: string
  /** The head branch lives in another repository (a fork). */
  isCrossRepository: boolean
}

export type PrRiskLevel = 'high' | 'medium' | 'low'

export interface PrRiskFile {
  level: PrRiskLevel
  /** One sentence: what a reviewer should look at, or why it is safe to skim. */
  reason: string
}

/** Claude's per-file risk/impact triage of a PR, saved per PR and head commit. */
export interface PrRiskResult {
  number: number
  headRefOid: string
  model: string
  createdAt: string
  /** Part of the diff was left out to fit the budget (big or generated files). */
  trimmed: boolean
  costUsd: number | null
  /** Keyed by file path; files Claude did not rate are missing. */
  files: Record<string, PrRiskFile>
}

export type PictureKind = 'components' | 'flow' | 'sequence' | 'states'
export type PictureShape = 'step' | 'decision' | 'store' | 'external'
/** What the PR does to a node or an arrow. 'context' = not touched, only there so the rest makes sense. */
export type PictureChange = 'added' | 'changed' | 'removed' | 'context'

export interface PictureGroup {
  id: string
  label: string
}

export interface PictureNode {
  /** Given by the app (n0, n1, ...), never Claude's own id. */
  id: string
  label: string
  /** Id of a group of the same view, or null. */
  group: string | null
  shape: PictureShape
  change: PictureChange
  /** Changed files of the PR this node was drawn from; only paths that are really in the PR. */
  files: string[]
  note: string
}

export interface PictureEdge {
  from: string
  to: string
  label: string
  change: PictureChange
}

/** One diagram, described and not drawn. In a sequence the nodes are the participants and the edges the messages in order. */
export interface PictureView {
  kind: PictureKind
  title: string
  /** One sentence: what to notice. */
  caption: string
  groups: PictureGroup[]
  nodes: PictureNode[]
  edges: PictureEdge[]
}

/** Claude's picture of a PR, saved per PR and head commit. No views is a valid answer; `reason` then says why. */
export interface PrPictureResult {
  number: number
  headRefOid: string
  model: string
  createdAt: string
  /** Part of the diff was left out to fit the budget (big or generated files). */
  trimmed: boolean
  costUsd: number | null
  summary: string
  reason: string
  views: PictureView[]
}

/** The GitHub repository that Help > Report a Bug / Suggest an Idea files issues in. */
export const FEEDBACK_REPO = 'sorskoot/Claude-Dev-Companion'
export type FeedbackKind = 'bug' | 'idea'

export type PackageManager = 'npm' | 'pnpm' | 'yarn' | 'bun'
export interface PackageScript {
  name: string
  /** What the script runs, as written in package.json. */
  command: string
}
/** A command line the user saved for a workspace folder (for projects without package.json scripts, like `aspire run`). */
export interface SavedCommand {
  id: string
  name: string
  command: string
}
/** What a terminal tab runs, besides a Claude session: a package.json script, or a saved command. */
export type RunTarget = { kind: 'script'; name: string } | { kind: 'command'; id: string }
export interface ScriptsInfo {
  /** The package manager that runs them. */
  manager: PackageManager
  scripts: PackageScript[]
  /** False when the workspace folder has no package.json. */
  hasPackageJson: boolean
}
export const FEEDBACK_TITLE_MAX = 200
export const FEEDBACK_BODY_MAX = 20_000

export interface Api {
  health(): Promise<Health>
  workspaceInfo(): Promise<WorkspaceInfo | null>
  recentWorkspaces(): Promise<string[]>
  pickFolder(): Promise<string | null>
  /** Opens the folder: in this window if it has no workspace yet, else a new (or the existing) window. */
  openWorkspace(path: string): Promise<void>
  newWindow(): Promise<void>
  openExternal(url: string): Promise<void>
  /** Opens a workspace file with its default app. */
  openPath(relPath: string): Promise<void>
  /** Reveal an existing workspace file in the system file manager. */
  revealFile(relPath: string): Promise<void>

  gitStatus(): Promise<StatusResult>
  gitBranches(): Promise<Branch[]>
  gitCheckout(name: string): Promise<void>
  gitFetch(): Promise<void>
  /** Fast-forward a local branch to its upstream (the current branch via pull, others via fetch). Never merges or rebases. */
  gitPull(name: string): Promise<void>
  gitDefaultBase(): Promise<string | null>
  /** Local branches and linked worktrees that look unused, with the reason. Changes nothing. */
  gitCleanupScan(): Promise<CleanupScan>
  /** DELETES local branches and worktrees. Only call after the user confirmed. Each one is checked again first. */
  gitCleanupRun(choices: CleanupChoice[]): Promise<CleanupResult[]>
  /** All worktrees of the repository, with their uncommitted/unpushed state. */
  gitWorktrees(): Promise<Worktree[]>
  /** Change this window to another worktree (ends its Claude sessions). 'focused' = it is open in another window, which was brought to the front. */
  switchWorkspace(path: string): Promise<'switched' | 'focused'>
  gitLog(ref: string | null, skip: number, count: number): Promise<Commit[]>
  gitCommitFiles(hash: string): Promise<DiffFiles>
  gitCompare(base: string, head: string, threeDot: boolean): Promise<DiffFiles>
  gitFileSides(src: GitSource): Promise<FileSides>
  /** Old and new version of an image or 3D model file. */
  gitFileBlobs(src: GitSource): Promise<FileBlobs>

  ghPrList(): Promise<PrSummary[]>
  ghPrDetail(number: number): Promise<PrDetail>
  ghPrFileSides(number: number, path: string): Promise<FileSides>
  /** The commits of a PR, oldest first. */
  ghPrCommits(number: number): Promise<PrCommit[]>
  /** Files one commit of the PR changed. Fetches the PR head into the local repo when the commit is not there yet. */
  ghPrCommitFiles(number: number, sha: string): Promise<DiffFiles>
  ghPrFileBlobs(number: number, path: string): Promise<FileBlobs>
  /** WRITES TO GITHUB: submit an approving review. Only call after the user confirmed. */
  ghPrApprove(request: ApproveRequest): Promise<void>
  /** WRITES TO GITHUB: merge the PR. Only call after the user confirmed. Never bypasses rules, auto-merges or deletes a branch. */
  ghPrMerge(request: MergeRequest): Promise<void>
  /** Check out the PR in this workspace, then open the folder in VS Code Insiders. */
  ghPrCheckoutInVsCode(number: number): Promise<void>
  /** The saved risk analysis of this PR (any commit; compare headRefOid), and whether one is running now. */
  ghPrRiskCached(number: number): Promise<{ result: PrRiskResult | null; running: boolean }>
  /** Run the risk analysis in the background with the headless Claude CLI (joins one already running for this PR). */
  ghPrRiskAnalyze(number: number): Promise<PrRiskResult>
  /** The saved picture of this PR (any commit; compare headRefOid), and whether one is being made now. */
  ghPrPictureCached(number: number): Promise<{ result: PrPictureResult | null; running: boolean }>
  /** Have the headless Claude CLI describe the PR as diagrams, in the background (joins a run already going for this PR). */
  ghPrPictureDraw(number: number): Promise<PrPictureResult>

  /** Ask where to save an exported picture (.svg, .png or .html) and write it. Returns the path, or null when cancelled. */
  saveExport(suggestedName: string, content: string, encoding: 'utf8' | 'base64'): Promise<string | null>
  /** Put a PNG (base64) on the clipboard as an image. */
  copyImage(pngBase64: string): Promise<void>
  /** File a bug or an idea as an issue on this app's own GitHub repository (through the gh CLI). Returns the issue URL. */
  createFeedbackIssue(kind: FeedbackKind, title: string, description: string): Promise<string>

  /** Start a Claude Code terminal session in the workspace folder. The caller picks the id (a UUID) and subscribes to output before calling, so no early output is lost. */
  termStart(id: string, cols: number, rows: number, run?: RunTarget): Promise<void>
  /** The scripts in the package.json of the workspace folder. */
  listScripts(): Promise<ScriptsInfo>
  /** The commands saved for this workspace folder. */
  listCommands(): Promise<SavedCommand[]>
  /** Save a command for this workspace folder (the name may be empty). Returns the whole list. */
  saveCommand(name: string, command: string): Promise<SavedCommand[]>
  /** Forget a saved command. Returns the whole list. */
  deleteCommand(id: string): Promise<SavedCommand[]>
  termWrite(id: string, data: string): Promise<void>
  termResize(id: string, cols: number, rows: number): Promise<void>
  termKill(id: string): Promise<void>

  listFiles(): Promise<string[]>
  readFile(relPath: string): Promise<string>
  /** Watch exactly these files (an empty list stops all). Changes arrive through onFileChanged. */
  watchFiles(relPaths: string[]): Promise<void>
}

export const API_METHODS = [
  'health',
  'workspaceInfo',
  'recentWorkspaces',
  'pickFolder',
  'openWorkspace',
  'newWindow',
  'openExternal',
  'openPath',
  'revealFile',
  'gitStatus',
  'gitBranches',
  'gitCheckout',
  'gitFetch',
  'gitPull',
  'gitDefaultBase',
  'gitCleanupScan',
  'gitCleanupRun',
  'gitWorktrees',
  'switchWorkspace',
  'gitLog',
  'gitCommitFiles',
  'gitCompare',
  'gitFileSides',
  'gitFileBlobs',
  'ghPrList',
  'ghPrDetail',
  'ghPrFileSides',
  'ghPrCommits',
  'ghPrCommitFiles',
  'ghPrFileBlobs',
  'ghPrApprove',
  'ghPrMerge',
  'ghPrCheckoutInVsCode',
  'ghPrRiskCached',
  'ghPrRiskAnalyze',
  'ghPrPictureCached',
  'ghPrPictureDraw',
  'saveExport',
  'copyImage',
  'createFeedbackIssue',
  'termStart',
  'listScripts',
  'listCommands',
  'saveCommand',
  'deleteCommand',
  'termWrite',
  'termResize',
  'termKill',
  'listFiles',
  'readFile',
  'watchFiles'
] as const satisfies readonly (keyof Api)[]

export interface Events {
  /** Subscribe to changes of the watched files. Returns an unsubscribe function. */
  onFileChanged(cb: (relPath: string) => void): () => void
  onTermData(cb: (id: string, data: string) => void): () => void
  onTermExit(cb: (id: string, exitCode: number) => void): () => void
  /** The Help menu asked for the bug / idea dialog. */
  onFeedback(cb: (kind: FeedbackKind) => void): () => void
  /** The Run menu asked for the list of package.json scripts. */
  onScripts(cb: () => void): () => void
  /** The File menu asked for the clean-up of branches and worktrees. */
  onCleanup(cb: () => void): () => void
}

export const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'
export const WORKTREE = 'WORKTREE'
