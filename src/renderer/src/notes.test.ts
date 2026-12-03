import { describe, expect, it } from 'vitest'
import { WORKTREE } from '../../shared/api'
import { lineLabel, mapOriginalLine, notesAskOptions, notesPrompt, parseNotes, targetKey, type DiffNote } from './notes'

const local = { kind: 'git' as const, source: { base: 'HEAD', head: WORKTREE, path: 'src/a.ts', status: 'M' as const } }
const note = (over: Partial<DiffNote>): DiffNote => ({
  id: 'x',
  target: local,
  side: 'modified',
  startLine: 1,
  endLine: 1,
  code: '',
  body: 'body',
  createdAt: 0,
  ...over
})

describe('notes', () => {
  it('labels lines, ranges and the old side', () => {
    expect(lineLabel({ side: 'modified', startLine: 4, endLine: 4 })).toBe('Line 4')
    expect(lineLabel({ side: 'modified', startLine: 4, endLine: 6 })).toBe('Lines 4-6')
    expect(lineLabel({ side: 'original', startLine: 2, endLine: 2 })).toBe('Old line 2')
  })

  it('keys a note by the diff it was written on', () => {
    expect(targetKey(local)).toBe(`git:HEAD:${WORKTREE}:src/a.ts`)
    expect(targetKey({ kind: 'pr', number: 7, path: 'b.ts' })).toBe('pr:7:b.ts')
  })

  it('builds one prompt, grouped per diff and sorted by line', () => {
    const text = notesPrompt([
      note({ id: '1', startLine: 9, endLine: 9, code: '  return x  ', body: 'Second' }),
      note({ id: '2', startLine: 3, endLine: 5, code: 'const a = `b`', body: 'First\nover two lines' }),
      note({ id: '3', target: { kind: 'pr', number: 12, path: 'docs/my file.md' }, side: 'original', startLine: 2, endLine: 2, body: 'Why removed?' })
    ])
    expect(text).toContain('About my uncommitted changes to @src/a.ts. Use git diff HEAD -- src/a.ts.\n- Lines 3-5: `` const a = `b` ``\n  First\n  over two lines\n- Line 9: `return x`\n  Second')
    expect(text).toContain('About the changes to `docs/my file.md` in pull request #12. Get just this file\'s diff with: gh api --paginate repos/:owner/:repo/pulls/12/files --jq \'.[] | select(.filename == "docs/my file.md") | .patch\'\n- Old line 2\n  Why removed?')
    // Groups are ordered by path.
    expect(text.indexOf('docs/my file.md')).toBeLessThan(text.indexOf('@src/a.ts'))
  })

  it('maps old lines onto the new side for the inline view', () => {
    const changes = [
      // 2 lines inserted after old line 2
      { originalStartLineNumber: 2, originalEndLineNumber: 0, modifiedStartLineNumber: 3, modifiedEndLineNumber: 4 },
      // old 5-7 replaced by new 7
      { originalStartLineNumber: 5, originalEndLineNumber: 7, modifiedStartLineNumber: 7, modifiedEndLineNumber: 7 },
      // old 10 deleted (new side: after line 9)
      { originalStartLineNumber: 10, originalEndLineNumber: 10, modifiedStartLineNumber: 9, modifiedEndLineNumber: 0 }
    ]
    expect(mapOriginalLine(1, changes)).toBe(1)
    expect(mapOriginalLine(2, changes)).toBe(2)
    expect(mapOriginalLine(3, changes)).toBe(5)
    expect(mapOriginalLine(6, changes)).toBe(7)
    expect(mapOriginalLine(8, changes)).toBe(8)
    expect(mapOriginalLine(10, changes)).toBe(9)
    expect(mapOriginalLine(11, changes)).toBe(10)
    expect(mapOriginalLine(1, [{ originalStartLineNumber: 1, originalEndLineNumber: 1, modifiedStartLineNumber: 0, modifiedEndLineNumber: 0 }])).toBe(1)
  })

  it('reads saved notes defensively', () => {
    expect(parseNotes(null)).toEqual([])
    expect(parseNotes('not json')).toEqual([])
    expect(parseNotes('{"a":1}')).toEqual([])
    const good = note({ id: 'ok' })
    expect(parseNotes(JSON.stringify([good, { id: 'bad' }]))).toEqual([good])
  })
})

describe('notesAskOptions', () => {
  const onPr = (number: number): DiffNote => note({ target: { kind: 'pr', number, path: 'a.ts' } })

  it('lets local notes go into any session', () => {
    expect(notesAskOptions([note({})])).toBeUndefined()
  })

  it('keeps notes on one pull request, also with local ones, to the session of that pull request', () => {
    expect(notesAskOptions([onPr(2), onPr(2), note({})])).toEqual({ pr: 2 })
  })

  it('starts a new session for notes on several pull requests', () => {
    expect(notesAskOptions([onPr(1), onPr(2)])).toEqual({ newSession: 'Review notes' })
  })
})
