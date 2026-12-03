---
name: write-pr-description
description: Write a pull request description (and a matching PR title) from the branch's changes, using the repo's template with blue section headers. Use when the user asks to write, draft, generate or update a PR description or body, optionally for a PR number.
argument-hint: [pr number]
---

# Write a pull request description

The PR number is: $ARGUMENTS (optional; without it, describe the current branch against `main`).

1. Gather the changes:
   - With a number: `gh pr view <number>` and `gh pr diff <number>`.
   - Without: `git log main..HEAD --oneline` and `git diff main...HEAD`.
   - Read the touched files when the diff alone does not explain the why. Look for issue numbers in commits and the branch name.
2. Pick the title per CLAUDE.md: `type(optional-scope)!: short description`, lowercase, imperative, no trailing period. Check it against the regex in CLAUDE.md. The type also decides the release version, so choose it carefully.
3. Fill in the template below. Rules:
   - Headers use the blue form `## $\color{#01cdfe}{\textsf{TITLE}}$` exactly as shown (GitHub renders it; keep the `##`).
   - Explain the purpose and context, not just the title again. Lead with the problem, then the outcome.
   - Drop the HTML comments and any placeholder text in the final output.
   - Omit a section entirely when it has nothing real to say (`Breaking Changes`, `Related Issues`, `Screenshots`). Never leave "N/A" or empty headers.
   - No checkboxes. `Type of Change` is one line. `Verification` is a plain bullet list of what was actually done, never what was not. Run the tests/typecheck yourself before listing them; do not claim what you did not verify. Omit the section if nothing was verified.
   - `How to Test` lists concrete steps a reviewer can follow, including the commands (see `package.json`).
   - Use `Closes #n` only when the PR fully resolves the issue, otherwise `Refs #n`.
4. Show the title and body to the user. Only run `gh pr edit` or `gh pr create` when they ask. When creating or editing, pass the body from a file or here-string, not an inline shell string.
5. End the body with the attribution line given in the session's system instructions, when there is one.

## Template

```markdown
## $\color{#01cdfe}{\textsf{DESCRIPTION}}$
<Why this change exists, what it does, and the expected outcome. Enough context to review it standalone.>

## $\color{#01cdfe}{\textsf{TYPE OF CHANGE}}$
`<type>`: <what kind of change this is, matching the PR title type. Add "Breaking change" when it is one.>

## $\color{#01cdfe}{\textsf{CHANGES}}$
- **Added:** …
- **Changed:** …
- **Removed:** …

## $\color{#01cdfe}{\textsf{HOW TO TEST}}$
1. …
2. …

## $\color{#01cdfe}{\textsf{VERIFICATION}}$
- <Only what was actually done, e.g. "Typecheck, tests and build pass locally", "Added tests for X", "Updated the README".>

## $\color{#01cdfe}{\textsf{BREAKING CHANGES}}$
<What breaks and how to migrate. Omit if none.>

## $\color{#01cdfe}{\textsf{RELATED ISSUES}}$
Closes #<number>
Refs #<number>

## $\color{#01cdfe}{\textsf{SCREENSHOTS / LOGS}}$
<Before/after images, output or diagrams. Omit if none.>
```
