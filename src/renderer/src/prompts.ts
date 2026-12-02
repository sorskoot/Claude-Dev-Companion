import { EMPTY_TREE, WORKTREE, type GitSource } from '../../shared/api'

// Prepared prompts for the "Ask Claude" actions. They are only text for the user to review and send:
// Claude fetches the actual file or diff itself, so nothing is embedded here.

/** `@path` mention; paths with whitespace are written in backticks (a plain mention would be cut at the space). */
export const fileRef = (path: string): string => (/\s/.test(path) ? `\`${path}\`` : `@${path}`)

const quote = (path: string): string => (/\s/.test(path) ? `"${path}"` : path)
const short = (rev: string): string => (/^[0-9a-f]{40}$/i.test(rev) ? rev.slice(0, 8) : rev)

/** Just the mention, with a trailing space so the user can keep typing. */
export const referenceFile = (path: string): string => `${fileRef(path)} `

export const summarizeFile = (path: string): string => `Summarize ${fileRef(path)} in a few bullets: the key points and anything that needs a decision.`

export const reviewFile = (path: string): string => `Review ${fileRef(path)} and point out mistakes, gaps and unclear parts.`

export function describeChange(src: GitSource): { subject: string; how: string } {
  const f = fileRef(src.path)
  const p = quote(src.path)
  if (src.head === WORKTREE && src.base !== 'HEAD') {
    // 'Branch vs base' view: everything since the branch left the base, including uncommitted work.
    return src.status === '?'
      ? { subject: `the new, untracked file ${f}`, how: 'Read the file.' }
      : { subject: `my changes to ${f} since this branch left its base (including uncommitted work)`, how: `Use git diff ${short(src.base)} -- ${p}.` }
  }
  if (src.head === WORKTREE) {
    return src.status === '?'
      ? { subject: `the new, untracked file ${f}`, how: 'Read the file.' }
      : { subject: `my uncommitted changes to ${f}`, how: `Use git diff HEAD -- ${p}.` }
  }
  if (src.base === EMPTY_TREE) {
    return { subject: `${f} as added in commit ${short(src.head)}`, how: `Use git show ${short(src.head)} -- ${p}.` }
  }
  return {
    subject: `the changes to ${f} between ${short(src.base)} and ${short(src.head)}`,
    how: `Use git diff ${short(src.base)} ${short(src.head)} -- ${p}.`
  }
}

export function explainChange(src: GitSource): string {
  const d = describeChange(src)
  return `Explain ${d.subject}: what changed and why it matters. ${d.how}`
}

export function reviewChange(src: GitSource): string {
  const d = describeChange(src)
  return `Review ${d.subject} for bugs, risks and unclear code. ${d.how}`
}

export const explainCommit = (hash: string): string =>
  `Explain commit ${short(hash)}: what it changes and why. Use git show ${short(hash)}.`

// These call the app skills in .claude/skills; the instructions live in the skill.
export const summarizePr = (n: number): string => `/summarize-pr ${n}`

export const reviewPr = (n: number): string => `/review-pr ${n}`

/** Ends with a space so the user can add details before sending. */
export const resolvePrConflict = (n: number): string => `/resolve-pr-conflict ${n} `

/** Ends with a space so the user can add details before sending. */
export const handleReviewComment = (n: number, url: string): string => `/handle-review-comment ${n} ${url} `

/** Context for a question about the PR, ending in a space so the user types the question right after it. */
export const askAboutPr = (n: number): string =>
  `I have a question about pull request #${n}. Use gh pr view ${n} --comments and gh pr diff ${n} for context. My question: `

export const explainPrFile =(n: number, path: string): string =>
  `Explain the changes to ${fileRef(path)} in pull request #${n}: what changed and why it matters. Use gh pr diff ${n}.`

export const reviewPrFile = (n: number, path: string): string =>
  `Review the changes to ${fileRef(path)} in pull request #${n} for bugs, risks and unclear code. Use gh pr diff ${n}.`
