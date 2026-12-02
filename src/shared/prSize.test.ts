import { describe, expect, it } from 'vitest'
import { isLargePr, LARGE_PR_FILES, LARGE_PR_LINES } from './prSize'

describe('isLargePr', () => {
  it('is false for a normal PR', () => expect(isLargePr(12, 300, 100)).toBe(false))
  it('is true at the file threshold', () => {
    expect(isLargePr(LARGE_PR_FILES - 1, 0, 0)).toBe(false)
    expect(isLargePr(LARGE_PR_FILES, 0, 0)).toBe(true)
  })
  it('is true at the changed-lines threshold', () => {
    expect(isLargePr(5, LARGE_PR_LINES - 1, 0)).toBe(false)
    expect(isLargePr(5, LARGE_PR_LINES - 100, 100)).toBe(true)
  })
})
