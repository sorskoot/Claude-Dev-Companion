import { describe, expect, it } from 'vitest'
import { findOffsets } from './find'

describe('findOffsets', () => {
  it('finds case-insensitive, non-overlapping matches', () => {
    expect(findOffsets('Foo foo FOO', 'foo')).toEqual([0, 4, 8])
    expect(findOffsets('aaaa', 'aa')).toEqual([0, 2])
  })
  it('returns nothing for an empty query or no match', () => {
    expect(findOffsets('abc', '')).toEqual([])
    expect(findOffsets('abc', 'x')).toEqual([])
  })
})
