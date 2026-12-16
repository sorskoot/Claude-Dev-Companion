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

## 🚀 Quick Start

Requires Node.js, `git`, and `gh` (logged in with `gh auth login`) on PATH.

```bash
git clone https://github.com/sorskoot/Claude-Dev-Companion.git
cd Claude-Dev-Companion
npm install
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
