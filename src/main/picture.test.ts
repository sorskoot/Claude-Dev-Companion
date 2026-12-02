import { describe, expect, it } from 'vitest'
import { buildPicturePrompt, MAX_EDGES, MAX_NODES, MAX_VIEWS, parsePicture, PICTURE_SCHEMA } from './picture'

const node = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  label: `Label ${id}`,
  group: '',
  shape: 'step',
  change: 'changed',
  files: [],
  note: '',
  ...extra
})
const edge = (from: string, to: string, extra: Record<string, unknown> = {}) => ({ from, to, label: '', change: 'added', ...extra })
const view = (extra: Record<string, unknown> = {}) => ({
  kind: 'components',
  title: 'How it fits',
  caption: 'Look at the new call.',
  groups: [],
  nodes: [node('a'), node('b')],
  edges: [edge('a', 'b')],
  ...extra
})

describe('parsePicture', () => {
  it('reads a good answer and replaces the ids by its own', () => {
    const r = parsePicture(
      {
        summary: ' Adds  pinning. ',
        reason: '',
        views: [
          view({
            groups: [{ id: 'ui', label: 'Renderer' }],
            nodes: [
              node('panel', { group: 'ui', files: ['src/Panel.vue'], note: 'New pin button' }),
              node('store', { shape: 'store', change: 'added' })
            ],
            edges: [edge('panel', 'store', { label: 'read and write' })]
          })
        ]
      },
      ['src/Panel.vue']
    )
    expect(r.summary).toBe('Adds pinning.')
    expect(r.views).toHaveLength(1)
    const v = r.views[0]
    expect(v.groups).toEqual([{ id: 'g0', label: 'Renderer' }])
    expect(v.nodes.map((n) => [n.id, n.group, n.shape, n.change])).toEqual([
      ['n0', 'g0', 'step', 'changed'],
      ['n1', null, 'store', 'added']
    ])
    expect(v.nodes[0].files).toEqual(['src/Panel.vue'])
    expect(v.edges).toEqual([{ from: 'n0', to: 'n1', label: 'read and write', change: 'added' }])
  })

  it('accepts no views, with the reason, and gives one when Claude gave none', () => {
    expect(parsePicture({ summary: 'Docs.', reason: 'Documentation only.', views: [] }, [])).toEqual({
      summary: 'Docs.',
      reason: 'Documentation only.',
      views: []
    })
    expect(parsePicture({ summary: '', reason: '', views: [] }, []).reason).toMatch(/nothing/)
  })

  it('removes file paths that are not in the PR and matches the rest case-insensitively', () => {
    const r = parsePicture({ views: [view({ nodes: [node('a', { files: ['SRC/a.ts', 'invented.ts', 'src/a.ts', 7] }), node('b')] })] }, ['src/a.ts'])
    expect(r.views[0].nodes[0].files).toEqual(['src/a.ts'])
  })

  it('removes arrows to nodes that do not exist, arrows to itself and doubles', () => {
    const r = parsePicture(
      { views: [view({ edges: [edge('a', 'b'), edge('a', 'ghost'), edge('a', 'a'), edge('a', 'b'), edge('a', 'b', { label: 'again' })] })] },
      []
    )
    expect(r.views[0].edges.map((e) => `${e.from}>${e.to}:${e.label}`)).toEqual(['n0>n1:', 'n0>n1:again'])
  })

  it('keeps repeated and self messages in a sequence, and drops its groups', () => {
    const r = parsePicture(
      { views: [view({ kind: 'sequence', groups: [{ id: 'g', label: 'G' }], nodes: [node('a', { group: 'g' }), node('b')], edges: [edge('a', 'b'), edge('b', 'b'), edge('a', 'b')] })] },
      []
    )
    expect(r.views[0].edges).toHaveLength(3)
    expect(r.views[0].groups).toEqual([])
    expect(r.views[0].nodes[0].group).toBeNull()
  })

  it('falls back on unknown shapes and change states, and never invents a change', () => {
    const r = parsePicture({ views: [view({ nodes: [node('a', { shape: 'hexagon', change: 'exploded' }), node('b')] })] }, [])
    expect(r.views[0].nodes[0]).toMatchObject({ shape: 'step', change: 'context' })
  })

  it('drops views of an unknown kind, with fewer than two nodes, or a sequence without messages', () => {
    const r = parsePicture(
      {
        views: [
          view({ kind: 'mindmap' }),
          view({ nodes: [node('a')], edges: [] }),
          view({ kind: 'sequence', edges: [] }),
          view({ title: 'Kept' }),
          null
        ]
      },
      []
    )
    expect(r.views.map((v) => v.title)).toEqual(['Kept'])
  })

  it('skips nodes without a label or with an id that was used already, and groups nothing uses', () => {
    const r = parsePicture(
      {
        views: [
          view({
            groups: [
              { id: 'used', label: 'Used' },
              { id: 'empty', label: 'Empty' }
            ],
            nodes: [node('a', { group: 'used' }), node('a', { label: 'Twin' }), node('b', { label: '  ' }), node('c', { group: 'nowhere' })]
          })
        ]
      },
      []
    )
    expect(r.views[0].nodes.map((n) => n.label)).toEqual(['Label a', 'Label c'])
    expect(r.views[0].groups).toEqual([{ id: 'g0', label: 'Used' }])
    expect(r.views[0].nodes[1].group).toBeNull()
  })

  it('enforces the limits and shortens long text', () => {
    const many = Array.from({ length: 40 }, (_, i) => node(`n${i}`, { label: 'x'.repeat(200) }))
    const edges = Array.from({ length: 39 }, (_, i) => edge(`n${i}`, `n${i + 1}`))
    const r = parsePicture({ views: Array.from({ length: 6 }, () => view({ nodes: many, edges })) }, [])
    expect(r.views).toHaveLength(MAX_VIEWS)
    expect(r.views[0].nodes).toHaveLength(MAX_NODES)
    expect(r.views[0].edges.length).toBeLessThanOrEqual(MAX_EDGES)
    expect(r.views[0].nodes[0].label.length).toBe(60)
    expect(r.views[0].nodes[0].label.endsWith('…')).toBe(true)
  })

  it('rejects an answer without a list of views', () => {
    expect(() => parsePicture({ result: 'sorry' }, [])).toThrow(/no list of views/)
    expect(() => parsePicture(null, [])).toThrow(/no list of views/)
  })
})

describe('prompt and schema', () => {
  it('lists every file, says that no picture is a good answer, and has no cmd.exe metacharacters in the schema', () => {
    const p = buildPicturePrompt({ number: 7, title: 'T', body: '', files: [{ path: 'a.ts', additions: 1, deletions: 2 }], diff: 'D' })
    expect(p).toContain('- a.ts (+1 -2)')
    expect(p).toContain('(no description)')
    expect(p).toMatch(/this is a good answer/)
    expect(PICTURE_SCHEMA).not.toMatch(/[|&<>^]/)
    expect(JSON.parse(PICTURE_SCHEMA).required).toEqual(['summary', 'reason', 'views'])
  })
})
