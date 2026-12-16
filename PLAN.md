# Claude Dev Companion: Plan

Claude Dev Companion is a Windows desktop app for reviewing Git changes and GitHub pull requests alongside Claude Code.
It uses Electron, Vue 3, and TypeScript, and keeps Git/GitHub access in the main process through `git` and `gh`.

## Current state

The app is usable for local review and PR work.

### Repository and workspaces

- Open one workspace per window, with a recent-workspaces list and command-line folder support.
- List and switch branches, fetch, fast-forward pull, switch worktrees, and open workspaces in new windows.
- Preview local changes, compare branches or a branch with its base, inspect commits, and show diffs in Monaco.
- Open a folder without Git for Markdown and HTML preview.
- Keep document, diff, PR, and Claude session tabs; remember ordinary tabs and window state.

### Pull requests

- List open PRs and filter by All, Mine, or Review requested.
- Show PR details, changed files, checks, reviews, conversation comments, and inline review threads.
- Add notes to diff lines and send grouped notes to Claude.
- Start headless Claude checks for PR risk and visual summaries.
- Approve and merge PRs behind confirmation; merge is limited to GitHub-approved states.
- Open images, including private-repository images, in PR descriptions.

### Documents and Claude

- Render Markdown with live reload, relative links, and search.
- Preview HTML in a sandboxed iframe with optional scripts and live reload.
- Run Claude Code in embedded terminal tabs, with prepared prompts for review and explanation.
- Restore ordinary tabs after restart and keep running terminal sessions in the app.
- Save and export PR pictures and PR risk summaries.

### Packaging

- Electron Builder produces an unpacked directory and a portable Windows executable.
- The app icon, taskbar app ID, README, and third-party-license generation are included.

## Known gaps

These are gaps to distinguish from deliberate scope choices:

- Commit filtering and full commit-message display are incomplete.
- Markdown does not yet have code highlighting, task lists, Mermaid, or outline navigation.
- HTML preview lacks back/forward history.
- The app does not have quick-open, a command palette, settings, or a light theme.
- GitHub fixtures, Playwright smoke coverage, and broader security tests are incomplete.
- Window position and sidebar state are not fully restored.
- Tags and commits are not consistently available in all compare pickers.
- Automatic live refresh during Claude runs is not implemented.
- Session history is not restored after a tab or window closes.
- The installer and Explorer context-menu integration are not implemented.

The app is not intended to be a general Git editor. Keep stage, commit, push, PR creation, and review-comment writing as explicit decisions rather than adding them silently.

## Next priorities

### Small improvements

1. Live refresh of local changes while Claude is running.
2. Viewed marks and next/previous file navigation for PR reviews.
3. Quick-open for workspace files.
4. Failed-check logs in the app.
5. Markdown code highlighting, task lists, Mermaid, and heading outline.
6. Fix or automate the remaining PR-picture export edge cases.

### Medium improvements

1. Resume and restore Claude sessions.
2. Keep Claude sessions attached when a window switches worktrees.
3. Restore window and sidebar state reliably.
4. Add settings for Git/GitHub/Claude commands, default base branch, theme, and font size.
5. Add a multi-repository overview for branch, change, and tracking state.
6. Add Playwright smoke tests for opening workspaces, switching branches, and previewing documents.

### Larger decisions

- Stage, commit, push, and create PR actions are outside the current product boundary unless a future UX makes write actions clear and reversible.
- Worktree and PR checkout actions require confirmation and a consistent write-action policy.
- Cross-repository and Azure DevOps support are separate feature areas, not an expansion of the current GitHub-only PR flow.

## PR picture

The PR picture feature has two layers:

1. A change map generated locally from the PR file list.
2. Optional Claude-generated visual summaries of up to three components, flow, sequence, or state views.

Claude receives the PR title, description, file list, and a bounded diff, with no tools. It returns structured JSON; the app validates paths and limits, and renders the result as SVG.

Rules for this feature:

- Never run Claude automatically.
- Do not draw docs-only, assets-only, or generated-only PRs unless the user chooses **Draw anyway**.
- A picture is an interpretation of the diff, not a source of truth.
- Link diagram nodes to the real changed files.
- Cache the result by PR and mark it stale after new commits.
- Keep export, security, and model parsing independent and testable.

### PR picture follow-ups

- Outline documentation changes without Claude.
- Draw the visual summary for a local branch or a single commit.
- Add an optional redraw prompt for a specific concern.
- Open a separate zoomable picture tab.
- Add a deeper, tools-enabled variant that can inspect surrounding source.

## Architecture notes

- The main process owns CLI execution and IPC.
- The preload bridge exposes a typed, narrow API.
- The renderer is Vue 3 with plain reactive state.
- Monaco renders diffs; Xterm renders Claude sessions.
- Structured output is preferred: Git porcelain/formatters and `gh` JSON/API calls.
- CLI arguments use argument arrays, not shell strings.
- Untrusted Markdown is sanitized; HTML preview is isolated with a sandbox and strict host CSP.

## Decisions

- GitHub is the only hosting integration.
- Git operations are primarily read-only; checkout, fetch/pull, cleanup, Approve, and Merge are explicit write actions.
- PR access is scoped to the open repository.
- HTML scripts are allowed but isolated.
- Monaco is retained for diff and future editor work.
