import { describe, expect, it } from 'vitest'
import { PR_LIST_LIMIT, type PrSummary } from '../../shared/api'
import { arrangePrs, matchesFilter, parseFilter, parsePins, prKey, prunePins, togglePin } from './prList'

const pr = (number: number, over: Partial<PrSummary> = {}): PrSummary => ({
  number,
  title: `PR ${number}`,
  author: 'ann',
  headRefName: `feat/${number}`,
  baseRefName: 'main',
  isDraft: false,
  updatedAt: '2026-01-01T00:00:00Z',
  url: `https://github.com/Acme/Shop/pull/${number}`,
  reviewDecision: '',
  mergeable: '',
  reviewRequests: [],
  reviewedBy: [],
  ...over
})
const numbers = (list: PrSummary[]): number[] => list.map((p) => p.number)

describe('matchesFilter', () => {
  it('mine keeps the PRs you opened, whatever the casing of the login', () => {
    expect(matchesFilter(pr(1, { author: 'Bob' }), 'mine', 'bob')).toBe(true)
    expect(matchesFilter(pr(1, { author: 'ann' }), 'mine', 'bob')).toBe(false)
  })

  it('to review keeps a PR you were asked to review or have reviewed', () => {
    expect(matchesFilter(pr(1, { reviewRequests: ['Bob'] }), 'review', 'bob')).toBe(true)
    expect(matchesFilter(pr(1, { reviewedBy: ['bob'] }), 'review', 'bob')).toBe(true)
    expect(matchesFilter(pr(1, { reviewRequests: ['cas'], reviewedBy: ['dee'] }), 'review', 'bob')).toBe(false)
  })

  it('to review leaves out your own PR, where a reply in a thread counts as a review', () => {
    expect(matchesFilter(pr(1, { author: 'bob', reviewedBy: ['bob'] }), 'review', 'bob')).toBe(false)
  })

  it('without a known login only "all" matches', () => {
    expect(matchesFilter(pr(1), 'all', null)).toBe(true)
    expect(matchesFilter(pr(1), 'mine', null)).toBe(false)
    expect(matchesFilter(pr(1, { reviewRequests: ['bob'] }), 'review', null)).toBe(false)
  })
})

describe('arrangePrs', () => {
  const prs = [
    pr(1, { updatedAt: '2026-01-03T00:00:00Z' }),
    pr(2, { updatedAt: '2026-01-05T00:00:00Z', author: 'bob' }),
    pr(3, { updatedAt: '2026-01-04T00:00:00Z' }),
    pr(4, { updatedAt: '2026-01-05T00:00:00Z' })
  ]

  it('orders by last update, newest first, and the higher number first on a tie', () => {
    const { pinned, others } = arrangePrs(prs, { filter: 'all', me: 'bob', pins: new Set(), showDrafts: false })
    expect(numbers(pinned)).toEqual([])
    expect(numbers(others)).toEqual([4, 2, 3, 1])
  })

  it('lists pinned PRs apart, also when the filter would hide them', () => {
    const pins = new Set([prKey(prs[0]), prKey(prs[2])])
    const { pinned, others } = arrangePrs(prs, { filter: 'mine', me: 'bob', pins, showDrafts: false })
    expect(numbers(pinned)).toEqual([3, 1])
    expect(numbers(others)).toEqual([2])
  })

  it('does not reorder the list it was given', () => {
    arrangePrs(prs, { filter: 'all', me: null, pins: new Set(), showDrafts: false })
    expect(numbers(prs)).toEqual([1, 2, 3, 4])
  })

  it('hides drafts by default but always shows pinned drafts, even outside the selected filter', () => {
    const drafts = [pr(5, { isDraft: true, author: 'bob' }), pr(6, { isDraft: true }), pr(7, { author: 'bob' })]
    const pins = new Set([prKey(drafts[1])])
    const { pinned, others } = arrangePrs(drafts, { filter: 'mine', me: 'bob', pins, showDrafts: false })
    expect(numbers(pinned)).toEqual([6])
    expect(numbers(others)).toEqual([7])
  })

  it('shows unpinned drafts when enabled, while still applying the selected filter', () => {
    const drafts = [pr(5, { isDraft: true, author: 'bob' }), pr(6, { isDraft: true })]
    const { pinned, others } = arrangePrs(drafts, { filter: 'mine', me: 'bob', pins: new Set(), showDrafts: true })
    expect(numbers(pinned)).toEqual([])
    expect(numbers(others)).toEqual([5])
  })
})

describe('prKey', () => {
  it('names the repository and the number, so the same number in another repository is another pin', () => {
    expect(prKey(pr(7))).toBe('acme/shop#7')
    expect(prKey(pr(7))).not.toBe(prKey(pr(7, { url: 'https://github.com/acme/other/pull/7' })))
  })
})

describe('pins', () => {
  it('togglePin adds a pin and removes it again', () => {
    expect(togglePin(['a#1'], 'a#2')).toEqual(['a#1', 'a#2'])
    expect(togglePin(['a#1', 'a#2'], 'a#1')).toEqual(['a#2'])
  })

  it('parsePins survives missing, broken and foreign data', () => {
    expect(parsePins(null)).toEqual([])
    expect(parsePins('{not json')).toEqual([])
    expect(parsePins('{"a":1}')).toEqual([])
    expect(parsePins('["acme/shop#1", 2, null]')).toEqual(['acme/shop#1'])
  })

  it('prunePins drops pins of PRs that are no longer open, in this repository only', () => {
    const pins = ['acme/shop#1', 'acme/shop#9', 'acme/other#9', 'acme/shop-api#9']
    expect(prunePins(pins, [pr(1), pr(2)])).toEqual(['acme/shop#1', 'acme/other#9', 'acme/shop-api#9'])
  })

  it('prunePins keeps every pin when the list is empty or may be cut off', () => {
    const pins = ['acme/shop#1', 'acme/shop#999']
    expect(prunePins(pins, [])).toBe(pins)
    const full = Array.from({ length: PR_LIST_LIMIT }, (_, i) => pr(i + 1))
    expect(prunePins(pins, full)).toBe(pins)
  })
})

describe('parseFilter', () => {
  it('falls back to all for an unknown saved value', () => {
    expect(parseFilter('review')).toBe('review')
    expect(parseFilter('nope')).toBe('all')
    expect(parseFilter(null)).toBe('all')
  })
})
