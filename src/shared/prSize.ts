// A pull request this big cannot be handled in one go by `gh pr diff` (GitHub refuses or cuts off huge diffs),
// so Claude is pointed at the file list and per-file patches instead.

/** From this many changed files on, a PR counts as too large to open in one go. */
export const LARGE_PR_FILES = 300
/** From this many added plus deleted lines on, a PR counts as too large to open in one go. */
export const LARGE_PR_LINES = 20_000

export function isLargePr(fileCount: number, additions: number, deletions: number): boolean {
  return fileCount >= LARGE_PR_FILES || additions + deletions >= LARGE_PR_LINES
}
