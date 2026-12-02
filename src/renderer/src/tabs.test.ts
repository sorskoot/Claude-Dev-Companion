import { describe, expect, it } from 'vitest'
import { draftAfterInput, pickSession, planAsk, restoreTabs, snapshotTabs, type ClaudeTab } from './tabs'
import { closeTargets, fallbackActive, moveTab, neighbour, tabHints, tabKey, tabLabel, touch, type Tab, type ViewSelection } from './tabs'

const view = (sel: ViewSelection, title?: string): Tab => ({ kind: 'view', id: tabKey(sel), sel, title })
const file = (path: string): Tab => view({ kind: 'preview', path })
const claude = (id: string): Tab => ({ kind: 'claude', id, title: id, exited: false })
const ids = (tabs: Tab[]): string[] => tabs.map((t) => t.id)

describe('tabKey', () => {
  it('is the same for the same file, PR or change', () => {
    expect(tabKey({ kind: 'preview', path: 'docs/a.md' })).toBe(tabKey({ kind: 'preview', path: 'docs/a.md' }))
    expect(tabKey({ kind: 'pr', number: 34 })).toBe(tabKey({ kind: 'pr', number: 34 }))
    const source = { base: 'main', head: 'feature', path: 'src/a.ts', status: 'M' as const }
    expect(tabKey({ kind: 'git-diff', title: 'a', source })).toBe(tabKey({ kind: 'git-diff', title: 'other', source: { ...source } }))
  })

  it('differs between PRs, between a PR and its files, and between comparisons of one path', () => {
    expect(tabKey({ kind: 'pr', number: 34 })).not.toBe(tabKey({ kind: 'pr', number: 35 }))
    expect(tabKey({ kind: 'pr', number: 34 })).not.toBe(tabKey({ kind: 'pr-diff', number: 34, path: 'a.ts', title: 'a.ts' }))
    expect(tabKey({ kind: 'pr-diff', number: 34, path: 'a.ts', title: 'a.ts' })).not.toBe(
      tabKey({ kind: 'pr-diff', number: 35, path: 'a.ts', title: 'a.ts' })
    )
    const source = { base: 'main', head: 'feature', path: 'src/a.ts', status: 'M' as const }
    expect(tabKey({ kind: 'git-diff', title: 'a', source })).not.toBe(tabKey({ kind: 'git-diff', title: 'a', source: { ...source, base: 'HEAD' } }))
    expect(tabKey({ kind: 'preview', path: 'src/a.ts' })).not.toBe(tabKey({ kind: 'git-diff', title: 'a', source }))
  })
})

describe('tabLabel and tabHints', () => {
  it('labels a tab by file name, and a PR by number and title once known', () => {
    expect(tabLabel(file('docs/plans/a.md'))).toBe('a.md')
    expect(tabLabel(view({ kind: 'pr', number: 34 }))).toBe('PR #34')
    expect(tabLabel(view({ kind: 'pr', number: 34 }, 'Add tabs'))).toBe('#34 Add tabs')
    expect(tabLabel(view({ kind: 'pr-diff', number: 34, path: 'src/a.ts', title: 'src/a.ts' }))).toBe('a.ts (#34)')
  })

  it('adds the folder only where two tabs share a label', () => {
    const tabs = [file('README.md'), file('docs/README.md'), file('docs/other.md')]
    expect(tabHints(tabs)).toEqual({ [tabs[0].id]: '.', [tabs[1].id]: 'docs' })
  })
})

describe('closeTargets', () => {
  const tabs = [file('a.md'), claude('c1'), file('b.md'), file('c.md')]
  const [a, c1, b, c] = ids(tabs)

  it('closes one, the others, those to the right, or all', () => {
    expect(closeTargets(tabs, b, 'one')).toEqual([b])
    expect(closeTargets(tabs, b, 'others')).toEqual([a, c1, c])
    expect(closeTargets(tabs, c1, 'right')).toEqual([b, c])
    expect(closeTargets(tabs, c, 'right')).toEqual([])
    expect(closeTargets(tabs, b, 'all')).toEqual([a, c1, b, c])
  })

  it('closes nothing for a tab that is not open', () => {
    expect(closeTargets(tabs, 'gone', 'others')).toEqual([])
  })
})

describe('moveTab', () => {
  const tabs = [file('a.md'), file('b.md'), file('c.md'), file('d.md')]
  const [a, b, c, d] = ids(tabs)

  it('moves a tab before or after another, in both directions', () => {
    expect(ids(moveTab(tabs, a, c, false))).toEqual([b, a, c, d])
    expect(ids(moveTab(tabs, a, c, true))).toEqual([b, c, a, d])
    expect(ids(moveTab(tabs, d, a, false))).toEqual([d, a, b, c])
    expect(ids(moveTab(tabs, d, b, true))).toEqual([a, b, d, c])
  })

  it('returns the same array when the tab would stay where it is', () => {
    expect(moveTab(tabs, b, b, true)).toBe(tabs)
    expect(moveTab(tabs, b, c, false)).toBe(tabs)
    expect(moveTab(tabs, b, a, true)).toBe(tabs)
    expect(moveTab(tabs, 'gone', a, true)).toBe(tabs)
  })
})

describe('neighbour, touch and fallbackActive', () => {
  const tabs = [file('a.md'), file('b.md'), file('c.md')]
  const [a, b, c] = ids(tabs)

  it('steps through the strip and wraps around', () => {
    expect(neighbour(tabs, a, 1)).toBe(b)
    expect(neighbour(tabs, c, 1)).toBe(a)
    expect(neighbour(tabs, a, -1)).toBe(c)
    expect(neighbour([], null, 1)).toBeNull()
  })

  it('falls back to the tab used most recently that is still open', () => {
    let mru: string[] = []
    for (const id of [a, b, c, a]) mru = touch(mru, id)
    expect(mru).toEqual([a, c, b])
    expect(fallbackActive([tabs[1], tabs[2]], mru)).toBe(c)
    expect(fallbackActive([tabs[1]], [])).toBe(b)
    expect(fallbackActive([], mru)).toBeNull()
  })
})

describe('snapshotTabs and restoreTabs', () => {
  const source = { base: 'main', head: 'feature', path: 'src/a.ts', oldPath: 'src/old.ts', status: 'R' as const }
  const tabs = [
    file('docs/a.md'),
    claude('c1'),
    view({ kind: 'pr', number: 34 }, 'Add tabs'),
    view({ kind: 'pr-diff', number: 34, path: 'src/a.ts', title: 'src/a.ts' }),
    view({ kind: 'git-diff', title: 'src/a.ts', source })
  ]
  const round = (active: string | null, mru: string[] = []) => restoreTabs(JSON.stringify(snapshotTabs(tabs, active, mru)))

  it('brings back the viewer tabs in order, with titles, and without Claude sessions', () => {
    const back = round(tabs[2].id)
    expect(ids(back.tabs)).toEqual([tabs[0].id, tabs[2].id, tabs[3].id, tabs[4].id])
    expect(back.tabs.map(tabLabel)).toEqual(['a.md', '#34 Add tabs', 'a.ts (#34)', 'a.ts'])
    expect(back.tabs[3].sel).toEqual({ kind: 'git-diff', title: 'src/a.ts', source })
    expect(back.active).toBe(tabs[2].id)
  })

  it('puts the viewer tab used last in front when a Claude session was in front', () => {
    expect(round('c1', ['c1', tabs[3].id, tabs[0].id]).active).toBe(tabs[3].id)
  })

  it('skips what it cannot read and survives damaged data', () => {
    expect(restoreTabs(null)).toEqual({ tabs: [], active: null })
    expect(restoreTabs('{not json')).toEqual({ tabs: [], active: null })
    expect(restoreTabs('{"tabs":"x","active":3}')).toEqual({ tabs: [], active: null })
    const mixed = JSON.stringify({
      tabs: [
        { sel: { kind: 'preview', path: 'a.md' } },
        { sel: { kind: 'preview' } },
        { sel: { kind: 'pr', number: 'x' } },
        { sel: { kind: 'git-diff', source: { base: 'main' } } },
        { sel: { kind: 'unknown' } },
        null,
        { sel: { kind: 'preview', path: 'a.md' } }
      ],
      active: 'gone'
    })
    const back = restoreTabs(mixed)
    expect(ids(back.tabs)).toEqual(['file:a.md'])
    expect(back.active).toBe('file:a.md')
  })
})

describe('pickSession', () => {
  const session = (id: string, extra: Partial<ClaudeTab> = {}): ClaudeTab => ({ kind: 'claude', id, title: id, exited: false, ...extra })
  const pick = (tabs: ClaudeTab[], preferred: (string | null)[], pr?: number) => pickSession(tabs, preferred, pr)?.id

  it('never gives a pull request prompt to the session of another one, even when that one is in front', () => {
    expect(pick([session('one', { pr: 1 })], ['one'], 2)).toBeUndefined()
  })

  it('does not give a pull request prompt to a session that was not started for it', () => {
    expect(pick([session('plain')], ['plain'], 2)).toBeUndefined()
  })

  it('reuses the session of the same pull request, preferring the one in front or used last', () => {
    const tabs = [session('a', { pr: 2 }), session('b', { pr: 2 }), session('c', { pr: 1 })]
    expect(pick(tabs, ['c', 'a', 'b'], 2)).toBe('a')
    expect(pick(tabs, [null], 2)).toBe('b')
  })

  it('gives other prompts to the session in front, else the one used last, else the newest', () => {
    const tabs = [session('a'), session('b', { pr: 1 }), session('c')]
    expect(pick(tabs, ['b', 'a'])).toBe('b')
    expect(pick(tabs, ['file:x', 'a', 'b'])).toBe('a')
    expect(pick(tabs, [])).toBe('c')
  })

  it('skips ended sessions and command tabs', () => {
    const tabs = [session('done', { pr: 1, exited: true }), session('script:dev', { run: { kind: 'script', name: 'dev' } })]
    expect(pick(tabs, ['done', 'script:dev'], 1)).toBeUndefined()
    expect(pick(tabs, ['done', 'script:dev'])).toBeUndefined()
  })

  it('does not paste a pull request prompt behind an unsent one', () => {
    const tabs = [session('a', { pr: 2 }), session('b', { pr: 2, draft: true })]
    expect(pick(tabs, ['b', 'a'], 2)).toBe('a')
    expect(pick([session('b', { pr: 2, draft: true })], ['b'], 2)).toBeUndefined()
  })

  it('lets other prompts, such as file references, add to an unsent one', () => {
    expect(pick([session('b', { draft: true })], ['b'])).toBe('b')
  })
})

describe('draftAfterInput', () => {
  it('marks typed or pasted text as an unsent prompt', () => {
    expect(draftAfterInput('a')).toBe(true)
    expect(draftAfterInput('/review-pr 5')).toBe(true)
    expect(draftAfterInput('\x1b[200~text\x1b[201~')).toBe(true)
  })

  it('clears it on Enter, Ctrl+C and Esc', () => {
    expect(draftAfterInput('\r')).toBe(false)
    expect(draftAfterInput('\x03')).toBe(false)
    expect(draftAfterInput('\x1b')).toBe(false)
  })

  it('leaves it alone for arrows and other control input', () => {
    expect(draftAfterInput('\x1b[A')).toBeUndefined()
    expect(draftAfterInput('\x1b[200~\x1b[201~')).toBeUndefined()
    expect(draftAfterInput('\t')).toBeUndefined()
  })
})

describe('planAsk', () => {
  const mine: ClaudeTab = { kind: 'claude', id: 'a', title: 'a', exited: false, pr: 2 }

  it('reuses the session that matches', () => {
    expect(planAsk([mine], ['a'], { pr: 2 })).toEqual({ session: mine })
    expect(planAsk([mine], ['a'])).toEqual({ session: mine })
  })

  it('names a new session after the pull request it belongs to', () => {
    expect(planAsk([mine], ['a'], { pr: 3 })).toEqual({ title: 'PR #3', pr: 3 })
  })

  it('always starts a new session when asked to, and keeps its pull request', () => {
    expect(planAsk([mine], ['a'], { pr: 2, newSession: 'PR #2 conflict' })).toEqual({ title: 'PR #2 conflict', pr: 2 })
    expect(planAsk([mine], ['a'], { newSession: 'Review notes' })).toEqual({ title: 'Review notes', pr: undefined })
  })

  it('leaves the title of a plain new session to the app', () => {
    expect(planAsk([], [])).toEqual({ title: undefined, pr: undefined })
  })
})
