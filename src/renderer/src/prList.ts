import { PR_LIST_LIMIT, type PrSummary } from '../../shared/api'

// The PR list in the sidebar: which PRs a filter keeps, their order, and the pinned ones.

export type PrFilter = 'all' | 'mine' | 'review'

export const PR_FILTERS: ReadonlyArray<{ id: PrFilter; label: string; title: string }> = [
  { id: 'all', label: 'All', title: 'Every open pull request' },
  { id: 'mine', label: 'Mine', title: 'Pull requests you opened' },
  { id: 'review', label: 'To review', title: 'Pull requests you were asked to review, or have reviewed' }
]

export const parseFilter = (value: string | null): PrFilter => PR_FILTERS.find((f) => f.id === value)?.id ?? 'all'

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

export const isMine = (p: PrSummary, me: string): boolean => same(p.author, me)

export const reviewAsked = (p: PrSummary, me: string): boolean => p.reviewRequests.some((l) => same(l, me))

/** Asked to review, or reviewed already. Never your own PR: replying in a review thread counts as a review on GitHub. */
export const isReviewer = (p: PrSummary, me: string): boolean =>
  !isMine(p, me) && (reviewAsked(p, me) || p.reviewedBy.some((l) => same(l, me)))

export function matchesFilter(p: PrSummary, filter: PrFilter, me: string | null, showDrafts = false): boolean {
  if (p.isDraft && !showDrafts) return false
  if (filter === 'all') return true
  if (!me) return false
  return filter === 'mine' ? isMine(p, me) : isReviewer(p, me)
}

/** "owner/repo#12", from the PR's URL, so a pin holds in every worktree and window of that repository. */
export function prKey(p: Pick<PrSummary, 'url' | 'number'>): string {
  const m = /^https?:\/\/[^/]+\/([^/]+\/[^/]+)\/pull\/\d+/.exec(p.url)
  return `${m ? m[1].toLowerCase() : p.url}#${p.number}`
}

const byUpdated = (a: PrSummary, b: PrSummary): number =>
  (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0) || b.number - a.number

/** Pinned PRs always show, whatever the filter; the rest follows the filter. Both lists: last updated first. */
export function arrangePrs(
  prs: PrSummary[],
  opts: { filter: PrFilter; me: string | null; pins: ReadonlySet<string>; showDrafts: boolean }
): { pinned: PrSummary[]; others: PrSummary[] } {
  const sorted = [...prs].sort(byUpdated)
  return {
    pinned: sorted.filter((p) => opts.pins.has(prKey(p))),
    others: sorted.filter((p) => !opts.pins.has(prKey(p)) && matchesFilter(p, opts.filter, opts.me, opts.showDrafts))
  }
}

export function parsePins(json: string | null): string[] {
  if (!json) return []
  try {
    const data = JSON.parse(json) as unknown
    return Array.isArray(data) ? data.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export const togglePin = (pins: string[], key: string): string[] =>
  pins.includes(key) ? pins.filter((k) => k !== key) : [...pins, key]

/**
 * Drops this repository's pins whose PR is no longer open (merged or closed). Pins of other repositories stay.
 * An empty list does not say which repository it is, and a full one may be cut off, so both leave the pins alone.
 */
export function prunePins(pins: string[], open: PrSummary[]): string[] {
  if (!open.length || open.length >= PR_LIST_LIMIT) return pins
  const keys = new Set(open.map(prKey))
  const first = prKey(open[0])
  const repo = first.slice(0, first.lastIndexOf('#') + 1)
  const kept = pins.filter((k) => !k.startsWith(repo) || keys.has(k))
  return kept.length === pins.length ? pins : kept
}
