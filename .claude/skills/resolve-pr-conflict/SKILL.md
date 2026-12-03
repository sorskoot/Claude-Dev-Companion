---
name: resolve-pr-conflict
description: Analyze the merge conflict of a GitHub pull request of the open workspace with its base branch, and propose or apply a resolution only after the user agrees. Use when the user asks to look at, fix or resolve a PR's merge conflict by PR number.
argument-hint: <pr number>
---

# Resolve a pull request's merge conflict

App skill of Claude Dev Companion (the "Resolve conflict" action runs `/resolve-pr-conflict <number>`).
The PR number is: $ARGUMENTS (ask for it if it is empty).

1. Read the PR with `gh pr view <number>` (head and base branch) and `gh pr diff <number>`. If that fails or is cut off (the PR is very large), do not retry it: list the files with `gh api --paginate repos/:owner/:repo/pulls/<number>/files --jq '.[].filename'` and read the patch of single files (the same endpoint, filtered with `select(.filename == "<path>") | .patch`), starting with the most important ones; say which files you could not cover.
2. Analyze the conflict without changing anything yet: merge the base into the head in a worktree or scratch checkout, never in the user's working tree. Find which files conflict, what each side changed and why, and what a correct resolution looks like.
3. Then pick one:
   1. If you can resolve it with confidence, propose the resolution and show the resolved diff for the conflicted files. Apply it as a separate commit only after the user approves. Do not push.
   2. If it depends on decisions only the user can make, list the specific questions they need to answer.
   3. If it is too risky or unclear, say so and leave the conflict to the user.
4. The user may add details after the PR number; follow them.
