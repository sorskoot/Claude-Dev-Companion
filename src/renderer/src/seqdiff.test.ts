import { describe, expect, it } from 'vitest'
import { diffSeq } from './seqdiff'

const kinds = (a: string[], b: string[]) =>
  diffSeq(a, b)
    .map((o) => o.t)
    .join(',')

describe('diffSeq', () => {
  it('reports identical sequences as all equal', () => {
    expect(kinds(['a', 'b'], ['a', 'b'])).toBe('eq,eq')
  })
  it('detects an addition in the middle', () => {
    expect(diffSeq(['a', 'c'], ['a', 'b', 'c'])).toEqual([
      { t: 'eq', a: 0, b: 0 },
      { t: 'add', b: 1 },
      { t: 'eq', a: 1, b: 2 }
    ])
  })
  it('detects a removal', () => {
    expect(diffSeq(['a', 'b', 'c'], ['a', 'c'])).toEqual([
      { t: 'eq', a: 0, b: 0 },
      { t: 'del', a: 1 },
      { t: 'eq', a: 2, b: 1 }
    ])
  })
  it('treats a changed item as delete plus add', () => {
    expect(kinds(['a', 'x', 'c'], ['a', 'y', 'c'])).toBe('eq,del,add,eq')
  })
  it('handles an empty side', () => {
    expect(kinds([], ['a'])).toBe('add')
    expect(kinds(['a'], [])).toBe('del')
  })
  it('finds the common subsequence in a reordering', () => {
    const ops = diffSeq(['a', 'b', 'c', 'd'], ['b', 'c', 'd', 'a'])
    expect(ops.filter((o) => o.t === 'eq')).toHaveLength(3)
  })
})
