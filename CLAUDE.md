# Working in this repo

## Branch names

Do not use the default `claude/...` branch names. Name branches `type/short-description`, where
`type` is one of the PR title types below (`feat`, `fix`, `docs`, `chore`, and so on), for example
`feat/diff-search` or `fix/tar-audit`. Use lowercase and hyphens, and keep the description short.
If a session starts on a `claude/...` branch, rename it (`git branch -m type/short-description`)
before pushing or opening a PR.

## Starting a worktree

A new worktree branches from local `main`, which may be behind `origin/main`. Before making
changes, run `git fetch origin` and make sure the branch is based on the latest `origin/main`
(`git rebase origin/main` if it is not). Do this again before opening a PR.

## PR titles (and commit messages)

The PR title becomes the commit on `main`, and that commit decides the next release version. CI
(`.github/workflows/pr-title.yml`) rejects titles that do not match:

```
^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([^)]+\))?!?: .+
```

Format: `type(optional-scope)!: short description`

- `feat`: a new user-facing feature. Gives a **minor** release.
- `fix`: a bug fix. Patch release.
- `docs`: documentation only.
- `style`: formatting or visual polish with no behaviour change.
- `refactor`: code restructuring with no behaviour change.
- `perf`: a performance improvement.
- `test`: adding or fixing tests.
- `build`: build system, dependencies, packaging.
- `ci`: CI and workflow changes.
- `chore`: anything else that is not user-facing (icons, assets, housekeeping).
- `revert`: reverting an earlier change.
- Optional scope in parentheses, for example `fix(diff): ...`.
- A `!` before the colon marks a breaking change, for example `feat!: ...`.
- Use lowercase after the colon, imperative mood, no trailing period, for example
  `chore: replace imitation Claude logo with a neutral sparkle icon`.

Always check a title against this before running `gh pr create`.

## PR descriptions

When opening or updating a PR, always write the title and description with the
`write-pr-description` skill. Do not write the body inline.
