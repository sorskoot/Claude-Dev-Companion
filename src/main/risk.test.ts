import { describe, expect, it } from 'vitest'
import { budgetDiff, buildPrompt, parseRisk, RISK_SCHEMA, splitDiff, trimChunk } from './risk'

const fileDiff = (path: string, lines: number): string =>
  `diff --git a/${path} b/${path}\nindex 1..2 100644\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n` +
  Array.from({ length: lines }, (_, i) => `+line ${i}`).join('\n') +
  '\n'

describe('splitDiff', () => {
  it('splits per file and reads the path, also for added, deleted and renamed files', () => {
    const diff =
      fileDiff('src/a.ts', 2) +
      'diff --git a/old name.md b/old name.md\ndeleted file mode 100644\n--- a/old name.md\n+++ /dev/null\n@@ -1 +0,0 @@\n-x\n' +
      'diff --git a/x.ts b/y.ts\nsimilarity index 100%\nrename from x.ts\nrename to y.ts\n'
    expect(splitDiff(diff).map((c) => c.path)).toEqual(['src/a.ts', 'old name.md', 'y.ts'])
  })
})

describe('trimChunk', () => {
  it('keeps short diffs and cuts long ones at a line boundary with a note', () => {
    const d = fileDiff('a.ts', 100)
    expect(trimChunk(d, 1e6)).toBe(d)
    const t = trimChunk(d, 200)
    expect(t.length).toBeLessThan(260)
    expect(t).toMatch(/more lines of this file left out/)
    expect(t.startsWith('diff --git a/a.ts')).toBe(true)
  })
})

describe('budgetDiff', () => {
  it('reduces lock files to their header and keeps the total near the budget', () => {
    const diff = fileDiff('package-lock.json', 500) + Array.from({ length: 50 }, (_, i) => fileDiff(`src/f${i}.ts`, 400)).join('')
    const r = budgetDiff(diff, 100_000)
    expect(r.trimmed).toBe(true)
    expect(r.text).toMatch(/package-lock\.json\n\[generated or lock file/)
    expect(r.text.length).toBeLessThan(110_000)
    // Every file still shows up, even when its diff did not fit.
    for (let i = 0; i < 50; i++) expect(r.text).toContain(`diff --git a/src/f${i}.ts`)
  })

  it('leaves a small diff untouched', () => {
    const diff = fileDiff('a.ts', 3)
    expect(budgetDiff(diff)).toEqual({ text: diff, trimmed: false })
  })
})

describe('parseRisk', () => {
  it('keeps known paths and valid levels, matching paths case-insensitively', () => {
    const r = parseRisk(
      {
        files: [
          { path: 'src/Auth.ts', level: 'high', reason: ' Removes the token check. ' },
          { path: 'README.md', level: 'low', reason: 'Docs only.' },
          { path: 'invented.ts', level: 'high', reason: 'x' },
          { path: 'src/b.ts', level: 'critical', reason: 'x' }
        ]
      },
      ['src/auth.ts', 'README.md', 'src/b.ts']
    )
    expect(r).toEqual({
      'src/auth.ts': { level: 'high', reason: 'Removes the token check.' },
      'README.md': { level: 'low', reason: 'Docs only.' }
    })
  })

  it('rejects an answer without a file list', () => {
    expect(() => parseRisk({ result: 'sorry' }, [])).toThrow(/no file list/)
  })
})

describe('prompt and schema', () => {
  it('lists every file and has no cmd.exe metacharacters in the schema', () => {
    const p = buildPrompt({ number: 7, title: 'T', body: '', files: [{ path: 'a.ts', additions: 1, deletions: 2 }], diff: 'D' })
    expect(p).toContain('- a.ts (+1 -2)')
    expect(p).toContain('(no description)')
    expect(RISK_SCHEMA).not.toMatch(/[|&<>^]/)
  })
})
