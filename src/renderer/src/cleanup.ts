// Which items of the clean-up preview are ticked. A branch that is checked out in worktrees can only be ticked when
// all of those worktrees are ticked too.

import type { CleanupItem } from '../../shared/api'

export const cleanupKey = (i: Pick<CleanupItem, 'kind' | 'id'>): string => `${i.kind}:${i.id}`

/** The worktrees that still have to be ticked before this item can be. */
export function missingWorktrees(item: CleanupItem, ticks: ReadonlySet<string>): string[] {
  return item.requires.filter((path) => !ticks.has(cleanupKey({ kind: 'worktree', id: path })))
}

/** Untick whatever is blocked or lost one of the worktrees it needs. */
function prune(items: CleanupItem[], ticks: Set<string>): Set<string> {
  for (const i of items) if (i.blocked || missingWorktrees(i, ticks).length) ticks.delete(cleanupKey(i))
  return ticks
}

export function defaultTicks(items: CleanupItem[]): Set<string> {
  return prune(items, new Set(items.filter((i) => i.preselected).map(cleanupKey)))
}

export function toggleTick(items: CleanupItem[], ticks: ReadonlySet<string>, item: CleanupItem): Set<string> {
  const next = new Set(ticks)
  if (!next.delete(cleanupKey(item))) next.add(cleanupKey(item))
  return prune(items, next)
}

export function tickedItems(items: CleanupItem[], ticks: ReadonlySet<string>): CleanupItem[] {
  return items.filter((i) => !i.blocked && ticks.has(cleanupKey(i)))
}
