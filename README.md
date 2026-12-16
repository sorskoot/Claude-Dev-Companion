<div align="center">

# 🧭 Claude Dev Companion

![Electron](https://img.shields.io/badge/Electron-47848F?style=for-the-badge&logo=electron&logoColor=white)
![Vue](https://img.shields.io/badge/Vue_3-4FC08D?style=for-the-badge&logo=vuedotjs&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-lightgrey?style=for-the-badge)

**A Windows desktop app for reading git and GitHub pull requests next to your Claude sessions.**

</div>

> Review code with Claude, not around it: browse diffs and PRs, leave notes on lines, and send them to a Claude session in one prompt. Built on the `git` and `gh` CLIs, read-only apart from a few clearly named actions.

<div align="center">

<img src="assets/icon.svg" width="128" alt="Claude Dev Companion icon">

<br><br>

[Quick Start](#-quick-start) · [Features](#-features) · [Tech Stack](#-tech-stack) · [Roadmap](#-roadmap)

</div>

---

## 💡 Concept

Pull requests and local changes are easier to review when the tool that shows the diff can also talk to Claude. The app
shows changes, branches, commits, PRs and Markdown/HTML files in tabs, and starts Claude sessions with ready-made prompts
(summarize, review, handle a review comment). A prepared prompt in an interactive Claude session is not submitted until
you press Enter; **Analyze risk** and **Draw this PR** instead start a headless Claude request as soon as you click.
Opening PRs also reads their data from GitHub. See [Privacy and data flows](docs/PRIVACY.md) for what leaves the app
and what is kept locally.

It changes things in only these places: branch switching, fetch and fast-forward pull, clean-up of unused local branches
and worktrees, saving an exported PR picture, filing a bug or idea from the Help menu, and **Approve** and **Merge** on a
pull request.

---

## ✨ Features

| Feature | Description |
| --- | --- |
| **Changes** | Local changes vs HEAD, or compare two refs, in a read-only Monaco diff |
| **Notes for Claude** | Add notes on diff lines, then send them all to a Claude session as one prompt. Nothing goes to GitHub |
| **PRs** | Open PRs with checks, files, review threads and conversation; filter on Mine / To review; pin PRs |
| **Analyze risk** | Claude rates each changed file High / Med / Low, run headless in the background |
| **Draw this PR** | Claude describes a PR as up to three diagrams that the app draws; export as PNG, SVG or HTML |
| **Approve and Merge** | Both ask for confirmation; Merge is on only when GitHub reports the PR as ready |
| **Branches and clean-up** | List, fetch, check out; preview and delete unused **local** branches and worktrees |
| **Commits** | History per ref, with the files and diffs of each commit |
| **Files** | Rendered Markdown with live reload and Mermaid diagrams; isolated HTML preview with an explicit trusted-resource mode |
| **Tabs and windows** | One workspace per window; tabs are remembered per folder |
| **Claude sessions** | Start on Sonnet; PR prompts only go to the session of that PR |
| **App skills** | Put skills in `.claude/skills/<name>/SKILL.md` next to the .exe |

Full details of every feature: [docs/FEATURES.md](docs/FEATURES.md).

---

## 🚀 Windows installation

The release is a **portable Windows x64 executable**, not an installer. It targets Windows 10 and 11;
other Windows versions and architectures have not been established as supported. Node.js is bundled with
the app: you do not need to install Node.js to run it.

1. Install [Git for Windows](https://git-scm.com/install/windows) and the [GitHub CLI](https://cli.github.com/).
   Ensure `git` and `gh` are on PATH, then run `gh auth login` and `gh auth status` in a new terminal.
   The signed-in account needs access to the repositories you want to view.
2. For Claude features, install [Claude Code](https://code.claude.com/docs/en/setup), ensure `claude` is on PATH,
   and complete its authentication separately. Follow its current Windows prerequisites; Node.js is only
   needed if your chosen Claude Code installation method requires it.
3. Download `ClaudeDevCompanion-<version>-portable.exe` from the project's
   [GitHub Releases](https://github.com/sorskoot/Claude-Dev-Companion/releases), verify it as described below,
   then run it and open a repository folder. Restart the app after changing PATH or CLI authentication.

**Verify downloads.** New releases produced by the updated release workflow include a `.exe.sha256` file.
Download it from the same release and, in PowerShell in that folder, compare the hash manually:

```powershell
Get-FileHash .\ClaudeDevCompanion-<version>-portable.exe -Algorithm SHA256
Get-Content .\ClaudeDevCompanion-<version>-portable.exe.sha256
```

Replace `<version>` with the actual version in both commands. The hexadecimal hashes must match; otherwise
do not run the file. Older releases may not have a checksum file; GitHub's release asset SHA-256 digest,
when shown, can also be compared. A checksum delivered through the same release as the executable detects
corruption but does **not** independently authenticate the publisher if that release is compromised.
The workflow does not sign the executable or create a provenance attestation, and a matching hash is not
proof that the binary is safe. Windows SmartScreen may warn about an unknown publisher; do not bypass a
warning unless you have independently assessed and trust the download.

**Update:** close all app windows, download and verify the newer executable, then replace the old file or run
the new one from your chosen folder. The app does not install or update itself.

**Remove:** close all app windows and delete the portable executable. This does not remove your repositories,
Git, `gh`, Claude Code, their credentials, or the app's saved data. To remove the app profile too, first back
up anything you need, then delete the corresponding Claude Dev Companion folder under `%APPDATA%`. It contains
settings, recent paths, notes and cached PR analyses; see [Privacy and data flows](docs/PRIVACY.md).

**Troubleshooting:** If Git, `gh`, or Claude is not found, check `git --version`, `gh --version`, and
`claude --version` in a new terminal and restart the app after fixing PATH. If GitHub features fail, check
`gh auth status`, repository access and connectivity. If Claude features fail, start `claude` in a terminal
and check its authentication and prerequisites. If the file will not launch, check Windows security and
your organization's policies rather than disabling protection. Review [Privacy and data flows](docs/PRIVACY.md)
before using Claude analysis or running workspace commands.

## Development quick start

For source development on Windows, use Node.js 24 (the CI version), Git and GitHub CLI on PATH.
Authenticate `gh` for GitHub features and install/authenticate Claude Code for Claude features.

```bash
git clone https://github.com/sorskoot/Claude-Dev-Companion.git
cd Claude-Dev-Companion
npm ci
npm run dev
```

<details>
<summary>⚙ More commands</summary>

```bash
npm run build && npm start                      # production build, then run it
npx electron-vite preview -- C:\dev\some-repo   # open a folder directly
npm test                                        # unit tests
npm run test:preview-isolation                  # Electron integration test (disposable workspace and loopback only)
npm run typecheck
npm run pack                                    # unpacked app folder (electron-builder)
npm run dist                                    # single portable .exe in dist/
```

</details>

Third-party notice generation and release-maintenance guidance: [docs/THIRD-PARTY-LICENSES.md](docs/THIRD-PARTY-LICENSES.md).

---

## 🏗 Tech Stack

| Layer | Technology |
| --- | --- |
| Shell | Electron, electron-vite |
| UI | Vue 3, TypeScript |
| Diff and editor | Monaco |
| Diagrams | Mermaid |
| Data | `git` and `gh` CLIs (run without a shell) |

<details>
<summary>📁 Project Structure</summary>

```
src/
├── main/       Electron main process: git/gh calls (cli.ts), IPC, windows, cdc:// file protocol
├── preload/    Typed bridge; src/shared/api.ts is the IPC contract
└── renderer/   Vue 3 UI; Monaco is wrapped by components/DiffView.vue
```

</details>

---

## 🗺 Roadmap

- [x] Read-only git and PR viewer
- [x] Notes for Claude, risk analysis and PR pictures
- [x] Approve and Merge
- [ ] See [PLAN.md](PLAN.md) for the plan and current status

---

## 🤝 Contributing

Fork → `feature/name` → PR. PR titles must start with a type (`feat:`, `fix:`, `chore:`, ...).
See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, checks, and review guidance, and
[CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) for participation expectations.

## 🔒 Security

See [SECURITY.md](SECURITY.md) for supported versions and private vulnerability reporting.

---

## 📄 License

[Timmy Kokke](https://linkedin.com/in/timmykokke). Licensed under [MIT](LICENSE). This is an independent project and is not affiliated with or endorsed by Anthropic. "Claude" is a
trademark of Anthropic; the app uses repository UI artwork and does not use Anthropic's logo.
