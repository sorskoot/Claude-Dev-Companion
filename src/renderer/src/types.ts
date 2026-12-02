import type { GitSource } from '../../shared/api'

/** What a viewer tab shows; `none` when no viewer tab is in front. */
export type Selection =
  | { kind: 'none' }
  | { kind: 'git-diff'; title: string; source: GitSource }
  | { kind: 'pr'; number: number }
  | { kind: 'pr-diff'; number: number; path: string; title: string }
  | { kind: 'preview'; path: string }

export type Section = 'git' | 'files'
export type GitTab = 'changes' | 'branches' | 'commits' | 'prs'
