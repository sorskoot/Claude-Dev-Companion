# Features in detail

Full behaviour reference, moved out of the README. Back to the [README](../README.md).

## What it does (v1, read-only apart from a few actions)

The app changes things in only these places: branch switching, fetch and fast-forward pull, the clean-up of unused local
branches and worktrees, saving an exported PR picture, filing a bug or idea from the Help menu, and **Approve** and
**Merge** on a pull request. Approve and Merge are the only buttons that change a pull request on GitHub. (Claude
sessions and your saved commands do what you let them do.) For what the app reads, sends to GitHub or Claude, and keeps
locally, see [Privacy and data flows](PRIVACY.md).

- One workspace per window (File > New Window, Ctrl+Shift+N; Open Folder, Ctrl+O). Opening a folder that is already open focuses its window.
- **Changes**: local changes vs HEAD, or compare two refs (merge-base like a PR), in a read-only Monaco diff. Toggle **Word wrap** in diffs or raw file previews; the choice is shared and remembered across restarts.
- **Binary diffs**: compare supported images side by side, with fade and difference modes; supported 3D models (`.gltf`, `.glb`, `.obj`, `.fbx`) show both versions side by side. These viewers are available for local changes and PR file reviews.
- **Notes for Claude**: in any diff (local changes, a commit, a compare, a PR file), hover a line and click the **+** in
  the gutter (drag for several lines, or select lines and right-click **Add note for Claude**). The note shows under
  the line, like a GitHub review comment. A bar above the tabs counts the notes, lists them (click one to jump to it)
  and has **Send to Claude**: all notes go into one prompt in a Claude session, grouped per file, with the line, the code
  and how Claude finds that version of the file (`git diff HEAD`, `git show <sha>`, `gh pr diff <n>`). You still press
  Enter. Sent notes are removed. Notes on one pull request go into that PR's session; notes on several get a new one.
  Unsent notes are kept per workspace folder. Nothing goes to GitHub.
- **Branches**: list, filter, fetch, checkout (asks first when there are uncommitted changes).
- **Clean up branches and worktrees** (Git menu, or the bin button in Branches). A preview lists what looks unused and
  why; you tick what goes and confirm. It deletes **local** branches and worktrees only, never anything on a remote.
  - Listed and ticked: branches merged into the default branch, and branches whose PR was merged into it with the tip
    still at the merged commit (this finds squash merges; needs `gh`, last 1000 merged PRs).
  - Listed but not ticked: a branch or detached worktree with no commits of its own (it may be new work; one merged by
    fast-forward can look the same, unless a merged PR shows otherwise), a branch whose upstream is gone (that does not
    prove it was merged; the preview counts the commits you would discard, also those shared only with other
    unconfirmed branches), a PR merged into another branch, and worktrees under `.claude/worktrees` (a Claude
    session may be using them).
  - Worktrees are listed when their branch is listed, when detached at a merged commit, or when their folder is gone.
    A branch that is checked out in a worktree can only go together with that worktree. **Ignored files** in a removed
    worktree (like `.env`) are lost; the preview names them.
  - Never removed: the current branch, the default branch, `main`, `master`, the main worktree, and a worktree that is
    locked, open in an app window, has uncommitted or untracked files (or edits hidden with assume-unchanged), is in the
    middle of a rebase, merge or bisect (also when its folder is missing), has a broken `.git` file, contains another worktree, or has a folder link that points outside it.
    Removal is never forced.
  - Every item is checked again right before it is deleted; what changed since the preview is skipped. The result says
    per item what happened, with the commit of each deleted branch so you can bring it back.
  - The app only knows what its own windows show. A worktree open in an editor or terminal is not detected, so look
    before you tick. Fetch first ("Fetch and scan again") for an up-to-date answer.
- **Commits**: history per ref, click a commit for its files and diffs.
- **PRs** (the tab **Git** opens on): open PRs of the repo, last updated first, description, checks, files, inline review threads, reviews, conversation.
  Filter the list on **Mine** (PRs you opened) or **To review** (you were asked to review, or have reviewed; team requests
  are not counted). Draft PRs are hidden by default; tick **drafts** to show them. Click the pin in a PR's top right corner
  to keep it in a **Pinned** group at the top, whatever the filter or draft setting. Pins are
  kept per repository (every worktree and window shares them) and go away when the PR is merged or closed.
  Each review thread has **Handle with Claude** in its header: it opens a new Claude session with a prompt to read that
  comment, fix it, commit, push, reply on the comment and resolve the thread. The prompt is prepared but not submitted
  until you press Enter.
  **Analyze risk** (above the changed files) has Claude rate every file High / Med / Low risk and impact, with the reason
  on hover, and can list the High files first. Clicking it immediately runs headless (`claude -p` with Haiku, PR title,
  body, changed-file list and diff piped in, no tools, your own Claude CLI setup); it does not wait for Enter. The diff
  may be shortened. The result is saved per PR in the app's user data folder (`pr-risk/`) and marked out of date when
  the PR gets new commits; it is not automatically deleted.
  Under the PR header a **change map** shows what kind of files changed (source, tests, docs, config, assets, generated) and
  in which folders, from the file list alone. The **Picture** section has **Draw this PR**: Claude describes the change as up
  to three diagrams (components, flow, sequence or states) and the app draws them, with added, changed and removed parts in
  colour. Clicking it immediately runs like the risk analysis (headless `claude -p`, here on Sonnet, PR title, body,
  changed-file list and diff piped in, no tools); it does not wait for Enter. The diff may be shortened. Results are saved per
  PR (`pr-picture/`) and marked out of date on new commits; they are not automatically deleted. Claude may answer that no picture helps, and a PR with only
  documents, assets or generated files is not sent at all (there is a "Draw anyway" link). In a picture: point at a box to
  follow its arrows, click it to open the diff of its file. **Copy image** (PNG, light colours), **Save SVG** and **Save as
  page** (one self-contained HTML file, built from `src/renderer/src/picture/template.html`) take it out of the app.
  The picture is Claude's reading of the diff, so it can be wrong. Details: [PLAN.md](../PLAN.md), section 10.
- **Approve and Merge** (in an open PR, under its header). Both ask for confirmation first.
  **Approve** takes an optional comment and is submitted for the commit you were looking at. It is off on your own PR.
  **Merge** is on only when GitHub reports the PR as ready: open, not a draft, mergeable, and merge state clean (or only
  optional checks not green); you also need write access. Otherwise the reason is shown. The confirmation names the PR, the
  base branch and the merge method, and offers only the methods the repository allows. If the PR got new commits or another
  base since you loaded it, nothing happens: refresh and look again. The app never bypasses branch rules, turns on
  auto-merge or deletes a branch (a repository set to delete merged branches still does; the confirmation says so).
  A repository that requires a merge queue refuses the merge: use GitHub for that.
- **Check out in VS Code Insiders** (in an open PR, under its header) checks out the PR in the current workspace using
  `gh pr checkout`, then opens that folder in VS Code Insiders. Uncommitted changes are confirmed first; Git may carry
  them over or refuse conflicting changes. Checkout does not force-reset a local branch.
- **Which session gets a prompt**: a prompt about a pull request (summarize, review, explain or review one of its files)
  only goes into a running session that was started for that PR (the one in front, else the one used last). When there
  is none, a new tab `PR #<n>` opens, so it is never typed into the session of another PR. **Ask a question in a new
  session** always opens a new tab, which then belongs to that PR. **Analyze conflict with Claude** and **Handle with
  Claude** also open a new tab, but it is a one-off task and never reused for other prompts. A PR session that holds
  text you have not sent (prepared or typed; until you press Enter, Ctrl+C without a selection or Esc in it) is skipped, so a `/command`
  is never pasted behind other text. Other prompts (files, local changes, commits) use the
  Claude session in front, else the one used last.
- **Claude sessions** start on Sonnet (`claude --model sonnet`), whatever your default is; switch with `/model` in the session.
- **Terminal copy**: select output and press Ctrl+C to copy it in Claude sessions, package.json scripts or saved-command
  tabs without stopping the command. With no text selected, Ctrl+C still goes to the CLI to interrupt it.
- **App skills**: put normal Claude skills in `.claude/skills/<name>/SKILL.md` next to the .exe (in dev: the project folder;
  `CDC_SKILLS_DIR` overrides the location). Claude sessions started by the app get that folder through `--add-dir`, so the
  skills exist in the app's sessions only, not in your other Claude sessions or in any repository. Read when a session
  starts, so open a new session after adding one. `npm run pack` copies the repo's `.claude/skills` next to the .exe;
  `review-pr` is an example.
- **Files**: Markdown (rendered, live reload) and HTML in a sandboxed iframe. HTML scripts are off by default.
  The isolated preview supports inline scripts/styles and embedded data/blob assets but blocks local and remote
  external resources. **Enable trusted resources** asks for explicit confirmation before allowing local and remote
  resources and network access, including WebRTC. This also allows the page and its dependencies to read workspace
  files and transmit them; requests may include credentials. Use it only if you trust all of them. The trusted mode remains sandboxed from app IPC;
  cross-document frame navigation, forms and popups remain blocked. Trust is not saved and resets on tab switch or preview close, workspace or
  document change, observed changes to the HTML file, and Reload. The file watcher can miss changes, and changes to
  dependencies are not watched: revoke trust if those change. **Open externally** uses your normal browser, outside
  these protections. The isolated mode relies on Chromium's CSP and `Connection-Allowlist` enforcement; this is
  defense in depth, not an OS firewall or a guarantee against browser bugs or untested side channels. HTML find
  requires scripts.
  Right-click a file in a file tree to reveal its local copy in the system file manager; files absent from disk report an error.
- **Mermaid**: ` ```mermaid ` blocks in rendered Markdown (PR text, files, rendered and rich diffs) show as diagrams,
  drawn locally in the dark theme. Click one to open it large. They are pictures: links in a diagram do not work and
  Find skips their text. A diagram with an error keeps showing its source, with the reason below it.
- **Tabs**: every document, change, pull request and Claude session opens in its own tab; clicking something that is
  already open brings its tab to the front. Drag to reorder, middle click to close, right-click for Close Others /
  Close to the Right / Close All / Reopen Closed Tab. Ctrl+Tab and Ctrl+Shift+Tab (or Ctrl+PageDown / PageUp) switch,
  Ctrl+W closes (Ctrl+F4 in a Claude tab, where Ctrl+W belongs to the prompt), Ctrl+Shift+T reopens.
  Closing the window moved to Ctrl+Shift+W. The open tabs are remembered per workspace folder and come back after a
  restart (not Claude sessions); a restored tab loads when it is first shown.
