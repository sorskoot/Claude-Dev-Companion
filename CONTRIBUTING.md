# Contributing

Contributions are welcome. For a substantial change, open an issue first to
discuss the approach. For bugs and smaller improvements, a pull request is fine.

## Development setup

The app runs on Windows. Source development needs Node.js 24 and npm; Git is needed to clone the
repository and use its Git features. GitHub CLI and Claude Code are needed only for their respective
app features. See the [Windows quick start](README.md#-windows-quick-start) for setup and authentication.
Install dependencies and start the app with:

```bash
npm ci
npm run dev
```

## Changes and pull requests

- Keep changes focused and update relevant documentation.
- Use a descriptive branch name such as `feat/diff-search` or `fix/branch-list`.
- Use a pull request title in the repository's required format, such as
  `feat: add diff search` or `fix: handle missing branch`.
- Explain the problem and solution, include steps to verify the change, and
  mention any related issue.
- Be prepared to respond to review feedback. Review and merge timing depends on
  maintainer availability; no response time is guaranteed.

## Checks

Run the checks relevant to your change before opening a pull request:

```bash
npm test
npm run typecheck
```

For changes that affect packaging or application startup, also run:

```bash
npm run build
```
