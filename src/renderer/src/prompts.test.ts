import { describe, expect, it } from 'vitest'
import { EMPTY_TREE, WORKTREE } from '../../shared/api'
import { askAboutPr, explainPrFile, explainChange, explainCommit, fileRef, handleReviewComment, referenceFile, resolvePrConflict, reviewChange, reviewPr, summarizePr } from './prompts'

describe('prompts', () => {
  it('writes @mentions, and backticks for paths with spaces', () => {
    expect(fileRef('docs/a.md')).toBe('@docs/a.md')
    expect(fileRef('docs/my file.md')).toBe('`docs/my file.md`')
    expect(referenceFile('a.md')).toBe('@a.md ')
  })

  it('describes an uncommitted change, a new file, a ref comparison and a root commit', () => {
    const local = { base: 'HEAD', head: WORKTREE, path: 'src/a.ts', status: 'M' as const }
    expect(explainChange(local)).toContain('uncommitted changes to @src/a.ts')
    expect(explainChange(local)).toContain('git diff HEAD -- src/a.ts')
    expect(explainChange({ ...local, status: '?' })).toContain('new, untracked file @src/a.ts')

    const sinceBase = explainChange({ base: 'f'.repeat(40), head: WORKTREE, path: 'src/a.ts', status: 'M' })
    expect(sinceBase).toContain('since this branch left its base')
    expect(sinceBase).toContain('git diff ffffffff -- src/a.ts')

    const sha1 = 'a'.repeat(40)
    const sha2 = 'b'.repeat(40)
    const cmp = explainChange({ base: sha1, head: sha2, path: 'x y.ts', status: 'M' })
    expect(cmp).toContain('between aaaaaaaa and bbbbbbbb')
    expect(cmp).toContain('git diff aaaaaaaa bbbbbbbb -- "x y.ts"')

    expect(reviewChange({ base: EMPTY_TREE, head: sha2, path: 'a.ts', status: 'A' })).toContain('added in commit bbbbbbbb')
  })

  it('refers to commits and pull requests by number or short hash', () => {
    expect(explainCommit('c'.repeat(40))).toContain('git show cccccccc')
    expect(summarizePr(31)).toBe('/summarize-pr 31')
    expect(reviewPr(31)).toBe('/review-pr 31')
  })

  it('never produces a trailing newline (nothing may submit by itself)', () => {
    expect(explainCommit('c'.repeat(40)).endsWith('\n')).toBe(false)
    expect(summarizePr(1).includes('\n')).toBe(false)
  })
})

describe('app skill prompts', () => {
  it('call the skills and leave room to add details', () => {
    expect(resolvePrConflict(7)).toBe('/resolve-pr-conflict 7 ')
    const url = 'https://github.com/o/r/pull/12#discussion_r3456'
    expect(handleReviewComment(12, url)).toBe(`/handle-review-comment 12 ${url} `)
    expect(resolvePrConflict(7).includes('\n')).toBe(false)
  })
})

describe('pull request prompts', () => {
  it('fetch one file through the paged files endpoint, not gh pr diff', () => {
    const t = explainPrFile(9, 'src/a b.ts')
    expect(t).toContain('pulls/9/files')
    expect(t).toContain('"src/a b.ts"')
    expect(t).not.toContain('gh pr diff')
  })
  it('escapes a single quote in the path for the shell', () => {
    expect(explainPrFile(9, "src/it's.ts")).toContain(`"src/it'\''s.ts"`)
  })
  it('skip the full diff on a large PR', () => {
    expect(askAboutPr(9)).toContain('gh pr diff 9')
    const large = askAboutPr(9, true)
    expect(large).toContain('do not run gh pr diff 9')
    expect(large.endsWith('My question: ')).toBe(true)
  })
})
