import { describe, expect, it } from 'vitest'
import { latestTag, nextVersion } from './next-version.mjs'

describe('latestTag', () => {
  it('compares numbers, not text, and ignores other tags', () => {
    expect(latestTag(['v0.9.0', 'v0.10.0', 'v0.2.5', 'v1.0.0-rc.1', 'nightly'])).toBe('v0.10.0')
  })

  it('is undefined without a version tag', () => {
    expect(latestTag(['nightly'])).toBeUndefined()
  })
})

describe('nextVersion', () => {
  it('bumps the minor version for a feature', () => {
    for (const subject of ['feat: a (#1)', 'feat(ui): a', 'feat!: a']) {
      expect(nextVersion('v1.2.3', ['fix: b', subject])).toBe('1.3.0')
    }
  })

  it('bumps the patch version for anything else', () => {
    expect(nextVersion('v1.2.3', ['fix: a', 'chore: feat: b', 'feature work'])).toBe('1.2.4')
  })

  it('starts from 0.0.0 without a tag', () => {
    expect(nextVersion(undefined, ['feat: a'])).toBe('0.1.0')
  })

  it('releases nothing without new commits', () => {
    expect(nextVersion('v1.2.3', [])).toBeUndefined()
  })
})
