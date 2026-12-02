import { describe, expect, it } from 'vitest'
import type { PictureChange, PictureEdge, PictureNode, PictureView } from '../../../shared/api'
import { fileSlug, pictureHtml } from './export'
import { layoutView, NODE_FONT, sizeNode, wrapLabel, type LaidNode, type Measure } from './layout'
import { curve, esc, LIGHT, renderSvg } from './svg'

// A fixed width per character stands in for the browser's text measuring.
const measure: Measure = (text, size) => text.length * size * 0.55

const node = (id: string, label: string, extra: Partial<PictureNode> = {}): PictureNode => ({
  id,
  label,
  group: null,
  shape: 'step',
  change: 'changed',
  files: [],
  note: '',
  ...extra
})
const edge = (from: string, to: string, label = '', change: PictureChange = 'added'): PictureEdge => ({ from, to, label, change })
const view = (extra: Partial<PictureView> = {}): PictureView => ({
  kind: 'components',
  title: 'T',
  caption: '',
  groups: [],
  nodes: [node('n0', 'Panel'), node('n1', 'List'), node('n2', 'Store', { shape: 'store' })],
  edges: [edge('n0', 'n1', 'sort'), edge('n1', 'n2')],
  ...extra
})

const overlap = (a: LaidNode, b: LaidNode): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const near = (n: LaidNode, p: { x: number; y: number }, slack = 2): boolean =>
  p.x >= n.x - slack && p.x <= n.x + n.w + slack && p.y >= n.y - slack && p.y <= n.y + n.h + slack

describe('wrapLabel', () => {
  it('keeps a short label on one line and wraps at spaces', () => {
    expect(wrapLabel('Panel', 170, measure)).toEqual(['Panel'])
    const lines = wrapLabel('prList.ts: filter and order the list', 120, measure)
    expect(lines.length).toBeGreaterThan(1)
    for (const l of lines) expect(measure(l, NODE_FONT)).toBeLessThanOrEqual(120)
    expect(lines.join(' ')).toBe('prList.ts: filter and order the list')
  })

  it('breaks a long path after a slash or dot, and anything else where it must', () => {
    const lines = wrapLabel('src/renderer/src/components/PrsPanel.vue', 120, measure)
    for (const l of lines) expect(measure(l, NODE_FONT)).toBeLessThanOrEqual(120)
    expect(lines.join('')).toBe('src/renderer/src/components/PrsPanel.vue')
    expect(lines[0].endsWith('/')).toBe(true)
    for (const l of wrapLabel('x'.repeat(40), 100, measure)) expect(measure(l, NODE_FONT)).toBeLessThanOrEqual(100)
  })

  it('stops at three lines with an ellipsis', () => {
    const lines = wrapLabel(Array.from({ length: 40 }, (_, i) => `word${i}`).join(' '), 100, measure)
    expect(lines).toHaveLength(3)
    expect(lines[2].endsWith('…')).toBe(true)
    expect(measure(lines[2], NODE_FONT)).toBeLessThanOrEqual(100)
  })

  it('gives one empty line for an empty label', () => {
    expect(wrapLabel('', 100, measure)).toEqual([''])
  })
})

describe('sizeNode', () => {
  it('makes a decision big enough to hold its text inside the diamond', () => {
    const s = sizeNode(node('d', 'Only docs or generated files?', { shape: 'decision' }), measure)
    const tw = Math.max(...s.lines.map((l) => measure(l, NODE_FONT)))
    expect(tw / s.w + (s.lines.length * 17) / s.h).toBeLessThanOrEqual(1)
  })
})

describe('layoutView: graphs', () => {
  it('places every node without overlap and inside the picture', () => {
    const v = view({
      kind: 'flow',
      nodes: Array.from({ length: 9 }, (_, i) => node(`n${i}`, `Step number ${i}`, { shape: i % 4 === 1 ? 'decision' : 'step' })),
      edges: [edge('n0', 'n1'), edge('n1', 'n2', 'yes'), edge('n1', 'n3', 'no'), edge('n2', 'n4'), edge('n3', 'n4'), edge('n4', 'n5'), edge('n5', 'n6', 'yes'), edge('n5', 'n7', 'no'), edge('n7', 'n0', 'again'), edge('n6', 'n8')]
    })
    const l = layoutView(v, measure)
    expect(l.nodes).toHaveLength(9)
    for (const a of l.nodes) {
      expect(a.x).toBeGreaterThanOrEqual(0)
      expect(a.x + a.w).toBeLessThanOrEqual(l.width)
      expect(a.y + a.h).toBeLessThanOrEqual(l.height)
      for (const b of l.nodes) if (a !== b) expect(overlap(a, b), `${a.id} over ${b.id}`).toBe(false)
    }
  })

  it('starts and ends every arrow at its nodes, and puts its label on the arrow', () => {
    const l = layoutView(view(), measure)
    const byId = new Map(l.nodes.map((n) => [n.id, n]))
    expect(l.edges).toHaveLength(2)
    for (const e of l.edges) {
      expect(e.points.length).toBeGreaterThanOrEqual(2)
      expect(near(byId.get(e.from)!, e.points[0])).toBe(true)
      expect(near(byId.get(e.to)!, e.points[e.points.length - 1])).toBe(true)
      expect(e.step).toBeNull()
    }
    expect(l.edges[0].labelAt).not.toBeNull()
    expect(l.edges[1].labelAt).toBeNull()
  })

  it('keeps every node inside its group, and groups apart', () => {
    const v = view({
      groups: [
        { id: 'g0', label: 'Renderer' },
        { id: 'g1', label: 'Main' }
      ],
      nodes: [node('n0', 'Panel', { group: 'g0' }), node('n1', 'List', { group: 'g0' }), node('n2', 'Handler', { group: 'g1' }), node('n3', 'gh', { group: 'g1', shape: 'external' }), node('n4', 'Loose')],
      edges: [edge('n0', 'n1'), edge('n0', 'n2'), edge('n2', 'n3'), edge('n4', 'n0')]
    })
    const l = layoutView(v, measure)
    expect(l.groups.map((g) => g.id)).toEqual(['g0', 'g1'])
    for (const n of l.nodes) {
      const g = l.groups.find((x) => x.id === n.node.group)
      if (!g) continue
      expect(n.x).toBeGreaterThanOrEqual(g.x)
      expect(n.y).toBeGreaterThanOrEqual(g.y)
      expect(n.x + n.w).toBeLessThanOrEqual(g.x + g.w)
      expect(n.y + n.h).toBeLessThanOrEqual(g.y + g.h)
    }
    const [a, b] = l.groups
    expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).toBe(false)
  })

  it('runs components left to right and a flow top to bottom', () => {
    const chain = { nodes: [node('n0', 'A'), node('n1', 'B')], edges: [edge('n0', 'n1')] }
    const lr = layoutView(view({ kind: 'components', ...chain }), measure)
    expect(lr.nodes[1].x).toBeGreaterThan(lr.nodes[0].x + lr.nodes[0].w)
    const tb = layoutView(view({ kind: 'flow', ...chain }), measure)
    expect(tb.nodes[1].y).toBeGreaterThan(tb.nodes[0].y + tb.nodes[0].h)
  })

  it('survives odd input: one node, no arrows, an arrow to nowhere, a group nothing is in', () => {
    expect(layoutView(view({ nodes: [node('n0', 'Alone')], edges: [] }), measure).nodes).toHaveLength(1)
    expect(layoutView(view({ nodes: [], edges: [] }), measure).nodes).toHaveLength(0)
    const l = layoutView(view({ groups: [{ id: 'g9', label: 'Empty' }], edges: [edge('n0', 'ghost'), edge('n0', 'n0')] }), measure)
    expect(l.edges).toHaveLength(0)
    expect(l.groups).toHaveLength(0)
    expect(l.width).toBeGreaterThan(0)
  })
})

describe('layoutView: sequence', () => {
  const seq = view({
    kind: 'sequence',
    nodes: [node('n0', 'PrPicture.vue'), node('n1', 'preload'), node('n2', 'ipc.ts')],
    edges: [edge('n0', 'n1', 'copyImage(base64)'), edge('n1', 'n2', 'api:copyImage'), edge('n2', 'n2', 'check the PNG header'), edge('n2', 'n0', 'a very long answer that needs a lot of room to fit')]
  })

  it('gives every participant a column in order and every message its own row in order', () => {
    const l = layoutView(seq, measure)
    const xs = l.nodes.map((n) => n.x + n.w / 2)
    expect(xs[0]).toBeLessThan(xs[1])
    expect(xs[1]).toBeLessThan(xs[2])
    expect(l.lifelines.map((x) => x.x)).toEqual(xs)
    expect(l.edges.map((e) => e.step)).toEqual([1, 2, 3, 4])
    const ys = l.edges.map((e) => e.points[e.points.length - 1].y)
    for (let i = 1; i < ys.length; i++) expect(ys[i]).toBeGreaterThan(ys[i - 1])
    expect(ys[ys.length - 1]).toBeLessThan(l.height)
    // The answer goes right to left, between the columns of its two participants.
    expect(l.edges[3].points.map((p) => p.x)).toEqual([xs[2], xs[0]])
  })

  it('spreads the columns far enough for the longest label between them', () => {
    const l = layoutView(seq, measure)
    const span = l.nodes[2].x + l.nodes[2].w / 2 - (l.nodes[0].x + l.nodes[0].w / 2)
    expect(span).toBeGreaterThanOrEqual(l.edges[3].labelW)
  })

  it('draws a message to itself as a loop that stays inside the picture', () => {
    const l = layoutView(seq, measure)
    const loop = l.edges[2]
    expect(loop.points).toHaveLength(4)
    expect(loop.labelAt!.x + loop.labelW / 2).toBeLessThanOrEqual(l.width)
  })
})

describe('renderSvg', () => {
  it('escapes labels, notes and file names, so text can never become markup', () => {
    const v = view({
      nodes: [node('n0', '<script>alert(1)</script>', { note: '"quoted" & <b>bold</b>', files: ['a<b>.ts'] }), node('n1', "it's")],
      edges: [edge('n0', 'n1', '<img src=x onerror=alert(1)>')]
    })
    const { svg } = renderSvg(layoutView(v, measure), measure)
    expect(svg).not.toMatch(/<script|<img|<b>/)
    expect(svg).toContain('&lt;script&gt;')
    expect(svg).toContain('&quot;quoted&quot; &amp; &lt;b&gt;')
    expect(svg).toContain('it&#39;s')
  })

  it('drops control characters, which would make the SVG invalid', () => {
    expect(esc('a\u0000b\u001bc\td')).toBe('abc\td')
  })

  it('marks nodes and arrows for the page around it, and carries no ids, scripts or HTML', () => {
    const { svg, width, height } = renderSvg(layoutView(view({ nodes: [node('n0', 'A', { files: ['a.ts', 'b.ts'] }), node('n1', 'B')], edges: [edge('n0', 'n1')] }), measure), measure)
    expect(svg.startsWith(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"`)).toBe(true)
    expect(svg).toContain('class="pic-node" data-node="n0" data-files="2"')
    expect(svg).toContain('class="pic-edge" data-from="n0" data-to="n1"')
    expect(svg).not.toMatch(/ id=|<script|foreignObject|<style|url\(/)
  })

  it('shows a removed part dashed and only lists the change states that are used', () => {
    const v = view({ nodes: [node('n0', 'Old', { change: 'removed' }), node('n1', 'New', { change: 'added' })], edges: [edge('n0', 'n1', '', 'removed')] })
    const { svg } = renderSvg(layoutView(v, measure), measure)
    expect(svg).toContain('stroke-dasharray="5 4"')
    expect(svg).toContain('>Removed<')
    expect(svg).toContain('>Added<')
    expect(svg).not.toContain('>Changed<')
    expect(svg).not.toContain('>Not changed<')
  })

  it('adds a title, risk dots and step numbers when asked', () => {
    const plain = renderSvg(layoutView(view(), measure), measure)
    const full = renderSvg(layoutView(view(), measure), measure, { palette: LIGHT, title: 'How <it> fits', subtitle: 'PR #7', risk: { n0: 'high' } })
    expect(full.height).toBeGreaterThan(plain.height)
    expect(full.svg).toContain('How &lt;it&gt; fits')
    expect(full.svg).toContain(`fill="${LIGHT.bg}"`)
    expect(full.svg).toContain(`fill="${LIGHT.risk.high}"`)
    const seq = renderSvg(layoutView(view({ kind: 'sequence' }), measure), measure)
    expect(seq.svg).toMatch(/font-weight="700"[^>]*>1<\/text>/)
    expect(seq.svg).toMatch(/font-weight="700"[^>]*>2<\/text>/)
  })
})

describe('curve', () => {
  it('is straight for two points and ends on the last point', () => {
    expect(curve([{ x: 0, y: 0 }, { x: 10, y: 0 }])).toBe('M0 0 L10 0')
    const d = curve([{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 10 }])
    expect(d.startsWith('M0 0 L5 5 Q10 10')).toBe(true)
    expect(d.endsWith('L20 10')).toBe(true)
  })
})

describe('pictureHtml', () => {
  const page = (extra: Record<string, unknown> = {}) =>
    pictureHtml({
      heading: '#7 Pin <PRs>',
      url: 'https://github.com/o/r/pull/7',
      meta: 'Drawn by Claude',
      summary: 'Adds pinning & ordering.',
      reason: '',
      views: [
        {
          kind: 'flow',
          title: 'The {{views}} flow',
          caption: 'Look <here>.',
          svg: '<svg data-test="1"></svg>',
          parts: [
            { label: 'Panel', change: 'changed', note: 'New button', files: ['src/Panel.vue'] },
            { label: 'Quiet', change: 'context', note: '', files: [] }
          ]
        }
      ],
      ...extra
    })

  it('fills the template: a full page with the SVG placed in it and everything else escaped', () => {
    const html = page()
    expect(html.startsWith('<!doctype html>')).toBe(true)
    expect(html).toContain('<title>#7 Pin &lt;PRs&gt;</title>')
    expect(html).toContain('<a href="https://github.com/o/r/pull/7">#7 Pin &lt;PRs&gt;</a>')
    expect(html).toContain('Adds pinning &amp; ordering.')
    expect(html).toContain('<div class="pic"><svg data-test="1"></svg></div>')
    expect(html).toContain('Look &lt;here&gt;.')
    expect(html).toContain('<code>src/Panel.vue</code>')
    expect(html).not.toContain('Quiet')
    expect(html).not.toMatch(/\{\{(title|heading|meta|summary)\}\}/)
  })

  it('fills each placeholder once: text that looks like a placeholder is left alone', () => {
    const html = page()
    expect(html).toContain('The {{views}} flow')
    expect(html.match(/<section class="view">/g)).toHaveLength(1)
  })

  it('only links the heading to a web address, and says why there is no picture', () => {
    const html = page({ url: 'javascript:alert(1)', views: [], reason: 'Documentation only.' })
    expect(html).not.toContain('javascript:')
    expect(html).toContain('No picture: Documentation only.')
  })
})

describe('fileSlug', () => {
  it('makes a safe file name', () => {
    expect(fileSlug('How a pin reaches: the list!')).toBe('how-a-pin-reaches-the-list')
    expect(fileSlug('../..\\evil')).toBe('evil')
    expect(fileSlug('???')).toBe('picture')
    expect(fileSlug('a'.repeat(80)).length).toBe(50)
  })
})
