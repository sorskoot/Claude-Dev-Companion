import { describe, expect, it } from 'vitest'
import { defaultTicks, tickedItems, toggleTick } from './cleanup'
import type { CleanupItem } from '../../shared/api'

const item = (kind: CleanupItem['kind'], id: string, extra: Partial<CleanupItem> = {}): CleanupItem => ({
  kind,
  id,
  branch: id,
  sha: 'a'.repeat(40),
  reason: 'Merged',
  proven: true,
  preselected: true,
  blocked: null,
  warnings: [],
  requires: [],
  ...extra
})

describe('ticks in the clean-up preview', () => {
  const tree = item('worktree', 'C:\\wt')
  const branch = item('branch', 'feat', { requires: ['C:\\wt'] })
  const kept = item('branch', 'kept', { blocked: 'It is locked' })
  const unsure = item('branch', 'unsure', { proven: false, preselected: false })
  const all = [tree, branch, kept, unsure]
  const ids = (ticks: Set<string>) => tickedItems(all, ticks).map((i) => i.id)

  it('starts with the preselected items that can be removed', () => {
    expect(ids(defaultTicks(all))).toEqual(['C:\\wt', 'feat'])
  })

  it('unticks a branch with its worktree, and does not tick it back by itself', () => {
    const without = toggleTick(all, defaultTicks(all), tree)
    expect(ids(without)).toEqual([])
    expect(ids(toggleTick(all, without, tree))).toEqual(['C:\\wt'])
  })

  it('does not tick a branch without its worktree, or anything that is kept', () => {
    expect(ids(toggleTick(all, new Set(), branch))).toEqual([])
    expect(ids(toggleTick(all, new Set(), kept))).toEqual([])
    expect(ids(toggleTick(all, new Set(), unsure))).toEqual(['unsure'])
  })
})
