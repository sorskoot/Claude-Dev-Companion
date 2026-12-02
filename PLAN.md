# Claude Dev Companion: Build Plan

Windows tool for working with Claude Code. Wraps the `git` and `gh` CLIs so you do not need several separate apps for one feature each.
The POC (M1 to M4) is built and in daily use; see the status below. The original ideas list (workspace, multiple windows, basic git, PR comments, HTML and MD preview) is section 2.
New ideas are in [section 9](#9-ideas-to-make-it-more-useful). The PR picture (a visual summary of a pull request) is worked out
and built in [section 10](#10-pr-picture-a-visual-summary-of-a-pull-request).

## Status (27 November 2026)

Checked against the code in `src/`. `npm test` runs 235 tests in 27 files, all green (counted 27 November 2026). The project is a git repo on GitHub (`sorskoot/Claude-Dev-Companion`).
Legend: **Done** = works as planned, **Partly** = usable but with gaps (listed at the step), **Open** = not started.

| Step | State | In short |
|---|---|---|
| 1 Scaffold | Done | electron-vite + Vue 3 + TypeScript, secure window defaults. No ESLint/Prettier, no `package` script |
| 2 IPC contract and CLI runner | Done | `src/shared/api.ts`, `src/main/cli.ts`, health banner. No path override, no tests for the runner itself |
| 3 Workspaces and windows | Done | Open folder, one workspace per window, recent list, start screen, folder as argument. Window size/position not remembered |
| 4 Branches and checkout | Done | List, filter, checkout, fetch. Extra: fast-forward pull, worktree switcher |
| 5 Changes and compare | Done | Uncommitted, compare two branches, Monaco diff. Extra: "Branch vs base" view. No tags/commits in the pickers |
| 6 Commits | Partly | Paged list with decorations, files and diff per commit. No text/author filter, no full commit message |
| 7 Pull requests | Mostly done | List, detail, checks, reviews, conversation, review threads (inline in the diff), file diffs, risk analysis, "Handle with Claude", filters (mine, to review), pinning, ordered by last update, images in descriptions (also from private repos) |
| 8 Markdown preview | Partly | Rendered, sanitized, live reload, relative links/images, find in page (Ctrl+F). No code highlighting, no task lists |
| 9 HTML preview | Done | Sandboxed iframe on the `cdc://` protocol, scripts toggle, live reload, find in page. No back/forward |
| 10 Shell and polish | Partly | Sidebar, top bar, resizable splitter, editor-style tabs (restored after a restart). No quick-open, no settings, dark theme only |
| 11 Testing and hardening | Partly | Parser tests, git integration tests on throwaway repos. No gh fixtures, no Playwright smoke tests, no security tests |
| 12 Packaging | Partly | `npm run pack` builds an unpacked app folder with electron-builder (`node-pty` unpacked), `npm run dist` a portable exe. No installer, no Explorer integration |

**Built outside the original plan**

- **Notes for Claude**: in any diff (local changes, commit, compare, PR file) a gutter **+** (or right-click, "Add note for Claude")
  puts a note under a line or range, like a review comment. A bar above the tabs counts and lists the notes and has **Send to Claude**:
  one prompt per session, grouped per file, with line, code and how Claude finds that version of the file. Not sent by itself;
  sent notes are removed; unsent notes are kept per workspace folder. Nothing goes to GitHub.
- **Review threads inline in the diff** for PR files, and **Handle with Claude** on a thread: opens a new session with a prompt to
  read the comment, fix it, commit, push, reply and resolve.
- **Help menu: report a bug or suggest an idea** (22 November 2026): Help > Report a Bug... / Suggest an Idea... opens a dialog
  (also on the start screen) with Bug/Idea, a title and a description. It files a public issue on this project's own repository
  (`FEEDBACK_REPO` in `shared/api.ts`) with `gh issue create`, using the `gh` login, label `bug` or `enhancement` (the issue is still
  created when a label is missing). The body ends with the app version and Windows version. Ctrl+Enter sends; on success an
  "Open issue" button opens it. Help also has "View Issues on GitHub". Code: `main/feedback.ts`, `FeedbackDialog.vue`. Not tried
  yet: a real issue filed from the built app.
- **Images and 3D models as tabs**: an image opens in a tab, with a before/after viewer for a changed image; glTF/GLB, OBJ and FBX
  models open in a 3D viewer tab (`ImageView.vue`, `ModelView.vue`, `three`). Images in PR descriptions, also from private
  repos, show and open in a popup (`ghImage.ts`).
- **PR picture** (20 November 2026, [section 10](#10-pr-picture-a-visual-summary-of-a-pull-request)): a change map under the PR
  header (kinds of files and folders, from the file list) and a **Picture** section where Claude describes the change as up to
  three diagrams (components, flow, sequence, states) that the app draws as SVG. Headless (`claude -p`, Sonnet, diff piped in, no
  tools), saved per PR in `pr-picture/`. A docs-only PR gets no picture and no Claude run. Copy image, Save SVG, Save as page.
- **PR risk analysis**: Claude rates every changed file High / Med / Low for risk and impact, headless (`claude -p`, Haiku, diff
  piped in, no tools). Saved per PR in `pr-risk/` in the user data folder; marked out of date when the PR gets new commits.
- **Claude sessions start on Sonnet** (`claude --model sonnet`); `CDC_CLAUDE_CMD` replaces the whole command.
- **Find in page** (Ctrl+F) in Markdown, HTML (a script injected into the sandboxed iframe, only when scripts are on) and PR detail.
- **Open in VS Code Insiders** for the workspace (`vscode.ts`).
- **Claude Code sessions in the app** (was "out of scope for v1"): the Claude button in the top bar opens a real `claude` terminal
  (`node-pty` + `xterm`) in the workspace folder. Sessions are tabs in the same strip as the documents, several per window, with Restart per tab.
  They keep running while another tab is shown and end when the tab or window closes.
- **Ask Claude**: prepared prompts on diffs, commits, PRs and documents (explain, review, summarize, reference this file). The text is
  pasted into the prompt of a session and is never sent by itself; I review it and press Enter. File trees have a hover button that
  inserts an `@path` reference.
- **Worktrees**: the branch pill in the top bar lists all worktrees of the repo with their state (changes, not pushed, ahead/behind,
  locked). A worktree can replace the workspace of this window or open in a new window.
- **Pull (fast-forward only)**: for the current branch (`git pull --ff-only`) and for a branch that is not checked out (fetch straight
  into it). Refuses diverged branches. This is a second write action next to checkout.
- **Clean up branches and worktrees** (27 November 2026, issue #8): Git menu or the Branches panel. Preview, tick, confirm,
  per-item result. Local only. All deleting is in `main/cleanup.ts`: `scanCleanup` judges each branch and linked worktree,
  `runCleanup` reads the repository again before every item and skips what changed. Worktrees are removed with
  `git worktree remove` without `--force` (with `status.showUntrackedFiles` forced on, or git could miss untracked files),
  branches with `git branch -D` after the proof was checked. Every app process writes its open folders to
  `open-windows/<pid>.json` in the user data folder (`main/presence.ts`), because each launch is a separate process; a dev
  build and a packaged build use different user data folders and do not see each other. What counts as unused and what is
  always kept: see the README. Tested on throwaway repositories with faked PR data; the real `gh pr list` query was run on
  its own, not through a clean-up.
- **Branch vs base**: the default Changes view. Everything since the branch left the default branch, including uncommitted and
  untracked files ("what am I about to push").
- Window title shows folder and branch, so several windows are easy to tell apart.
- **Tabs like an editor** (`tabs.ts`, `TabStrip.vue`, wired in `App.vue`): every document, change, pull request, PR file and
  Claude session opens in its own tab, so two PRs can be read side by side. Opening something that is already open focuses its
  tab (identity: file path, PR number, PR number + path, or base + head + path of a change). There are no preview tabs: a click
  always opens a tab, to the right of the one in front.
  - Close: button, middle click, Ctrl+W (Ctrl+F4 in a Claude tab, where Ctrl+W belongs to the prompt). Right-click menu: Close,
    Close Others, Close to the Right, Close All, Reopen Closed Tab (Ctrl+Shift+T, last 20). Closing running Claude sessions asks first.
  - Reorder by dragging, with a drop marker. Ctrl+Tab / Ctrl+Shift+Tab (or Ctrl+PageDown / PageUp) switch. After closing the
    active tab the one used most recently comes to the front. The strip scrolls sideways; same-named files show their folder.
  - Every tab stays mounted while hidden, so scroll position, find state and running sessions survive; panes render in creation
    order, so dragging a tab never reloads one.
  - Live reload works for all open documents: `watchFile` became `watchFiles(paths)` with one watcher per open document.
  - **Restored after a restart**, per workspace folder (`localStorage`): the viewer tabs, their order and the tab in front. Claude
    sessions are not. A restored tab loads when it is first shown, so many PR tabs do not all call `gh` at start. The DiffPane
    "Back" button went away, as a PR file now has its own tab.
  - Closing the window moved to Ctrl+Shift+W (Ctrl+W closes a tab).

**Where the build differs from the plan**

| Planned | Built |
|---|---|
| Pinia for state | Plain Vue `ref`s in `App.vue` plus `provide/inject`; small enough so far |
| `chokidar` file watcher | `fs.watch` on the folder of the one previewed file. The working tree is not watched: git status refreshes on window focus and on the Refresh button |
| `highlight.js`, task lists, `markdown-it-anchor` | Not added. Heading ids are a small custom rule in `markdown.ts` |
| `companion-file://` protocol | Named `cdc://<workspace-token>/<path>` (`src/main/protocol.ts`) |
| `gh pr diff` / `git diff` for PR files | Both sides of a file come from the GitHub contents API through `gh api`, so the local repo is never touched |
| One Monaco editor, models swapped | A new diff editor per open diff tab, kept alive while the tab is open. Fine so far, revisit if many large diffs feel slow |
| Normalized errors (`NotARepo`, `GhNotAuthenticated`, `NoRemote`, ...) | Four kinds: `not-found`, `timeout`, `too-large`, `exit` (with stderr as the message) |
| PR data cached with a TTL | No cache; loaded on open and on Refresh |
| Status bar at the bottom | The same information sits in the top bar |

## 1. Decisions already made

| Topic | Decision |
|---|---|
| Stack | Electron + TypeScript + Vue 3 |
| Git / GitHub access | Shell out to the `git` and `gh` CLIs from the main process. No libgit2, no Octokit, no token handling in the app (auth is whatever `gh auth login` already has) |
| Multiple instances | Separate windows, one workspace per window |
| Claude Code integration | Was out of scope for v1. **Changed:** built during the POC (terminal sessions and Ask Claude prompts, see Status) |
| Distribution | Personal use only: unsigned build, portable exe or simple installer |
| Ambition | **Proof of concept first.** Use the app to learn what is actually needed; polish, packaging and hardening come after it proves useful |
| Git repo | **Changed:** now a git repo with a GitHub remote (`sorskoot/Claude-Dev-Companion`) |
| Hosting | GitHub only (no Azure DevOps PRs for now) |
| Write access | **V1 is read-only.** Exceptions: switching local branches (checkout), since the POC also fetch and fast-forward-only pull, and (issue #6) **Approve** and **Merge** on a pull request. Those two buttons are the only new write actions on GitHub. Since issue #8 the clean-up also deletes local branches and worktrees, after a preview and a confirmation |
| PR scope | Open PRs of the open workspace's repo only. Filters and cross-repo views are added later |
| HTML preview | Scripts **allowed** by default (my docs use small scripts for scrolling/filtering) |

## 2. Feature scope (v1)

From the ideas file:

1. Open a folder as a **Workspace**
2. **Multiple instances** (one window per workspace)
3. Basic git
   - Checkout branch
   - View changes and **compare**
   - See commits
   - See **PR + comments** on the PR
4. Open **HTML** files in a browser view
5. Open **MD** files in a rendered view

Must-haves within that list: **switch local branches**, **see the local (uncommitted) changes**, and **list open PRs** with their comments.

Non-goals for v1: committing, staging, pushing, creating PRs, editing files, writing PR comments (see "Later"). Merging was a non-goal too; issue #6 added Approve (with an optional review comment) and Merge for pull requests, and nothing else that writes to a PR.

### POC approach
Treat everything as a proof of concept: build the thinnest vertical slice of each feature, use it on real repos daily, then decide what deserves polish. Consequences for the steps below:
- **Do now (POC):** steps 1 to 9, kept minimal.
- **Only if the POC sticks:** step 10 (polish), step 11 (full test and hardening suite), step 12 (packaging). For the POC, `npm run dev` / `npm start` is enough, no installer.
- A small set of tests is still worth it for the CLI output parsers (cheap, and they break silently otherwise).
- No CI during the POC.

## 3. Architecture

```
Renderer (Vue 3 + Pinia)  <--typed IPC-->  Preload (contextBridge)  <--IPC-->  Main process
                                                                                 |- WorkspaceService
                                                                                 |- GitService   -> git.exe
                                                                                 |- GhService    -> gh.exe
                                                                                 |- FileWatcher  (chokidar)
                                                                                 |- WindowManager
```

- **Main process owns all CLI calls.** The renderer never spawns anything; it calls a small typed API exposed by the preload script.
- **`execFile` with argument arrays, never a shell string.** Avoids quoting problems on Windows and command injection through branch names or file paths. Use `--` before paths/refs, reject refs starting with `-`.
- **Structured output only.** Parse machine-friendly formats, never human output:
  - git: `--porcelain=v2 -z`, `log --format=<delimited>`, `for-each-ref --format=...`, `diff --numstat`, `diff --no-color`
  - gh: `--json <fields>`, `gh api graphql` where `--json` is not enough (review threads)
- **Typed contract.** One shared `ipc-contract.ts` (request/response types) used by main, preload, and renderer.
- **Every CLI call has:** a working directory (the workspace), a timeout, a size cap on output, and a normalized error (`GitNotInstalled`, `NotARepo`, `GhNotAuthenticated`, `NoRemote`, `Timeout`, `Other` with stderr).
- **Caching / refresh:** in-memory cache per workspace; PR data cached with a short TTL plus a manual refresh button. Git status refreshes on window focus and when the file watcher fires (debounced).
- **Security of the renderer:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict CSP, no remote content by default. Previewed HTML is untrusted (see 4.6).

### Suggested libraries

| Need | Library |
|---|---|
| Build / dev server | electron-vite (Vite for main, preload, renderer) |
| Packaging | electron-builder (portable + NSIS) |
| State | Pinia |
| Diff rendering and file viewing | Monaco (`monaco-editor`), diff editor in read-only mode. Chosen so editing of Markdown and other files can be added later without swapping libraries |
| Markdown | `markdown-it` + `DOMPurify` + `highlight.js` (optionally `markdown-it-anchor`, task lists) |
| File watching | `chokidar` |
| Tests | Vitest (unit/integration), Playwright for Electron (a few smoke tests) |
| Lint / format | ESLint + Prettier (or whatever I already use in Vue repos) |

## 4. Build steps

### Step 0: Prerequisites and decisions (no code)
- Confirm `git --version`, `gh --version`, `gh auth status`, Node LTS available on this machine.
- Project lives in `C:\dev\ClaudeDevCompanion` (a git repo since the first commit).
- Open questions are settled (section 7).

### Step 1: Project scaffold
- electron-vite template with Vue 3 + TypeScript.
- Folder layout: `src/main`, `src/preload`, `src/renderer`, `src/shared` (IPC contract + domain types).
- ESLint, Prettier, Vitest, `npm run dev | build | test | package`.
- Secure window defaults from section 3. Dev tools only in dev.
- **Done when:** `npm run dev` opens an empty window and a test runs green in CI-less local mode.
- **Status: done.** Scripts: `dev`, `start`, `build`, `typecheck`, `test`, `icons`. Open: ESLint, Prettier, a `package` script.

### Step 2: IPC contract and CLI runner
- `CliRunner`: wraps `execFile`, timeout, output cap, UTF-8 handling, normalized errors. Resolves `git`/`gh` from PATH, with an optional override in settings.
- Preload exposes `window.api.*` from the shared contract.
- Startup health check: report git/gh missing or gh not logged in, shown as a clear banner (not a crash).
- **Done when:** the UI shows git and gh versions and auth state, with unit tests for the runner (timeout, non-zero exit, huge output).
- **Status: done.** `cli.ts` runs `git`/`gh` with `execFile` (no shell), 30 s timeout, 20 MB output cap, prompts disabled. The contract
  is `src/shared/api.ts`; IPC calls are accepted from the app's top frame only. The top bar shows the gh account and a banner appears
  when git or gh is missing or gh is not logged in. Open: path override for git/gh, unit tests for the runner, showing the versions.

### Step 3: Workspaces and multiple windows
- "Open folder" dialog; validate it is inside a git work tree (`git rev-parse --show-toplevel`). Non-git folders can still open, with the git features disabled (MD/HTML preview still works).
- One workspace per window. The workspace path is passed to the new window (query param or window-scoped IPC), so there is no global "current workspace" state.
- Do **not** use `requestSingleInstanceLock`. Instead: if a folder is already open in a window, focus that window rather than opening a duplicate.
- Recent workspaces list (JSON in `app.getPath('userData')`), a start screen, and a "New window" command (Ctrl+Shift+N). Window position/size remembered per workspace.
- Command-line support: `ClaudeDevCompanion.exe C:\dev\some-repo` opens a window for that folder (later: Explorer context menu "Open with Companion").
- Handle git worktrees (the folders I use under `.worktrees/`) as normal workspaces; the branch is whatever that worktree has checked out.
- **Done when:** two windows can be open on two repos at once and never leak state to each other.
- **Status: done.** Workspace state lives per window in the main process (`windows.ts`). Open folder (Ctrl+O), new window
  (Ctrl+Shift+N), focus the existing window for a folder that is already open, recent list (15 entries), start screen, folder as a
  command-line argument, non-git folders with only the Files section. Worktrees go further than planned (see Status).
  Open: remembering window position/size, Explorer context menu.

### Step 4: Branches and checkout
- List local and remote branches (`for-each-ref`), current branch, ahead/behind of upstream, last commit per branch, search/filter box.
- Checkout via `git switch`. Remote-only branch: create a tracking branch (`git switch --track`). Branch already checked out in another worktree: show git's error clearly instead of failing silently.
- Guard rails: if the working tree is dirty, show what would be affected and ask before switching; never stash, reset, or discard automatically.
- `git fetch` as an explicit button (and optionally on window focus, off by default).
- **Done when:** I can switch branches in a real repo and the dirty-tree/worktree cases show sensible messages.
- **Status: done.** Branches panel (local, optional remote, filter, tracking state, last commit) and the branch pill in the top bar.
  Checkout uses `git switch`, with `--track` for a remote-only branch; a branch that is checked out in another worktree offers
  "Switch" / "New window" instead. A dirty tree asks first, with the number of changes (it does not list the affected files).
  Fetch is a button (`git fetch --prune`). Extra: Pull, fast-forward only. Open: fetch on window focus.

### Step 5: Changes and compare
- **Working tree changes:** file list from `status --porcelain=v2 -z` (staged / unstaged / untracked / renamed / conflicted), click a file to see its diff.
- **Compare:** pick two refs (branch, tag, commit) and show the changed-file list (`diff --numstat` / `--name-status`) and per-file diff. Default comparison: current branch vs its merge-base with the default branch (three-dot semantics, like a PR).
- Diff view: side-by-side and unified toggle, large-file and binary-file handling (show "binary / too large", with a load-anyway option), rename detection.
- Use the Monaco diff editor (`createDiffEditor`), `readOnly: true`. For each file, load the old and new contents as two models (`git show <ref>:<path>` and the working copy or other ref) instead of parsing unified diff text.
- Spike first (small): get Monaco and its web workers running under electron-vite, then check memory and speed on a large diff. Reuse one editor instance and swap models when changing files, rather than creating one per file. Bundle only the languages I need to keep the size down.
- Keep Monaco behind our own `DiffView` component so the rest of the app doesn't depend on it. Later editing then only means turning off `readOnly` and adding a save action.
- **Done when:** compare of a feature branch against `main` in a real repo looks right and stays responsive on a large diff.
- **Status: done.** Three modes in the Changes panel: "Branch vs base" (default), "Uncommitted only" and "Compare two branches"
  (with a merge-base toggle). Files show as a tree with status letters; staged files get an "S" chip. The diff is Monaco behind
  `DiffView.vue`, read-only, side-by-side or unified, unchanged regions folded, rename detection (`-M`), binary files reported.
  Open: tags and commits in the compare pickers, added/removed line counts in the lists, a "load anyway" for files over 5 MB,
  staged and unstaged as separate groups.

### Step 6: Commits
- Commit list for the current branch or any selected ref, paged (`git log --skip/-n`), with author, date, subject, short hash, and branch/tag decorations. Filter by text/author.
- Commit detail: full message, changed files, per-file diff (reuses the step 5 diff component).
- Optional: a simple graph column. Start without it; add only if the plain list feels lacking.
- **Done when:** I can browse history of a large repo without the UI freezing.
- **Status: partly.** Commit list per ref, 50 per page with "Load more", author, date, subject, short hash and branch/tag chips.
  Clicking a commit lists its files; a file opens the diff against the first parent. Open: filter by text/author, the full commit
  message (only the subject is shown), the graph column.

### Step 7: Pull requests and comments
- List **open** PRs of the workspace's repo (`gh pr list --state open --json ...`), with the PR of the current branch highlighted (`gh pr view --json ...`). No filters yet, just a plain list; filters come later.
- PR detail view: title, description (rendered as Markdown with the step 9 renderer), author, state, draft flag, reviewers and review decisions, labels, CI check status (`statusCheckRollup`), mergeability.
- Comments: conversation comments, review summaries, and **inline review threads** attached to file/line, including resolved/outdated state. `gh pr view --json` covers conversation and reviews; inline threads need `gh api graphql` (`reviewThreads`). Decide the exact queries in a short spike.
- PR files and diff via `gh pr diff` or `git diff` against the PR base, reusing the diff component; show inline comments next to the right lines.
- Repo resolution: derive owner/repo from the workspace's remotes (`gh repo view --json`), and handle forks and multiple remotes.
- Read-only, apart from Approve and Merge (see below). Links open in the default browser. Rate limit and offline errors get a friendly state plus a refresh button.
- **Done when:** for a real PR I can read description, checks, all comment types, and the diff, without opening github.com.
- **Status: partly.** Open PRs (up to 100) with draft, review decision, "review requested" and "current branch" chips, ordered
  by last update. The list filters on All / Mine / To review (`prList.ts`; the login comes from `gh auth status`, review
  requests and reviews from `gh pr list --json reviewRequests,latestReviews`; team requests are not resolved) and PRs can be
  pinned to the top (saved as `owner/repo#number` in localStorage, so shared by all worktrees of a repository). The detail view has the
  description, state, labels, mergeability, checks with links, changed files with line counts, review threads (open first, with
  resolved/outdated chips), reviews and the conversation. A file or a thread path opens the file's diff. Threads come from
  `gh api graphql` (first 100 threads, 50 comments each).
  Review threads also show inline in the PR file diff, with "Handle with Claude" and a risk analysis per PR (see above).
  Open: requested reviewers, fork / multiple-remote handling (it trusts `gh repo view`), friendly rate-limit and offline states,
  a cache, images in descriptions.
- **Approve and Merge (issue #6).** The only actions that change a PR, each behind a confirmation. Code: `src/main/prWrite.ts`
  (writes), `src/shared/prActions.ts` (when they are allowed, used by UI and main), `PrActions.vue`. The main process reads
  the PR again just before writing and calls the REST API through `gh api` with the reviewed commit (`commit_id` for the
  review, `sha` for the merge), with the body on stdin. `gh pr merge` is not used because it can fall back to auto-merge or a
  merge queue. No admin bypass, no auto-merge, no branch deletion. Not done: request changes, plain comments, merge queues,
  editing the merge commit message.

### Step 8: Markdown preview
- Open `.md` files from a file tree or file picker in the workspace, rendered with `markdown-it`, sanitized with DOMPurify, code highlighting, tables, task lists, heading anchors.
- Relative links and images resolve against the file's folder; links to other `.md` files navigate within the app; external links open in the default browser.
- Live reload when the file changes on disk (chokidar). Rendered/raw toggle. Keeps scroll position on reload.
- Mermaid diagrams: nice to have, later.
- Shared renderer component is reused for PR descriptions and comments (step 7).
- **Status: partly.** `markdown-it` + DOMPurify with tables, autolinks and heading ids. Relative images load through `cdc://`,
  links to `.md`/`.html` files open in the app, other files open with their default app, external links go to the browser. Live
  reload on save, Rendered/Raw toggle. The Files tree lists Markdown and HTML files only (respects `.gitignore`).
  Find in page (Ctrl+F) works. Open: code highlighting, task lists, keeping the scroll position on reload (not handled explicitly), Mermaid.

### Step 9: HTML preview
- Open `.html` files in an embedded browser view. Use a sandboxed `<iframe sandbox>` (or `WebContentsView`) served through a custom read-only protocol (`companion-file://`) scoped to the workspace folder, so relative CSS/JS/images work but nothing outside the workspace is readable.
- Default: scripts **allowed** (my docs use small scripts for scrolling and filtering). Still no node access, no top-level navigation, no access outside the workspace folder, and external links open in the default browser. A "Disable scripts" toggle is available for files I don't trust.
- Scripts running means the sandbox must hold: `<iframe sandbox="allow-scripts">` **without** `allow-same-origin`, so the page cannot reach the app's origin or IPC bridge. Keep a strict CSP on the host page.
- Live reload on file change, reload button, "open in default browser" button, back/forward within the view.
- **Done when:** a self-contained HTML doc with scripts and one with relative assets both render and work (scroll/filter), and a hostile HTML test file cannot reach the filesystem, Node, or the app's IPC.
- **Status: done.** `<iframe sandbox="allow-scripts allow-popups">` without `allow-same-origin`, served by the read-only `cdc://`
  protocol: scoped to the workspace by a token, `.git` blocked, symlinks resolved before the inside-the-workspace check. Scripts
  toggle, live reload, Reload, "Open externally". A strict CSP is added to the production build.
  Open: back/forward inside the view, and the hostile HTML file as an automated test (the guards exist, the test does not).

### Step 10: Workspace shell and UX polish
- Layout: left sidebar (files, branches, commits, PRs as sections or tabs), main pane (diff / preview / PR detail), status bar (branch, ahead/behind, dirty count, gh auth state).
- File tree for the workspace (respecting `.gitignore` via `git ls-files`), with a quick-open (Ctrl+P) and a command palette (Ctrl+Shift+P) if it earns its place.
- Dark/light theme following Windows, keyboard shortcuts, remember the open view per window, empty/loading/error states everywhere.
- Settings: git/gh path overrides, auto-fetch, default compare base, theme.
- **Status: partly** (the POC needed a shell anyway). Sidebar with Files and Git (Changes, Branches, Commits, PRs), main pane with
  viewer and Claude tabs, top bar with branch, ahead/behind, change count and gh account. The sidebar width is remembered; panels
  keep their state when switching tabs; empty, loading and error states are mostly there.
  Open: a tree of all files, quick-open, command palette, light theme, settings, more shortcuts (tabs have theirs, see Status). The open tabs are remembered; the sidebar section and window position are not.

### Step 11: Testing and hardening
- Unit tests: output parsers (git status v2, log, for-each-ref, gh JSON) with captured fixtures, including odd names (spaces, unicode, very long paths, CRLF).
- Integration tests: build throwaway git repos in a temp folder with Vitest and run `GitService` against real git (branches, renames, conflicts, detached HEAD, worktrees, empty repo). `GhService` is tested against recorded JSON fixtures, not live GitHub.
- A few Playwright-for-Electron smoke tests: start app, open workspace, switch branch, open md/html, two windows isolated.
- Security checks: argument injection via branch names starting with `-`, path traversal in the custom protocol, XSS payloads in Markdown/PR comments, hostile HTML.
- Windows specifics: long paths, paths with spaces, drive letters and UNC paths, CRLF, case-insensitive file names.
- **Status: partly.** 126 tests in 15 files: parsers, real git on throwaway repos (pull, compare-to-worktree, worktrees), the Claude
  command helpers, prompt texts, tabs, notes, find (in-page script and matching), sequence diff, PR risk parsing, and the PR picture (file kinds, answer parsing, layout, SVG, page template).
  The guards themselves are in the code (`assertRev`, `safeJoin`, the protocol checks, DOMPurify).
  Open: gh JSON fixtures, Playwright smoke tests (`playwright-core` is installed, no tests yet), tests for the security guards,
  odd file names, the Windows-specific cases.

### Step 12: Packaging and daily use
- `electron-builder`: portable `.exe` and/or NSIS installer, app icon, per-user install (no admin needed).
- Version stamping, "check for updates" not needed (personal): just rebuild and replace.
- Optional: file associations / Explorer context menu "Open with Claude Dev Companion", pin to taskbar with a jump list of recent workspaces.
- A short README (usage + how to build), kept in markdown inside the project.
- **Status: partly.** Done: the app icon (`npm run icons`), the taskbar id, [README.md](README.md), and `npm run pack`
  (electron-builder, target `dir`, `node-pty` in `asarUnpack`, `npmRebuild` off). `npm run dist` builds a portable exe. Open: installer, Explorer
  context menu. Note for packaging: `node-pty` is a native module and has to be rebuilt/unpacked
  for the packaged app.

## 5. Suggested milestones

| Milestone | Steps | What I can do with it |
|---|---|---|
| M1: Skeleton | 0 to 3 | Open workspaces in multiple windows, see git/gh status |
| M2: Git basics | 4 to 6 | Switch branches, see changes, compare, browse commits |
| M3: PRs | 7 | Read PRs and all their comments |
| M4: Previews | 8 to 9 | Rendered MD and HTML in the app |
| M5: Daily driver (only if the POC sticks) | 10 to 12 | Polished, tested, packaged exe |

The POC is M1 to M4. Use it for a while before starting M5.

Steps 8 and 9 do not depend on the git steps and can be built earlier if previews turn out to be the most useful part first.

## 6. Risks and how to handle them

| Risk | Mitigation |
|---|---|
| `gh --json` lacks inline review-thread data | Use `gh api graphql` for `reviewThreads`; spike early in step 7 |
| Large repos / diffs freeze the UI | Paging, output caps, lazy diff loading per file, virtualized lists |
| Spawning `git`/`gh` per UI action is slow on Windows | Batch calls, cache, debounce watcher events, avoid polling when the window is unfocused |
| Untrusted HTML / Markdown (PR comments) | DOMPurify for Markdown; HTML preview runs scripts, so it is isolated in a sandboxed iframe without `allow-same-origin`, strict CSP on the host, no IPC reachable from the frame |
| Wrong repo resolution with forks or several remotes | Resolve via `gh repo view` and let the workspace choose the remote when ambiguous |
| `gh` not logged in or token expired | Health check banner with the exact command to run (`gh auth login`) |
| Electron size / memory with several windows | Acceptable for personal use; keep one main process, lean renderers |

## 7. Decisions on the earlier open questions

1. **Repo:** was a plain folder; now a git repo on GitHub.
2. **Hosting:** GitHub only for now.
3. **Write access:** v1 is read-only, except switching local branches (later: fetch, fast-forward pull, and Approve / Merge on a PR).
4. **PRs:** open PRs of the workspace's repo only; filters later. Local changes (uncommitted) and local branch switching are first-class.
5. **HTML scripts:** allowed by default, isolated in a sandboxed iframe.

6. **Diff library:** Monaco, to leave room for editing later.

Nothing is open at the moment.

## 8. Later ideas (not in v1)

- ~~Launch `claude` in a terminal per workspace (embedded terminal)~~ **Done** (see Status). Still open: show Claude Code session info next to the branch.
- Editing: Markdown first (Monaco editor next to the rendered preview), then other files. Needs save, dirty state, conflict handling when the file changes on disk, and an explicit decision on git safety.
- Stage / commit / push, create PR (draft by default), reply to or resolve review comments.
- Cross-repo PR dashboard (review requests, my open PRs, CI status).
- Azure DevOps work item links and PR support.
- Mermaid in Markdown, PDF preview, JSON viewer (image and 3D model viewing is done, see Status).
- Explorer context menu integration and a tray icon.

## 9. Ideas to make it more useful

New ideas after reading the code as it is now (16 November 2026; done items are struck through). They build on what exists; each one names the piece it would
reuse. Items from section 8 are not repeated here. Size: **S** = an evening, **M** = a few evenings, **L** = a project of its own.

### My top five

1. **Live working-tree refresh while Claude works** (9.1). The app's main use next to Claude is watching what it changes, and
   today the Changes list only updates on window focus.
2. ~~**Review comments inline in the diff, with "Address this comment" for Claude** (9.2)~~ **Done** (inline threads, "Handle with Claude").
3. **Resume earlier Claude sessions** (9.1). Sessions are lost when a tab or window closes or when the window changes worktree.
4. **Multi-repo overview** (9.3). My work spans several repos and worktrees; one screen with branch, changes and behind per repo.
5. **Viewed marks and keyboard navigation in file lists** (9.2). Makes a 40-file review workable.

### 9.1 Claude sessions

| Idea | Why | Builds on | Size |
|---|---|---|---|
| Live refresh of Changes while a session runs | See what Claude changes as it happens, without clicking back into the window | A debounced watcher on the workspace (ignoring `.git`, `node_modules`) that triggers the existing `refreshStatus()` | S |
| "Changed since I last looked" marker | After a long Claude run, see which files are new to me | The Changes tree; remember a content hash per file when I open its diff | M |
| Resume sessions | Pick up a session after closing the tab, the window or switching worktree | `termStart` with extra arguments (`claude --continue`, `claude --resume <id>`); a small picker on the Claude button | M |
| Attention signal | Know when Claude waits for me while I am in another window | Tab state plus taskbar flash (`win.flashFrame`) or a Windows notification; detect through a Claude Code hook (Notification/Stop) or through output going quiet | M |
| ~~"Address this comment" on a review thread~~ **Done** ("Handle with Claude") | Hand a review comment to Claude with file, line and the comment text | `prompts.ts` + the thread cards in `PrDetailView.vue` | S |
| "Fix this failing check" | Go from a red check to a prompt that includes how to get the log (`gh run view --log-failed`) | `prompts.ts` + the checks list | S |
| ~~Send selected lines to Claude~~ **Done** (Notes for Claude) | Ask about a specific part of a diff instead of a whole file | Monaco selection in `DiffView.vue`, passed as path plus line range | S |
| My own prompt templates | Add prompts without changing code, including my slash commands (`/review-pr`, `/standup`) | A JSON file in the user data folder, merged into the `AskClaude` menus | S |
| Plain shell tab | Run `npm test` or `dotnet build` next to Claude without another terminal app | The terminal is already generic; start `pwsh` instead of `claude` | S |
| Sessions that survive a worktree switch | Switching the window to another worktree ends its sessions today | Keep the pty in the main process keyed by workspace path and re-attach after the reload | M |

### 9.2 Reviewing (diffs and PRs)

| Idea | Why | Builds on | Size |
|---|---|---|---|
| ~~Review threads inline in the diff~~ **Done** | Read a comment next to the code it is about (open item from step 7) | Monaco view zones in `DiffView.vue`; threads already carry path and line | M |
| Viewed marks, next/previous file (J/K), next change (F7) | Keep my place in a large review | `FileTree.vue` plus Monaco's diff navigation; marks stored per PR or per base..head | M |
| Check out a PR, or open it as a worktree | Run and test a colleague's branch from the PR view | `gh pr checkout`, or `git worktree add` under `.worktrees/` and then the existing "open in new window". A write action: needs a decision first | M |
| Failed check log in the app | See why CI is red without opening the browser | `gh run view --log-failed` shown in a read-only Monaco view | M |
| PR list filters: mine, review requested, drafts | The plain list gets long | `gh pr list --search`, a filter row in `PrsPanel.vue` | S |
| "New since last visit" on PRs | Spot new comments and pushes | Store `updatedAt` and the comment count per PR in the user data folder | S |
| Commit detail: full message | Finish step 6 | `git show -s --format=%B`, shown above the commit's file list | S |
| File history and blame | "When and why did this line change" from a diff | `git log --follow -- <path>` reusing `CommitsPanel`, `git blame --porcelain` as a Monaco margin | M |
| Line counts in the git file lists | Size of a change at a glance; the PR file list already has them | `git diff --numstat`, the `adds`/`dels` fields `FileTree` already supports | S |

### 9.3 Git and workspaces

| Idea | Why | Builds on | Size |
|---|---|---|---|
| Multi-repo overview | One screen for all repos under a folder such as `C:\dev`: branch, uncommitted changes, behind/ahead, open worktrees; click to open a window | `status()` and `worktrees()` per repo in parallel; a new start-screen view | M |
| "Fetch all" in that overview | The behind counts are only right after a fetch | The existing `fetch()` per repo | S |
| Worktree management (removing unused ones is done: clean-up) | Create a worktree for a branch or ticket in `.worktrees/`, remove any chosen one | `git worktree add/remove/prune`. Write actions: needs a decision first | M |
| Tags and commits in the compare pickers | Compare a release tag, or a commit from the Commits list ("compare with...") | `for-each-ref refs/tags`, a free-text ref box guarded by `assertRev` | S |
| Stash list (read-only) | See what is parked and what is in it | `git stash list`, diff through the existing `fileSides` | S |
| Search in the workspace | Find text without leaving the app | `git grep -n -z`, results in the sidebar, open in a read-only Monaco view | M |
| Open in... buttons (VS Code Insiders for the workspace is done) | Jump to VS Code, Explorer or a terminal for the workspace or the selected file | `shell.openPath`, `code <path>`; "Open externally" already exists for documents | S |
| Copy branch name, commit hash, file path | Small things I do all day | Context menu or hover buttons on rows | S |

### 9.4 Documents and preview

| Idea | Why | Builds on | Size |
|---|---|---|---|
| All files in the tree, with a read-only viewer | Today only Markdown and HTML are listed, so I still need an editor to read a source file | `listTrackedAndUntracked()` without the extension filter; a single Monaco editor for viewing | M |
| Quick-open (Ctrl+P) | Faster than a tree in a large repo | The same file list with a fuzzy filter | S |
| ~~Find in page (Ctrl+F) for Markdown and HTML~~ **Done** | Long documents | `webContents.findInPage` | S |
| Outline for Markdown | Jump between headings in long plans and RFCs | The heading ids `markdown.ts` already creates | S |
| Code highlighting, task lists, Mermaid | Open items from step 8 | `highlight.js` (or Monaco's colorizer), a task-list plugin, Mermaid loaded on demand | S to M |
| Ticket and PR links | A configurable ticket pattern (prefix plus number) becomes a link to the issue tracker; `#123` and `owner/repo#123` become GitHub links. In Markdown, commit subjects, PR titles and bodies | A `markdown-it` rule plus the same pattern on plain-text rows. The tracker URL template and the pattern as settings | S |
| Extra document folders | My notes live outside the repos (for example a separate notes folder); show such a folder next to the repo's own documents | A second root per workspace with its own `cdc://` token | M |
| Back/forward and zoom in the HTML view | Open item from step 9 | A small history of the previewed paths | S |
| Print or save as PDF | Share a rendered document | `webContents.printToPDF` | S |

### 9.5 Shell

| Idea | Why | Builds on | Size |
|---|---|---|---|
| Restore the session on start | Reopen the windows, workspaces and window positions from last time. **Partly done:** the open tabs of a workspace are restored (not Claude sessions) | `recent.json` extended to a small state file | M |
| Settings file | git/gh paths, the Claude command (now only the `CDC_CLAUDE_CMD` environment variable), default base branch, theme, font size | JSON in the user data folder, a simple settings view | M |
| Light theme following Windows | `style.css` and the Monaco theme are dark only | A second set of colours in `style.css` and a second Monaco theme | M |
| Keyboard shortcuts and command palette | Switch section, focus filter, new Claude session (next/previous tab and close/reopen exist already) | One key map; the palette lists the same commands | M |
| Packaging | `npm run pack` makes an unpacked folder; still to do: a pinned exe or installer, then the Explorer context menu and taskbar jump list | `electron-builder`, with the `node-pty` rebuild | M |

### Things to decide before building

- **How far write access goes.** Worktree management, PR checkout and the items in section 8 (stage, commit, push) all change the
  repo. So far the rule is: only actions git itself keeps safe (switch, fetch, fast-forward).
- **Azure DevOps.** Links are cheap and read-only. Showing work item titles or state means calling `az boards`, which adds a third
  CLI and its sign-in.

## 10. PR picture: a visual summary of a pull request

Worked out and **built on 20 November 2026** (steps 1 to 5 below). What was checked and what was not is in 10.8.
The text below describes it as built; where the build differs from the first design, it says so.

### 10.1 The idea

A PR arrives as a list of files in alphabetical order. Before reading the diff I want one look that tells me what kind of
change this is and how the parts connect. The hard part: no single kind of picture fits every PR. A new feature wants boxes and
arrows, changed logic wants a flow chart, and for a PR with only documents a diagram is noise.

So the feature is two layers, and "no picture" is a valid answer:

1. **Change map** (the app draws it, no Claude, always there). From the file list alone: how much of the PR is source, tests,
   docs, config or generated, and in which folders the change sits. This works for every PR, and it is also the cheap check that
   says "docs only, nothing to draw".
2. **Explained views** (Claude draws them, on request). Claude reads the diff and **picks** the pictures that fit: none, one, or
   at most three. It does not return a drawing. It returns a small description (nodes, arrows, what was added, changed or
   removed) as JSON, and the app draws it. When nothing is worth drawing, it returns no views and one sentence saying why.

Why Claude returns JSON and not a finished diagram: a schema can be checked (`claude -p --json-schema`, as the risk analysis
does), file names can be matched against the real PR files, and the app decides colours and layout, so all pictures look the same.
Free-form Mermaid or SVG from a model breaks on small syntax errors and cannot be checked.

### 10.2 Which picture for which PR

| The PR is mostly | Picture | Who draws it |
|---|---|---|
| Anything | **Change map**: one bar split by kind of file, and a bar per folder | The app, from the file list |
| A new feature across layers | **Components**: a box per module or file, grouped by layer, arrows for calls | Claude |
| Changed logic (conditions, steps, error paths) | **Flow**: steps and decisions, the changed ones in colour | Claude |
| Parts talking in a fixed order (IPC, HTTP, CLI calls) | **Sequence**: who calls whom, top to bottom | Claude |
| A status or lifecycle change | **States**: states and transitions | Claude |
| A refactor, move or rename | **Components**, with the removed parts (red, dashed) and the added parts (green) in one picture | Claude |
| Several concerns in one PR | Up to three pictures, one per concern | Claude |
| Docs only | No diagram. The change map says so. Later: an outline of the headings with the changed sections marked (10.7) | The app |
| Lock files, generated files, formatting, a dependency bump | No diagram, and one sentence saying why | The app (pre-check), or Claude |

Every node and arrow carries a change state, and that is what makes it a picture of a *change* instead of a picture of the code:

| State | Meaning | Look |
|---|---|---|
| `added` | New in this PR | Green |
| `changed` | Exists, behaves differently now | Amber |
| `removed` | Gone after this PR | Red, dashed |
| `context` | Not touched, only there so the rest makes sense | Grey |

### 10.3 What it looks like in the app

In the PR detail view (`PrDetailView.vue`):

- **Under the header line** (author, branches, +/-): the change map. One thin stacked bar (source, tests, docs, config, assets,
  generated) with a legend, and below it a row per folder with its share of the changed lines. Hover shows the numbers.
  It needs no button and no waiting. Not built: a click on a folder row that scrolls to it in "Files changed".
- **A new section "Picture" between Description and Checks**, with a **Draw this PR** button next to the Claude mark, the same
  pattern as **Analyze risk**: it runs in the background, shows the seconds, saves the result per PR, and marks it
  "New commits since this picture" when the PR head moves.
  - The result: Claude's one or two sentence summary, then each view with its title, a caption ("what to notice") and the diagram.
  - A click on a node opens the diff tab of its file (the existing `open-file` event). A node with several files shows a
    small list first. Hover shows the note and the file names.
  - When a risk analysis exists, a node gets the highest risk of its files as a small badge. The two features then read as one.
  - Hovering a node lights up its arrows and neighbours and dims the rest, so a path can be followed in a busy picture.
  - **Copy image** (PNG at twice the size, ready to paste into a PR description or comment) and **Save SVG** per view. Both use
    light colours and carry their own title, so the picture reads on any page without the app around it.
  - **Save as page**: all pictures of the PR as one self-contained HTML file (10.4, "The page template").
  - When Claude returns no views: the sentence it gave ("Documentation only: three Markdown files, no behaviour changes")
    instead of an empty box.
- **When the change map says there is nothing to draw** (only docs, only generated or lock files): the button is replaced by that
  sentence, with a small "Draw anyway" link. No Claude run is spent on a PR that cannot have a useful picture.
- **Never automatic.** A run costs tokens, so it starts only on a click, like the risk analysis.

### 10.4 How it works

```
PR files (gh) ──> prShape (pure) ──> change map, and the verdict "worth drawing?"
PR diff (gh)  ──> budgetDiff ──> claude -p (JSON schema, no tools) ──> parsePicture ──> saved per PR
                                                                              │
              renderer: layoutView (pure, positions) ──> renderSvg (pure, SVG text) ──┬──> in the PR page: clicks, hover
                                                                                      ├──> template.html: a page to save
                                                                                      └──> canvas: PNG for the clipboard
```

**Layer 1: the change map (no Claude)**

- New `src/shared/prShape.ts`, pure and tested. `fileKind(path)` puts a file in one of `source`, `test`, `docs`, `config`,
  `generated`, `asset`. `prShape(files)` returns the totals per kind, the totals per folder (the deepest folder that still groups
  files, so `src/main` and `src/renderer/src/components`, not just `src`), and a verdict:
  `code`, `docs-only`, `tests-only`, `config-only`, `assets-only` or `generated-only`. Only docs, assets and generated stop the
  picture (`nothingToDraw`); a tests-only or config-only PR can still have a useful one (a changed pipeline, for example).
- The generated/lock pattern already exists as `GENERATED` in `src/main/risk.ts`; it moves to the shared file so both use one list.
- It lives in `src/shared` because the renderer draws from it and the main process uses the verdict.

**Layer 2: the explained views (Claude)**

- Same route as the risk analysis (`prRisk.ts`): `gh pr view` for title, body and head commit, `prFilesAll`, `gh pr diff`, the
  diff cut to a budget with `budgetDiff`, then headless `claude -p` with a JSON schema, no tools, started outside the repo so no
  project `CLAUDE.md` is loaded. The diff is data: without tools a hostile diff can at worst produce a wrong picture.
- `runClaude` moves out of `prRisk.ts` into a small shared `src/main/claudeHeadless.ts` (instruction, schema, system prompt,
  model, input). Risk and picture both call it.
- New `src/main/picture.ts` (pure: schema, prompt, parsing) and `src/main/prPicture.ts` (process and disk), mirroring `risk.ts`
  and `prRisk.ts`. Results go to `pr-picture/<owner>__<repo>__<number>.json` in the user data folder, with the head commit.
- New calls in `src/shared/api.ts`: `ghPrPictureCached(number)` and `ghPrPictureDraw(number)`, plus `saveExport` and
  `copyImage` for taking a picture out of the app.

One shape covers all four kinds of view. For a sequence the nodes are the participants and the edges are the messages in order.

```json
{
  "summary": "Adds pinning of PRs and orders the list by last update.",
  "reason": "",
  "views": [
    {
      "kind": "components",
      "title": "How a pin reaches the list",
      "caption": "Pins are kept in localStorage per repository, not in the main process.",
      "groups": [{ "id": "ui", "label": "Renderer" }],
      "nodes": [
        { "id": "panel", "label": "PrsPanel.vue", "group": "ui", "shape": "step", "change": "changed",
          "files": ["src/renderer/src/components/PrsPanel.vue"], "note": "Filter row and pin button" },
        { "id": "list", "label": "prList.ts: filter and order", "group": "ui", "shape": "step", "change": "added",
          "files": ["src/renderer/src/prList.ts"], "note": "" },
        { "id": "pins", "label": "Pins in localStorage", "group": "ui", "shape": "store", "change": "added",
          "files": [], "note": "" }
      ],
      "edges": [
        { "from": "panel", "to": "list", "label": "filter, sort", "change": "added" },
        { "from": "list", "to": "pins", "label": "read and write", "change": "added" }
      ]
    }
  ]
}
```

- `kind`: `components`, `flow`, `sequence` or `states`. `shape`: `step`, `decision`, `store`, `external`.
- `views` may be empty; then `reason` says why. That is the "this PR needs no picture" answer.
- The balance in the prompt matters. The first wording stressed that no picture is a good answer, and Sonnet then returned no
  views for a plain feature commit. It now says: a PR that changes behaviour or structure gets at least one view, and no views
  is right only for docs, formatting, version bumps and the like.
- The ids in the example are Claude's. `parsePicture` replaces them by its own (`n0`, `g0`, ...), so nothing Claude wrote is
  used as an id in the page.
- The prompt also asks for: at most 3 views and about 12 nodes per view, short labels, real names from the code, and `files`
  taken exactly from the given list.
- `parsePicture` trusts nothing: unknown kinds, shapes and states are dropped or set to a default, paths that are not in the PR are
  removed (as `parseRisk` does), edges to a node that does not exist are removed, and the limits are enforced (3 views, 16 nodes,
  24 edges, label length). A view that ends up with fewer than two nodes is dropped.
- The schema stays free of `| & < > ^`, like `RISK_SCHEMA`, in case `claude` is a `.cmd` shim.

**Drawing: our own SVG, with a library only for the positions**

Changed on 20 November 2026 from "Mermaid" to this; the reasons are in 10.6.

Drawing has two halves. Deciding where every box and arrow goes (layout) is the hard half. Turning positions into SVG is the easy half.

- **Layout**: new `src/renderer/src/picture/layout.ts`, pure and tested. It takes a view and returns positions: a rectangle per
  node and group, a list of points per arrow, and the size of the whole picture.
  - Components, flow and states are graphs. Their positions come from `@dagrejs/dagre` (layout only, it draws nothing; it is the
    layout engine Mermaid uses for flow charts). Groups are dagre's compound nodes. Flow and states run top to bottom, components left to right.
  - A sequence needs no library: a column per participant, a row per message, in order.
  - Text width is passed in as a function (`measure(text)`): canvas `measureText` in the app, a fixed width per character in the
    tests. So the layout runs in Vitest without a browser.
  - Labels are wrapped by us, into at most three lines.
- **Drawing**: new `src/renderer/src/picture/svg.ts`. `renderSvg(layout)` is a pure function that returns the SVG as text.
  The first design drew the SVG in a Vue template; a text function is better, because the same text then serves three places:
  the PR page, the page template and the PNG. It is also easy to test.
  - Shapes: a box for a step, a diamond for a decision, a cylinder for a store, a rounded box for something external.
  - The change state sets the colours; removed is dashed. Sequence messages get their number, so the caption can refer to "step 3".
  - The legend is drawn inside the SVG, so it travels with an exported picture. A title is added for exports.
  - Arrow heads are drawn as shapes, not SVG markers, so the SVG has no ids. Several pictures on one page, and tabs that are
    hidden, then cannot get in each other's way.
  - Rules that keep the picture usable outside the app: no `foreignObject`, no HTML inside the SVG, and colours as attributes
    from one palette object in code (`DARK` for the app, `LIGHT` for exports), not classes from `style.css`.
  - Every piece of text goes through `esc()`, and control characters are dropped (one of them makes an SVG invalid). The PR
    page shows the text with `v-html`; that is safe only because of this escaping, and `picture.test.ts` checks it.
- **In the PR page**: new `src/renderer/src/components/PrPicture.vue`. Nodes and arrows carry `data-node`, `data-from` and
  `data-to`; one click and one hover handler on the picture read those. No handler per node.
- **The page template**: `src/renderer/src/picture/template.html`, a real HTML file with the basic setup (page styles, the
  hover and zoom script) and placeholders in double curly braces. `pictureHtml()` in `export.ts` fills it: heading, summary,
  and per view the title, the caption, the SVG, and a "Parts and files" list (in a saved page a click cannot open a diff).
  The result is one file with nothing next to it and no network. To change how a saved page looks, edit the template.
- **PNG**: the SVG text is loaded as an image through a `data:` URL (the CSP allows `img-src data:`, not `blob:`), drawn on a
  canvas at twice the size, and handed to the main process, which puts it on the clipboard (`copyImage`).
- **Saving a file** (`saveExport`) is a new, small write action: a save dialog in the main process, for a path I pick, and
  only for `.svg`, `.png` and `.html`.
- The change map is plain HTML and CSS in a small `ChangeMap.vue` (bars are `div`s), no library.

### 10.5 Build steps

| Step | What | Files | State |
|---|---|---|---|
| 1 | Change map and the "worth drawing?" verdict. Useful by itself, no Claude | `shared/prShape.ts` + test, `ChangeMap.vue`, `PrDetailView.vue` | Done |
| 2 | Share the headless runner between risk and picture (no behaviour change) | `main/claudeHeadless.ts`, `main/prRisk.ts` | Done |
| 3 | The analysis: schema, prompt, parsing, cache, IPC | `main/picture.ts` + test, `main/prPicture.ts`, `shared/api.ts`, `main/ipc.ts` | Done |
| 4 | Drawing: layout, the SVG, the Picture section, clicks and hover | `renderer/picture/layout.ts`, `svg.ts`, `PrPicture.vue`, `PrDetailView.vue`, `@dagrejs/dagre` as a dependency | Done |
| 5 | Export: Copy image (PNG), Save SVG, Save as page | `renderer/picture/export.ts`, `template.html`, `saveExport` and `copyImage` in `main/ipc.ts` | Done, Copy image not confirmed (10.8) |

Tests (Vitest, pure functions only, as for risk):

- `prShape.test.ts`: kinds for odd paths (`*.test.ts`, `Foo.Tests/Bar.cs`, `docs/x.html`, `.github/workflows/ci.yml`,
  `package-lock.json`), the folder grouping, every verdict.
- `picture.test.ts` (main): a good answer, an empty `views` with a reason, unknown paths and dangling edges removed, the limits.
- `picture/picture.test.ts` (renderer): no two nodes overlap, every node sits inside its group, every arrow starts and ends at
  its nodes, long labels wrap, a sequence keeps the message order, an empty or one-node view does not crash; labels are
  escaped in the SVG; the page template is filled once and escapes everything but the SVG.

Done when: on three real PRs (a feature, a logic fix and a docs-only PR) the first two give a picture I would have drawn about
the same way, and the third gives no picture and no Claude run.

### 10.6 Choices made

| Topic | Choice | Why, and the alternative |
|---|---|---|
| Who draws | Claude describes (JSON), the app draws | Checkable and consistent. Alternative: Claude writes Mermaid or SVG directly; more freedom, but it breaks on syntax errors |
| Renderer | Our own SVG, positions from `@dagrejs/dagre` | Full control over look and behaviour (click, hover, risk badges, numbered steps), a clean SVG that exports to PNG, and a small dependency that only computes positions. Cost: more code of our own (shapes, arrows, label wrapping, the sequence layout), so step 4 is bigger. Alternative 1: `mermaid`; least code, but its look is hard to bend, clicks have to be wired into its output, and it is a very large package. Alternative 2: no library at all and our own graph layout; fine for a sequence, but arrows around groups are easy to get ugly |
| Model | Sonnet (a constant in `prPicture.ts`) | Choosing the right picture is a judgement task. One real run on a feature commit of this repo (9 files, a diff of about 31,000 characters) took 19 seconds and cost $0.09; the cost of each run is in the button's tooltip. Haiku was not tried: the expectation that it mirrors the file list is untested |
| Where the SVG is made | A text function (`renderSvg`), shown in the page with `v-html` | One output for the page, the template and the PNG. The price is that safety rests on escaping in one place, which is tested |
| Colours of an export | Light, with its own title | A picture that is pasted somewhere usually lands on a white page. The saved HTML page is dark, like the app |
| Tools for Claude | None, diff only | Same safety and speed as risk. The price: Claude only sees the changed lines and a few lines around them, so `context` nodes are partly guessed. See 10.7 for the deeper variant |
| When it runs | On a click only | It costs tokens |
| Where it shows | A section in the PR detail view | The picture belongs next to the description. A separate tab with zoom is a later step |

Limits to be honest about:

- The picture is Claude's reading of the diff and can be wrong. That is why every node links to its files, the section says who
  drew it and on which commit, and there is a redraw button.
- A very large PR is cut to the budget (`budgetDiff`), so the picture can miss files. The result says so (`trimmed`), like risk.
- Risk and picture each send the same diff to Claude. One combined call would save tokens; not worth the coupling for now.

### 10.7 Later, if the first version earns its place

- **Outline view for docs PRs**: per changed Markdown file its headings as a tree, with the added, changed and removed sections
  marked. No Claude needed (`fileSides` gives both versions, `markdown.ts` already finds headings).
- **The same picture for my own work**: "Branch vs base" and a single commit are also just a file list and a diff
  (`git diff <base>...HEAD`). Useful as a self-review before opening a PR.
- **A hint for the redraw**: a small text box ("focus on the sign-in flow") that is added to the prompt.
- **Deeper variant with tools**: run Claude in a checkout or worktree of the PR with read-only tools, so it can read the code
  around the change. Better context, slower, and it needs the PR checked out (a decision from section 9, "how far write access goes").
- **Data model view**: entities and fields for schema, type or contract changes (`erDiagram`).
- **Open the picture in its own tab** with zoom and pan.
- **Copy as Mermaid text**: the same JSON written out as Mermaid, for a PR description that should stay editable text (GitHub
  renders it). Only a text function, the `mermaid` package is not needed for it.
- **Mermaid in the Markdown preview** (open item of step 8) is now a separate choice; it no longer comes for free with this feature.
- **Hand off to a session**: an Ask Claude item that asks a Claude session for proper, keepable diagrams for the PR description.
  The in-app picture is the quick one for the reviewer; this is the one for the author.
- **Click a folder row of the change map** to scroll to it in "Files changed".

### 10.8 What was checked, and what was not (20 November 2026)

Checked:

- `npm test`: 126 tests in 15 files, all green (43 of them new, in three files). `npm run typecheck` and `npm run build` pass.
- One real headless run (`claude -p`, Sonnet, the picture schema) on the diff of commit `27b5194` of this repo. It returned a
  components view and a flow, both correct to the code, and both drew without overlap.
- The built app, driven by a script on an open PR with a saved (made-up) picture in a throwaway user-data folder: the change
  map, both pictures, hover, the file menu of a node with two files, a click on a node opening its diff tab, Save SVG and
  Save as page (with the save dialog replaced by a fixed path), no console errors. The saved page opens in a plain browser
  window, and its hover and "Parts and files" work.
- A docs-only PR shows "Documentation only (2 files): no behaviour changes to draw." with "Draw anyway", and no button.

Not checked:

- **Copy image.** The call reports success, but the clipboard could not be read from the session that tested it, so it is
  not confirmed that the image lands there. Electron 45 has a new clipboard API (`clipboard.write` with a `ClipboardItem`);
  the older `writeImage` is gone.
- **Draw this PR, clicked in the app on a real PR.** The parts were run for real (the Claude call, the parsing, the drawing),
  but not the whole chain from the button: `gh pr diff`, the run, and the write of the cache file.
- The real save dialog (it was replaced in the test).
- "Draw anyway" on a docs-only PR, and how good the pictures are on large PRs (the "done when" above still stands).

---

Random ideas:

- ~~create a visual representation of the PR~~ **Done**: [section 10](#10-pr-picture-a-visual-summary-of-a-pull-request)
- ~~images in PR description do not show.~~ **Done** (also images from private repos).
- button to approve a PR, without comments. 
- ~~Button to add new ideas or file bugs as issues on the GitHub repo of this project.~~ **Done**: Help menu (see Status).
