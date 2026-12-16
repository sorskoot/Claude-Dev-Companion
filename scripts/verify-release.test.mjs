import { describe, expect, it } from 'vitest'
import { verifyRelease } from './verify-release.mjs'

const run = { id: 1, head_sha: 'abc', head_branch: 'main', event: 'push', run_number: 1, status: 'completed', conclusion: 'success' }
const jobs = ['Detect code changes', 'Typecheck, test, build', 'Dependency audit']
  .map((name) => ({ name, status: 'completed', conclusion: 'success' }))
const input = () => ({ sha: 'abc', mainSha: 'abc', ref: 'refs/heads/main', protectedRef: 'true', runs: [run], jobs: () => jobs })

describe('release eligibility', () => {
  it('accepts a successful main push and all required jobs for the exact tip', () => {
    expect(verifyRelease(input())).toBe(1)
  })

  it('rejects other refs, unprotected main and a moved main tip', () => {
    for (const change of [{ ref: 'refs/heads/feature' }, { protectedRef: 'false' }, { mainSha: 'def' }]) {
      expect(() => verifyRelease({ ...input(), ...change })).toThrow()
    }
  })

  it('rejects missing, different-commit, PR, pending, or failed CI', () => {
    for (const runs of [[], [{ ...run, head_sha: 'def' }], [{ ...run, event: 'pull_request' }],
      [{ ...run, status: 'in_progress', conclusion: null }], [run, { ...run, run_number: 2, conclusion: 'failure' }]]) {
      expect(() => verifyRelease({ ...input(), runs })).toThrow()
    }
  })

  it('rejects skipped or missing required jobs', () => {
    for (const altered of [jobs.slice(1), jobs.map((job, i) => i === 1 ? { ...job, conclusion: 'skipped' } : job)]) {
      expect(() => verifyRelease({ ...input(), jobs: () => altered })).toThrow()
    }
  })
})
