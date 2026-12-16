import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { canFetchFiles, needsCodeChecks } from './detect-code-changes.mjs'

const metadata = count => ({ changed_files: count, head: { sha: 'head' }, base: { sha: 'base' } })
const check = (files, before = metadata(files.length), after = before) =>
  needsCodeChecks(before, [files], after, 'head', 'base')
const file = (filename, status = 'modified', previous_filename) => ({ filename, status, previous_filename })

describe('PR change detection', () => {
  it('skips code checks only for complete docs-only changes, including docs renames', () => {
    assert.equal(check([file('README.md'), file('docs/new.md', 'renamed', 'docs/old.md'), file('LICENSE')]), false)
  })

  it('runs code checks for code and code-to-doc renames', () => {
    assert.equal(check([file('src/app.ts')]), true)
    assert.equal(check([file('docs/app.md', 'renamed', 'src/app.ts')]), true)
    assert.equal(check([file('src/app.ts', 'renamed', 'docs/app.md')]), true)
  })

  it('runs code checks for capped, missing, incomplete, or unknown results', () => {
    assert.equal(canFetchFiles(2999), true)
    assert.equal(canFetchFiles(3000), false)
    assert.equal(canFetchFiles(undefined), false)
    assert.equal(check([file('README.md')], metadata(3001)), true)
    assert.equal(check([file('README.md')], metadata(3000)), true)
    assert.equal(check([file('README.md')], metadata(2)), true)
    assert.equal(check([]), true)
    assert.equal(check([file('README.md', 'renamed')]), true)
    assert.equal(check([file('README.md', 'unknown')]), true)
    assert.equal(needsCodeChecks({}, null, {}, 'head', 'base'), true)
  })

  it('runs code checks if the PR changes during detection or does not match the event', () => {
    assert.equal(check([file('README.md')], metadata(1), metadata(2)), true)
    assert.equal(needsCodeChecks(metadata(1), [[file('README.md')]], metadata(1), 'other', 'base'), true)
    assert.equal(needsCodeChecks(metadata(1), [[file('README.md')]], metadata(1), 'head', ''), true)
  })

  it('writes the workflow output and fails on unreadable API data', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ci-detection-'))
    try {
      const before = join(dir, 'before.json')
      const files = join(dir, 'files.json')
      const output = join(dir, 'output')
      writeFileSync(before, JSON.stringify(metadata(1)))
      writeFileSync(files, JSON.stringify([[file('README.md')]]))
      const run = () => spawnSync(process.execPath, ['scripts/detect-code-changes.mjs', before, files, before], {
        env: { ...process.env, PR_HEAD: 'head', PR_BASE: 'base', GITHUB_OUTPUT: output },
        encoding: 'utf8'
      })
      assert.equal(run().status, 0)
      assert.equal(readFileSync(output, 'utf8'), 'code=false\n')
      writeFileSync(before, JSON.stringify(metadata(3001)))
      const preflight = spawnSync(process.execPath, ['scripts/detect-code-changes.mjs', '--can-fetch', before], { encoding: 'utf8' })
      assert.equal(preflight.status, 0)
      assert.equal(preflight.stdout.trim(), 'false')
      writeFileSync(files, '{')
      assert.notEqual(run().status, 0)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
