---
name: review-pr
description: Review a GitHub pull request of the open workspace and list concrete problems with file and line. Use when the user asks to review, check or look over a PR by number.
argument-hint: <pr number>
---

# Review a pull request

App skill of Claude Dev Companion (the "Review this PR" action runs `/review-pr <number>`).
The PR number is: $ARGUMENTS (ask for it if it is empty).

1. Read the PR with `gh pr view <number>` and `gh pr diff <number>`. If that fails or is cut off (the PR is very large), do not retry it: list the files with `gh api --paginate repos/:owner/:repo/pulls/<number>/files --jq '.[].filename'` and read the patch of single files (the same endpoint, filtered with `select(.filename == "<path>") | .patch`), starting with the most important ones; say which files you could not cover.
2. Look for bugs, risky changes, missing tests and unclear code. Read the surrounding code when the diff is not enough.
3. Answer with a short list: `path:line` - the problem - a suggested fix. Put the most serious first.
4. Change nothing and post nothing to GitHub unless the user asks.
