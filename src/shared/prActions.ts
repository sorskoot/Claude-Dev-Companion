// When a pull request may be approved or merged. The renderer uses this to enable the buttons, and the main process
// runs the same checks again on fresh data from GitHub right before it writes anything.

import type { MergeMethod, PrDetail } from './api'

export const MERGE_METHODS: readonly MergeMethod[] = ['merge', 'squash', 'rebase']

export const MERGE_LABELS: Record<MergeMethod, string> = {
  merge: 'Create a merge commit',
  squash: 'Squash and merge',
  rebase: 'Rebase and merge'
}

/** Merge states in which GitHub lets the PR be merged without bypassing anything. UNSTABLE = only optional checks are not green. */
const READY_STATES = ['CLEAN', 'HAS_HOOKS', 'UNSTABLE']

export type MergeFacts = Pick<PrDetail, 'state' | 'isDraft' | 'mergeable' | 'mergeStateStatus' | 'reviewDecision' | 'baseRefName' | 'mergeSettings'>

/** Why the PR cannot be merged now, or null when it is ready. Anything not known to be fine blocks. */
export function mergeBlocker(pr: MergeFacts): string | null {
  if (pr.state !== 'OPEN') return `This pull request is ${pr.state.toLowerCase()}.`
  if (pr.isDraft || pr.mergeStateStatus === 'DRAFT') return 'This pull request is a draft.'
  if (!pr.mergeSettings.canMerge) return 'You do not have permission to merge in this repository.'
  if (!pr.mergeSettings.methods.length) return 'The merge methods of this repository are not known.'
  if (pr.mergeable === 'CONFLICTING' || pr.mergeStateStatus === 'DIRTY') return `It has merge conflicts with ${pr.baseRefName}.`
  if (pr.mergeable !== 'MERGEABLE' || pr.mergeStateStatus === 'UNKNOWN') {
    return 'GitHub is still working out whether it can be merged. Refresh in a moment.'
  }
  if (pr.mergeStateStatus === 'BEHIND') return `The branch is out of date with ${pr.baseRefName} and has to be updated first.`
  if (pr.mergeStateStatus === 'BLOCKED') {
    if (pr.reviewDecision === 'CHANGES_REQUESTED') return `Blocked by the rules of ${pr.baseRefName}: changes were requested.`
    if (pr.reviewDecision === 'REVIEW_REQUIRED') return `Blocked by the rules of ${pr.baseRefName}: a required review is missing.`
    return `Blocked by the rules of ${pr.baseRefName} (for example a required check that has not passed).`
  }
  if (!READY_STATES.includes(pr.mergeStateStatus)) return `GitHub does not report it as ready (merge state: ${pr.mergeStateStatus || 'unknown'}).`
  return null
}

/** Why the PR cannot be approved by `me`, or null. When the login is unknown, GitHub itself still refuses your own PR. */
export function approveBlocker(pr: Pick<PrDetail, 'state' | 'author'>, me: string | null): string | null {
  if (pr.state !== 'OPEN') return `This pull request is ${pr.state.toLowerCase()}.`
  if (me && pr.author.toLowerCase() === me.toLowerCase()) return 'This is your own pull request: GitHub does not let you approve it.'
  return null
}
