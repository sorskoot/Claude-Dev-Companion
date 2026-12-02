---
name: summarize-pr
description: Summarize a GitHub pull request of the open workspace: what it changes and why, in a few bullets. Use when the user asks to summarize or explain a PR by number.
argument-hint: <pr number>
---

# Summarize a pull request

App skill of Claude Dev Companion (the "Summarize this PR" action runs `/summarize-pr <number>`).
The PR number is: $ARGUMENTS (ask for it if it is empty).

1. Read the PR with `gh pr view <number>` and `gh pr diff <number>`. If that fails or is cut off (the PR is very large), do not retry it: list the files with `gh api --paginate repos/:owner/:repo/pulls/<number>/files --jq '.[].filename'` and read the patch of single files (the same endpoint, filtered with `select(.filename == "<path>") | .patch`), starting with the most important ones; say which files you could not cover.
2. Answer in a few bullets: what it changes and why, then anything that needs a decision or looks risky.
3. Change nothing and post nothing to GitHub.
