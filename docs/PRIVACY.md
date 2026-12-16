# Privacy and data flows

This page describes what Claude Dev Companion does with workspace, pull request and preference data. It does not describe
the retention or privacy practices of GitHub, Claude Code, Git, or other tools and services you choose to use.

## What goes where

| Feature | When it happens | Data and destination |
| --- | --- | --- |
| Local files and Git | When you open a workspace or use its Git views/actions | The app reads files and runs Git locally. `Fetch` contacts the configured Git remote; `Pull` also updates the local branch. Branch/worktree cleanup deletes only the selected local items. |
| Pull request views | When the PR list or a PR is loaded/refreshed, or you open its files | The `gh` CLI requests PR metadata, checks, reviews, comments, threads, changed-file lists, diffs and file contents from GitHub. These requests use the active `gh` authentication for the repository's host. Viewing a PR does not by itself send it to Claude. |
| GitHub images in PR text | When a supported GitHub image is displayed | The app fetches the image from GitHub. For repository images it uses the GitHub contents API and `gh auth token`; for GitHub user attachments it may ask GitHub's Markdown API for a short-lived signed image URL, then fetch that image. Supported image URLs are HTTPS GitHub or `githubusercontent.com` hosts; requests may carry the `gh` token to those hosts. |
| Prepared Claude prompts | When you choose an action such as summarize, review, explain, handle a comment, or send notes | The app puts the generated prompt in an interactive Claude Code session. It is not submitted by the app until you press Enter. Prompts can include selected local or PR diff context, file paths, code and your notes. Once sent, the Claude CLI handles it using your own Claude login and configuration. |
| **Analyze risk** | Immediately when you click the button | The app gets the PR title, body, changed-file list and diff through `gh`, then sends a prompt containing that material to a headless `claude -p` request (Haiku). The diff can be shortened for size. It uses your Claude CLI login/configuration; this action does not wait for Enter. |
| **Draw this PR** / **Draw anyway** | Immediately when you click either action | The app gets the same categories of PR data and sends them in a prompt to a headless `claude -p` request (Sonnet). The diff can be shortened for size. This action does not wait for Enter. By default, the app skips this request for PRs whose file list indicates that a picture is unlikely to help; **Draw anyway** overrides that skip. |
| Approve or merge a PR | After you choose the action and confirm it | The app uses `gh` and your GitHub authentication to submit the approval (including an optional comment) or merge request to GitHub. |
| Report a bug or suggest an idea | When you submit the feedback form | The title and description you entered, plus the app version and Windows version, are sent through `gh` to create a **public GitHub issue** in the app's repository. Do not include secrets or private code. |
| Open an external link | When you click a link that the app opens externally | The URL is opened in your default browser. The destination then receives the usual request data for that website. |
| Export a PR picture | When you choose **Copy image**, **Save SVG**, or **Save as page** | Copy places the generated image on the system clipboard. Save writes the generated image/page to the path you choose. The app does not upload the export. |

The headless analysis requests run without Claude tools, with session persistence disabled, and from the operating system's
temporary directory rather than the workspace. This avoids loading that workspace's Claude project settings for those
requests; it does not control how your configured Claude CLI or its service processes submitted data. The CLI inherits
your environment and authentication configuration, which may affect the service or endpoint it uses.

There is no first-use confirmation dialog for **Analyze risk** or **Draw this PR**. The buttons start the request
immediately; their labels/tooltips describe the action. Do not use them on a PR unless sending its title, description,
file list and (possibly shortened) diff through your configured Claude CLI is appropriate.

## Data kept on this computer

- Review notes are saved in the app's renderer storage per workspace. They can contain your note text, the selected code
  line, file path, and the diff/PR they refer to. **Send to Claude** removes those notes from the notes list after
  preparing the prompt; the prompt itself remains in the Claude session until you send or clear it.
- Open viewer tabs and their PR numbers, file paths and titles, plus display preferences, PR pins and filters, are saved
  in renderer storage so they can be restored. Claude sessions themselves are not restored when the window closes.
- The app's Electron `userData` folder contains recent workspace paths (up to 15), saved commands, and per-process
  files listing which folders are open. Those files are removed when the process closes normally; stale files from a
  process that did not close normally are removed during a later cleanup scan. Saved commands are associated with a
  workspace path and can be removed from the saved-command list.
- **Analyze risk** results are written as JSON under `userData/pr-risk/`; **Draw this PR** results are written under
  `userData/pr-picture/`. Each file is keyed by repository and PR number and contains the result and metadata such as
  the PR head commit, model, date and reported cost. These files are reused when reopening the PR and marked stale when
  its head commit changes; the app does not automatically delete them or provide a cache-clearing control.
- GitHub PR comparison SHAs and image responses are cached in memory/HTTP cache respectively. Image responses use a
  one-hour cache header; they are not part of the PR result JSON files.
- Exported files and clipboard contents are outside the app's result cache and remain until you remove or replace them.

The app has no in-app control to erase all saved renderer or `userData` data. To clear app profile data, close the app
and remove the relevant files from Electron's user-data location for your installation. Removing the whole app profile
also removes unrelated saved settings and commands, so back up anything you want to keep. Removing only `pr-risk` or
`pr-picture` clears those result caches without deleting workspace files or Git data.

## Workspaces and commands

The app runs Git, `gh`, Claude Code, and any package script or saved command you explicitly start with your operating
system account and the selected workspace as their working directory. Scripts and saved commands can perform their own
file, network, or service operations; their behavior is not limited to the data flows above. Claude Code interactive
sessions can also use tools and project configuration according to your Claude setup. Review a workspace and its
commands before running them, especially if it came from an untrusted source.

HTML previews start isolated, with scripts off and local and network resources blocked. **Enable trusted resources**
requires confirmation and allows the page and its dependencies to read workspace files and send data over the network,
including via WebRTC; requests may include credentials. This trust is temporary, but referenced dependencies can change while it is active and are not
watched. The app's read-only local file viewer does not make project files or commands trustworthy. See
[Features](FEATURES.md) for reset behavior and isolation limitations.

For detailed feature behavior, see [Features](FEATURES.md).
