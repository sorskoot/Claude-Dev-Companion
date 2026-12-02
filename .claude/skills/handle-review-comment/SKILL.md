---
name: handle-review-comment
description: Handle one inline review comment on a GitHub pull request of the open workspace: check it, fix it, commit, push, reply on the comment and resolve the thread. Use when the user asks to deal with, fix or answer a review comment by PR number and comment URL.
argument-hint: <pr number> <comment url>
---

# Handle a review comment

App skill of Claude Dev Companion (the "Ask Claude to handle this comment" action runs `/handle-review-comment <number> <url>`).
The arguments are: $ARGUMENTS (a PR number, then the URL of the comment, like `https://github.com/<owner>/<repo>/pull/<n>#discussion_r<id>`; ask for what is missing). The user may add details after the URL; follow them.

1. Read the comment: `gh pr view <number> --comments`, and `gh api repos/<owner>/<repo>/pulls/comments/<id>` for its file, line and text. Read the code it is about.
2. Decide whether the comment is right. If you disagree, or need an answer from the user first, stop and ask before changing, pushing, replying or resolving anything.
3. If it is right, do these in order:
   1. Fix it.
   2. Commit.
   3. Push. Push before replying, so the reply never mentions a commit that is not on the PR yet.
   4. Post a short reply on that comment with what you did and the commit hash: `gh api repos/<owner>/<repo>/pulls/<number>/comments/<id>/replies -f body=...`
   5. Resolve the thread (GraphQL `resolveReviewThread`; find the thread id through `reviewThreads` on the PR).
4. Tell the user what you changed and what you posted.
