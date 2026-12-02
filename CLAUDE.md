# Working in this repo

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
