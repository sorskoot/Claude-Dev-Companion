import { describe, expect, it } from 'vitest'
import { approveBlocker, mergeBlocker, type MergeFacts } from './prActions'
import { parseMergeSettings } from '../main/parsers'

const ready: MergeFacts = {
  state: 'OPEN',
  isDraft: false,
  mergeable: 'MERGEABLE',
  mergeStateStatus: 'CLEAN',
  reviewDecision: '',
  baseRefName: 'main',
  mergeSettings: { methods: ['merge'], defaultMethod: 'merge', canMerge: true, deleteBranchOnMerge: false }
}

describe('mergeBlocker', () => {
  it.each(['CLEAN', 'HAS_HOOKS', 'UNSTABLE'])('lets a mergeable PR in state %s through', (mergeStateStatus) => {
    expect(mergeBlocker({ ...ready, mergeStateStatus })).toBeNull()
  })
  it.each(['BLOCKED', 'BEHIND', 'DIRTY', 'DRAFT', 'UNKNOWN', '', 'SOMETHING_NEW'])('blocks merge state "%s"', (mergeStateStatus) => {
    expect(mergeBlocker({ ...ready, mergeStateStatus })).toBeTruthy()
  })
  it('blocks when no merge method is known', () => {
    expect(mergeBlocker({ ...ready, mergeSettings: { ...ready.mergeSettings, methods: [] } })).toMatch(/methods/)
  })
})

describe('approveBlocker', () => {
  it('blocks your own PR, whatever the capitals', () => {
    expect(approveBlocker({ state: 'OPEN', author: 'Octo' }, 'octo')).toMatch(/own pull request/)
  })
  it('allows another PR, and an unknown login', () => {
    expect(approveBlocker({ state: 'OPEN', author: 'octo' }, 'me')).toBeNull()
    expect(approveBlocker({ state: 'OPEN', author: 'octo' }, null)).toBeNull()
  })
  it('blocks a PR that is not open', () => {
    expect(approveBlocker({ state: 'CLOSED', author: 'octo' }, 'me')).toMatch(/closed/)
  })
})

describe('parseMergeSettings', () => {
  it('keeps only the allowed methods and your default', () => {
    expect(
      parseMergeSettings({ mergeCommitAllowed: true, squashMergeAllowed: false, rebaseMergeAllowed: true, viewerDefaultMergeMethod: 'REBASE', viewerPermission: 'WRITE' })
    ).toEqual({ methods: ['merge', 'rebase'], defaultMethod: 'rebase', canMerge: true, deleteBranchOnMerge: false })
  })
  it('falls back to the first allowed method, and gives nothing away when fields are missing', () => {
    expect(parseMergeSettings({ squashMergeAllowed: true, viewerDefaultMergeMethod: 'MERGE' }).defaultMethod).toBe('squash')
    expect(parseMergeSettings({})).toEqual({ methods: [], defaultMethod: null, canMerge: false, deleteBranchOnMerge: false })
  })
})
