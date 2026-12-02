import type { PictureChange } from '../../../shared/api'
import { EDGE_FONT, LINE_H, MARGIN, NODE_FONT, STORE_CAP, type LaidEdge, type LaidNode, type Layout, type Measure, type Pt } from './layout'

// Turns a layout into SVG text. Pure: the same text is shown in the app, placed in the HTML page template
// and converted to PNG. Rules that keep it usable outside the app: no foreignObject, no HTML, no ids, no CSS
// classes that carry the look (colours are attributes), and every piece of text escaped.

export interface Tone {
  fill: string
  stroke: string
  text: string
}

export interface Palette {
  bg: string
  text: string
  dim: string
  groupFill: string
  groupStroke: string
  lifeline: string
  tone: Record<PictureChange, Tone>
  /** Line colour of an arrow per change state. */
  line: Record<PictureChange, string>
  risk: Record<'high' | 'medium' | 'low', string>
}

/** The app's own colours (style.css). */
export const DARK: Palette = {
  bg: '#17191e',
  text: '#dfe3ea',
  dim: '#8b94a3',
  groupFill: '#1c1f25',
  groupStroke: '#3a404b',
  lifeline: '#3a404b',
  tone: {
    added: { fill: '#15301f', stroke: '#4ccd7a', text: '#e6f6ec' },
    changed: { fill: '#33290f', stroke: '#e3b341', text: '#f7edd2' },
    removed: { fill: '#3a1b1a', stroke: '#f4645f', text: '#f8dcda' },
    context: { fill: '#20242b', stroke: '#5f6877', text: '#aab2bf' }
  },
  line: { added: '#4ccd7a', changed: '#e3b341', removed: '#f4645f', context: '#6b7482' },
  risk: { high: '#f4645f', medium: '#e3b341', low: '#4ccd7a' }
}

/** For pictures that leave the app (PNG, SVG): reads on a white page and next to dark text. */
export const LIGHT: Palette = {
  bg: '#ffffff',
  text: '#1f2328',
  dim: '#59636e',
  groupFill: '#f6f8fa',
  groupStroke: '#c9d1d9',
  lifeline: '#c9d1d9',
  tone: {
    added: { fill: '#dafbe1', stroke: '#1a7f37', text: '#0f3d1c' },
    changed: { fill: '#fff8c5', stroke: '#9a6700', text: '#4d3400' },
    removed: { fill: '#ffebe9', stroke: '#cf222e', text: '#6e1118' },
    context: { fill: '#f6f8fa', stroke: '#8c959f', text: '#424a53' }
  },
  line: { added: '#1a7f37', changed: '#9a6700', removed: '#cf222e', context: '#8c959f' },
  risk: { high: '#cf222e', medium: '#9a6700', low: '#1a7f37' }
}

export const CHANGE_LABEL: Record<PictureChange, string> = {
  added: 'Added',
  changed: 'Changed',
  removed: 'Removed',
  context: 'Not changed'
}

export const FONT = "'Segoe UI', system-ui, -apple-system, sans-serif"

/** Escape text for SVG/HTML, and drop the control characters XML does not allow (one of them makes the whole image invalid). */
export function esc(s: string): string {
  return s
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const r1 = (n: number): string => String(Math.round(n * 10) / 10)
const pt = (p: Pt): string => `${r1(p.x)} ${r1(p.y)}`
const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })

/** A smooth line through the points: straight at both ends (so the arrow head points the right way), rounded at the bends. */
export function curve(points: Pt[]): string {
  if (points.length < 2) return ''
  if (points.length === 2) return `M${pt(points[0])} L${pt(points[1])}`
  let d = `M${pt(points[0])} L${pt(mid(points[0], points[1]))}`
  for (let i = 1; i < points.length - 1; i++) d += ` Q${pt(points[i])} ${pt(mid(points[i], points[i + 1]))}`
  return `${d} L${pt(points[points.length - 1])}`
}

/** A line with square corners, for the loop of a message to itself. */
const polyline = (points: Pt[]): string => points.map((p, i) => `${i ? 'L' : 'M'}${pt(p)}`).join(' ')

/** Triangle at `tip`, pointing away from `from`. Drawn as a shape, so no marker ids are needed. */
function arrowHead(from: Pt, tip: Pt, size = 9): string {
  const dx = tip.x - from.x
  const dy = tip.y - from.y
  const len = Math.hypot(dx, dy) || 1
  const ux = dx / len
  const uy = dy / len
  const bx = tip.x - ux * size
  const by = tip.y - uy * size
  const half = size * 0.42
  return `${pt(tip)} ${r1(bx - uy * half)} ${r1(by + ux * half)} ${r1(bx + uy * half)} ${r1(by - ux * half)}`
}

const dash = (change: PictureChange): string => (change === 'removed' ? ' stroke-dasharray="5 4"' : '')

function shape(n: LaidNode, tone: Tone): string {
  const { x, y, w, h } = n
  const paint = `fill="${tone.fill}" stroke="${tone.stroke}" stroke-width="1.5"${dash(n.node.change)}`
  switch (n.node.shape) {
    case 'decision':
      return `<polygon points="${r1(x + w / 2)} ${r1(y)} ${r1(x + w)} ${r1(y + h / 2)} ${r1(x + w / 2)} ${r1(y + h)} ${r1(x)} ${r1(y + h / 2)}" ${paint}/>`
    case 'store': {
      const c = STORE_CAP
      const body = `M${r1(x)} ${r1(y + c)} A${r1(w / 2)} ${c} 0 0 1 ${r1(x + w)} ${r1(y + c)} V${r1(y + h - c)} A${r1(w / 2)} ${c} 0 0 1 ${r1(x)} ${r1(y + h - c)} Z`
      const lid = `M${r1(x)} ${r1(y + c)} A${r1(w / 2)} ${c} 0 0 0 ${r1(x + w)} ${r1(y + c)}`
      return `<path d="${body}" ${paint}/><path d="${lid}" fill="none" stroke="${tone.stroke}" stroke-width="1.5"${dash(n.node.change)}/>`
    }
    case 'external':
      return `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}" rx="${r1(Math.min(h / 2, 22))}" ${paint}/>`
    default:
      return `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}" rx="6" ${paint}/>`
  }
}

function lines(texts: string[], cx: number, cy: number, fill: string, size = NODE_FONT, weight = ''): string {
  const first = cy - ((texts.length - 1) * LINE_H) / 2 + size * 0.35
  const spans = texts.map((t, i) => `<tspan x="${r1(cx)}" y="${r1(first + i * LINE_H)}">${esc(t)}</tspan>`).join('')
  return `<text text-anchor="middle" font-size="${size}"${weight ? ` font-weight="${weight}"` : ''} fill="${fill}">${spans}</text>`
}

export interface SvgOptions {
  palette?: Palette
  /** Drawn above the picture; for a picture that leaves the app without its page around it. */
  title?: string
  subtitle?: string
  /** Highest risk rating of a node's files, by node id; shown as a small dot with a letter. */
  risk?: Record<string, 'high' | 'medium' | 'low'>
}

export interface Rendered {
  svg: string
  width: number
  height: number
}

function tooltip(n: LaidNode): string {
  const parts = [n.node.label, n.node.note, ...n.node.files].filter(Boolean)
  return `<title>${esc(parts.join('\n'))}</title>`
}

function drawNode(n: LaidNode, p: Palette, risk: SvgOptions['risk']): string {
  const tone = p.tone[n.node.change]
  const cy = n.y + n.h / 2 + (n.node.shape === 'store' ? STORE_CAP / 2 : 0)
  let out = `<g class="pic-node" data-node="${esc(n.id)}" data-files="${n.node.files.length}">${tooltip(n)}${shape(n, tone)}${lines(n.lines, n.x + n.w / 2, cy, tone.text)}`
  const level = risk?.[n.id]
  if (level) {
    const bx = n.x + n.w - 4
    const by = n.y + 4
    out += `<circle cx="${r1(bx)}" cy="${r1(by)}" r="8" fill="${p.risk[level]}" stroke="${p.bg}" stroke-width="2"/>`
    out += `<text x="${r1(bx)}" y="${r1(by + 3.2)}" text-anchor="middle" font-size="9" font-weight="700" fill="${p.bg}">${level[0].toUpperCase()}</text>`
  }
  return `${out}</g>`
}

function drawEdge(e: LaidEdge, p: Palette, sequence: boolean, bgAt: (at: Pt) => string): string {
  const colour = p.line[e.change]
  const pts = e.points
  if (pts.length < 2) return ''
  const self = sequence && e.from === e.to
  const d = self ? polyline(pts) : curve(pts)
  let out = `<g class="pic-edge" data-from="${esc(e.from)}" data-to="${esc(e.to)}">`
  out += `<path d="${d}" fill="none" stroke="${colour}" stroke-width="1.5"${dash(e.change)}/>`
  out += `<polygon points="${arrowHead(pts[pts.length - 2], pts[pts.length - 1])}" fill="${colour}"/>`
  if (e.step !== null) {
    // The number sits on the line, just after where the message starts.
    const dir = Math.sign(pts[1].x - pts[0].x) || 1
    const at = self ? { x: pts[0].x + 17, y: pts[0].y } : { x: pts[0].x + dir * 17, y: pts[0].y }
    out += `<circle cx="${r1(at.x)}" cy="${r1(at.y)}" r="8.5" fill="${colour}"/>`
    out += `<text x="${r1(at.x)}" y="${r1(at.y + 3.4)}" text-anchor="middle" font-size="10" font-weight="700" fill="${p.bg}">${e.step}</text>`
  }
  if (e.label && e.labelAt) {
    const { x, y } = e.labelAt
    out += `<rect x="${r1(x - e.labelW / 2)}" y="${r1(y - 9)}" width="${r1(e.labelW)}" height="18" rx="4" fill="${bgAt(e.labelAt)}"/>`
    out += `<text x="${r1(x)}" y="${r1(y + EDGE_FONT * 0.35)}" text-anchor="middle" font-size="${EDGE_FONT}" fill="${e.change === 'context' ? p.dim : colour}">${esc(e.label)}</text>`
  }
  return `${out}</g>`
}

const LEGEND_H = 30
const LEGEND_ORDER: readonly PictureChange[] = ['added', 'changed', 'removed', 'context']

export function renderSvg(layout: Layout, measure: Measure, opts: SvgOptions = {}): Rendered {
  const p = opts.palette ?? DARK
  const used = new Set<PictureChange>([...layout.nodes.map((n) => n.node.change), ...layout.edges.map((e) => e.change)])
  const legend = LEGEND_ORDER.filter((c) => used.has(c)).map((c) => ({ change: c, w: 18 + measure(CHANGE_LABEL[c], EDGE_FONT) + 18 }))
  const legendW = legend.reduce((n, l) => n + l.w, 0)

  const titleH = opts.title ? (opts.subtitle ? 52 : 38) : 0
  const titleW = Math.max(opts.title ? measure(opts.title, 15) * 1.08 : 0, opts.subtitle ? measure(opts.subtitle, EDGE_FONT) : 0)
  const width = Math.ceil(Math.max(layout.width, legendW + MARGIN * 2, titleW + MARGIN * 2))
  const height = Math.ceil(titleH + layout.height + (legend.length ? LEGEND_H : 0))
  const ox = Math.round((width - layout.width) / 2)

  let body = ''
  for (const g of layout.groups) {
    body += `<rect class="pic-group" x="${r1(g.x)}" y="${r1(g.y)}" width="${r1(g.w)}" height="${r1(g.h)}" rx="8" fill="${p.groupFill}" stroke="${p.groupStroke}" stroke-width="1"/>`
  }
  // A label on an arrow hides the line behind it, so its background has to match what it lies on.
  const bgAt = (at: Pt): string =>
    layout.groups.some((g) => at.x >= g.x && at.x <= g.x + g.w && at.y >= g.y && at.y <= g.y + g.h) ? p.groupFill : p.bg
  for (const l of layout.lifelines) {
    body += `<line x1="${r1(l.x)}" y1="${r1(l.y1)}" x2="${r1(l.x)}" y2="${r1(l.y2)}" stroke="${p.lifeline}" stroke-width="1" stroke-dasharray="3 4"/>`
  }
  const sequence = layout.kind === 'sequence'
  for (const e of layout.edges) body += drawEdge(e, p, sequence, bgAt)
  // Group names go over the arrows (one may cross a border right there). They sit on the top border, like the
  // legend of a fieldset, so they need no room inside the group.
  for (const g of layout.groups) {
    const labelW = measure(g.label, EDGE_FONT) * 1.06 + 12
    body += `<rect x="${r1(g.x + 10)}" y="${r1(g.y - 9)}" width="${r1(labelW)}" height="18" rx="4" fill="${p.bg}"/>`
    body += `<text x="${r1(g.x + 16)}" y="${r1(g.y + EDGE_FONT * 0.35)}" font-size="${EDGE_FONT}" font-weight="600" fill="${p.dim}">${esc(g.label)}</text>`
  }
  for (const n of layout.nodes) body += drawNode(n, p, opts.risk)

  let out = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${FONT}">`
  out += `<rect width="${width}" height="${height}" fill="${p.bg}"/>`
  if (opts.title) {
    out += `<text x="${MARGIN}" y="26" font-size="15" font-weight="600" fill="${p.text}">${esc(opts.title)}</text>`
    if (opts.subtitle) out += `<text x="${MARGIN}" y="44" font-size="${EDGE_FONT}" fill="${p.dim}">${esc(opts.subtitle)}</text>`
  }
  out += `<g transform="translate(${ox} ${titleH})">${body}</g>`
  if (legend.length) {
    let x = MARGIN
    const y = height - LEGEND_H / 2 - 4
    out += '<g class="pic-legend">'
    for (const l of legend) {
      const tone = p.tone[l.change]
      out += `<rect x="${r1(x)}" y="${r1(y - 6)}" width="12" height="12" rx="3" fill="${tone.fill}" stroke="${tone.stroke}" stroke-width="1.5"${dash(l.change)}/>`
      out += `<text x="${r1(x + 18)}" y="${r1(y + EDGE_FONT * 0.35)}" font-size="${EDGE_FONT}" fill="${p.dim}">${CHANGE_LABEL[l.change]}</text>`
      x += l.w
    }
    out += '</g>'
  }
  return { svg: `${out}</svg>`, width, height }
}
