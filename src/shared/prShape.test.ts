import { describe, expect, it } from 'vitest'
import { areasOf, fileKind, nothingToDraw, prShape, type ShapeFile } from './prShape'

const f = (path: string, additions = 10, deletions = 0): ShapeFile => ({ path, additions, deletions })

describe('fileKind', () => {
  it('sorts odd paths into the right kind', () => {
    const cases: Array<[string, string]> = [
      ['src/main/gh.ts', 'source'],
      ['src/renderer/src/style.css', 'source'],
      ['src/Api/Controllers/TaxController.cs', 'source'],
      ['src/main/risk.test.ts', 'test'],
      ['Foo.Tests/Bar.cs', 'test'],
      ['src/Module/UserServiceTests.cs', 'test'],
      ['tests/e2e/login.ts', 'test'],
      ['pkg/store_test.go', 'test'],
      ['README.md', 'docs'],
      ['docs/x.html', 'docs'],
      ['LICENSE', 'docs'],
      ['.github/workflows/ci.yml', 'config'],
      ['.gitignore', 'config'],
      ['package.json', 'config'],
      ['src/App/App.csproj', 'config'],
      ['electron.vite.config.ts', 'config'],
      ['Dockerfile', 'config'],
      ['package-lock.json', 'generated'],
      ['dist/app.js', 'generated'],
      ['src/vendor/lib.min.js', 'generated'],
      ['build/icon.png', 'asset'],
      ['assets\\logo.svg', 'asset']
    ]
    for (const [path, kind] of cases) expect(`${path}: ${fileKind(path)}`).toBe(`${path}: ${kind}`)
  })

  it('does not take a word that only contains "test" for a test', () => {
    expect(fileKind('src/latest/contest.ts')).toBe('source')
    expect(fileKind('src/attestation.cs')).toBe('source')
  })
})

describe('areasOf', () => {
  it('keeps one area per folder while there are few', () => {
    const g = areasOf([f('src/main/a.ts'), f('src/main/b.ts'), f('src/renderer/c.ts'), f('README.md')])
    expect([...g.keys()].sort()).toEqual(['', 'src/main', 'src/renderer'])
    expect(g.get('src/main')).toHaveLength(2)
  })

  it('merges the deepest folders into their parents when there are too many', () => {
    const files = Array.from({ length: 12 }, (_, i) => f(`src/feature/part${i}/file.ts`))
    const g = areasOf([...files, f('docs/a.md')], 4)
    expect([...g.keys()].sort()).toEqual(['docs', 'src/feature'])
    expect(g.get('src/feature')).toHaveLength(12)
  })

  it('stops at the root', () => {
    const files = Array.from({ length: 5 }, (_, i) => f(`file${i}.ts`))
    expect([...areasOf(files, 2).keys()]).toEqual([''])
  })
})

describe('prShape', () => {
  it('totals per kind and per folder, biggest folder first', () => {
    const s = prShape([f('src/main/a.ts', 60, 20), f('src/main/a.test.ts', 10, 0), f('README.md', 5, 5)])
    expect(s.files).toBe(3)
    expect(s.lines).toBe(100)
    expect(s.kinds.map((k) => [k.kind, k.files, k.lines])).toEqual([
      ['source', 1, 80],
      ['test', 1, 10],
      ['docs', 1, 10]
    ])
    expect(s.kinds.reduce((n, k) => n + k.share, 0)).toBeCloseTo(1)
    expect(s.areas.map((a) => a.path)).toEqual(['src/main', ''])
    expect(s.areas[0]).toMatchObject({ files: 2, additions: 70, deletions: 20, kind: 'source' })
    expect(s.verdict).toBe('code')
  })

  it('still shows a file without line counts', () => {
    const s = prShape([f('build/icon.png', 0, 0), f('src/a.ts', 3, 0)])
    expect(s.kinds.find((k) => k.kind === 'asset')!.share).toBeCloseTo(0.25)
  })

  it('gives every verdict', () => {
    expect(prShape([]).verdict).toBe('empty')
    expect(prShape([f('README.md'), f('docs/plan.md')]).verdict).toBe('docs-only')
    expect(prShape([f('README.md'), f('package-lock.json')]).verdict).toBe('docs-only')
    expect(prShape([f('src/a.test.ts')]).verdict).toBe('tests-only')
    expect(prShape([f('.github/workflows/ci.yml'), f('package.json')]).verdict).toBe('config-only')
    expect(prShape([f('build/icon.png')]).verdict).toBe('assets-only')
    expect(prShape([f('package-lock.json')]).verdict).toBe('generated-only')
    expect(prShape([f('README.md'), f('src/a.ts')]).verdict).toBe('code')
  })
})

describe('nothingToDraw', () => {
  it('stops documents, assets and generated files, and lets code, tests and config through', () => {
    expect(nothingToDraw(prShape([f('README.md'), f('PLAN.md')]))).toMatch(/Documentation only \(2 files\)/)
    expect(nothingToDraw(prShape([f('package-lock.json')]))).toMatch(/Generated or lock files only \(1 file\)/)
    expect(nothingToDraw(prShape([f('build/icon.png')]))).toMatch(/assets only/)
    expect(nothingToDraw(prShape([f('src/a.ts')]))).toBeNull()
    expect(nothingToDraw(prShape([f('src/a.test.ts')]))).toBeNull()
    expect(nothingToDraw(prShape([f('.github/workflows/ci.yml')]))).toBeNull()
  })
})
