import { Graph, layout as dagreLayout } from '@dagrejs/dagre'
import type { PictureChange, PictureNode, PictureView } from '../../../shared/api'

// Where every box and arrow of a picture goes. Pure: text width comes in as a function, so this runs in tests
// without a browser. Graphs (components, flow, states) are positioned by dagre; a sequence is columns and rows.
// Drawing the result is svg.ts.

/** Width of `text` in pixels at `fontSize`. */
export type Measure = (text: string, fontSize: number) => number

export interface Pt {
  x: number
  y: number
}

export interface LaidNode {
  id: string
  /** Top-left corner and size. */
  x: number
  y: number
  w: number
  h: number
  lines: string[]
  node: PictureNode
}

export interface LaidGroup {
  id: string
  label: string
  x: number
  y: number
  w: number
  h: number
}

export interface LaidEdge {
  from: string
  to: string
  change: PictureChange
  label: string
  points: Pt[]
  /** Centre of the label, when there is one. */
  labelAt: Pt | null
  labelW: number
  /** Position in the order of a sequence (1, 2, ...); null in a graph. */
  step: number | null
}

/** The dashed line under a participant of a sequence. */
export interface Lifeline {
  x: number
  y1: number
  y2: number
}

export interface Layout {
  kind: PictureView['kind']
  width: number
  height: number
  nodes: LaidNode[]
  groups: LaidGroup[]
  edges: LaidEdge[]
  lifelines: Lifeline[]
}

export const NODE_FONT = 13
export const EDGE_FONT = 11
export const LINE_H = 17
export const MARGIN = 28
const PAD_X = 14
const PAD_Y = 10
const MIN_W = 84
const MAX_TEXT_W = 170
const MAX_LINES = 3
/** Height of the rounded top of a store (cylinder). */
export const STORE_CAP = 7

/** Break a label into lines no wider than `maxW`: at spaces first, inside long names after / . _ - : and as a last resort anywhere. */
export function wrapLabel(label: string, maxW: number, measure: Measure, font = NODE_FONT, maxLines = MAX_LINES): string[] {
  const fits = (s: string) => measure(s, font) <= maxW
  const lines: string[] = []
  let cur = ''
  const push = () => {
    if (cur) lines.push(cur)
    cur = ''
  }
  for (const word of label.split(/\s+/).filter(Boolean)) {
    if (!cur && fits(word)) cur = word
    else if (cur && fits(`${cur} ${word}`)) cur = `${cur} ${word}`
    else if (fits(word)) {
      push()
      cur = word
    } else {
      // A name that is too wide for a line by itself: continue on the current line and break inside it.
      let glue = cur ? ' ' : ''
      for (const piece of word.split(/(?<=[/._\-:\\])/)) {
        if (fits(cur + glue + piece)) cur += glue + piece
        else {
          push()
          let rest = piece
          while (rest && !fits(rest)) {
            let n = rest.length - 1
            while (n > 1 && !fits(rest.slice(0, n))) n--
            lines.push(rest.slice(0, n))
            rest = rest.slice(n)
          }
          cur = rest
        }
        glue = ''
      }
    }
  }
  push()
  if (lines.length <= maxLines) return lines.length ? lines : ['']
  const kept = lines.slice(0, maxLines)
  let last = kept[maxLines - 1]
  while (last.length > 1 && !fits(`${last}…`)) last = last.slice(0, -1)
  kept[maxLines - 1] = `${last}…`
  return kept
}

interface Sized {
  w: number
  h: number
  lines: string[]
}

/** Size of a node from its text and shape. */
export function sizeNode(node: PictureNode, measure: Measure, maxTextW = MAX_TEXT_W): Sized {
  const decision = node.shape === 'decision'
  const lines = wrapLabel(node.label, decision ? Math.min(maxTextW, 120) : maxTextW, measure)
  const tw = Math.max(...lines.map((l) => measure(l, NODE_FONT)))
  const th = lines.length * LINE_H
  if (decision) {
    // The text box has to fit inside the diamond: tw / w + th / h <= 1.
    const w = Math.max(MIN_W + 20, Math.ceil(tw * 1.6 + 30))
    const h = Math.max(46, Math.ceil(th / (1 - tw / w) + 6))
    return { w, h, lines }
  }
  const w = Math.max(MIN_W, Math.ceil(tw + PAD_X * 2 + (node.shape === 'external' ? 8 : 0)))
  const h = th + PAD_Y * 2 + (node.shape === 'store' ? STORE_CAP * 2 : 0)
  return { w, h, lines }
}

/** Where the line from the centre of a diamond towards `p` leaves the diamond. */
function clipDiamond(n: LaidNode, p: Pt): Pt {
  const cx = n.x + n.w / 2
  const cy = n.y + n.h / 2
  const dx = p.x - cx
  const dy = p.y - cy
  const k = Math.abs(dx) / (n.w / 2) + Math.abs(dy) / (n.h / 2)
  return k ? { x: cx + dx / k, y: cy + dy / k } : { x: cx, y: cy }
}

export function layoutView(view: PictureView, measure: Measure): Layout {
  return view.kind === 'sequence' ? layoutSequence(view, measure) : layoutGraph(view, measure)
}

function layoutGraph(view: PictureView, measure: Measure): Layout {
  const g = new Graph({ compound: true, multigraph: true })
  g.setGraph({
    rankdir: view.kind === 'components' ? 'LR' : 'TB',
    nodesep: 34,
    edgesep: 18,
    ranksep: view.kind === 'components' ? 64 : 48,
    marginx: MARGIN,
    marginy: MARGIN
  })
  g.setDefaultEdgeLabel(() => ({}))

  const sized = new Map<string, Sized>()
  const groupIds = new Set(view.groups.map((gr) => gr.id))
  for (const gr of view.groups) g.setNode(gr.id, {})
  for (const n of view.nodes) {
    const s = sizeNode(n, measure)
    sized.set(n.id, s)
    g.setNode(n.id, { width: s.w, height: s.h })
    if (n.group && groupIds.has(n.group)) g.setParent(n.id, n.group)
  }
  const known = new Set(view.nodes.map((n) => n.id))
  const edges = view.edges.filter((e) => known.has(e.from) && known.has(e.to) && e.from !== e.to)
  edges.forEach((e, i) => {
    const labelW = e.label ? Math.ceil(measure(e.label, EDGE_FONT)) + 10 : 0
    g.setEdge(e.from, e.to, e.label ? { width: labelW, height: 18, labelpos: 'c' } : {}, `e${i}`)
  })
  dagreLayout(g)

  const nodes: LaidNode[] = view.nodes.map((n) => {
    const at = g.node(n.id) as { x: number; y: number }
    const s = sized.get(n.id)!
    return { id: n.id, x: at.x - s.w / 2, y: at.y - s.h / 2, w: s.w, h: s.h, lines: s.lines, node: n }
  })
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const usedGroups = new Set(view.nodes.map((n) => n.group))
  const groups: LaidGroup[] = view.groups
    .filter((gr) => usedGroups.has(gr.id))
    .map((gr) => {
      const at = g.node(gr.id) as { x: number; y: number; width: number; height: number }
      return { id: gr.id, label: gr.label, x: at.x - at.width / 2, y: at.y - at.height / 2, w: at.width, h: at.height }
    })

  const laid: LaidEdge[] = edges.map((e, i) => {
    const d = g.edge(e.from, e.to, `e${i}`) as { points?: Pt[]; x?: number; y?: number; width?: number }
    const from = byId.get(e.from)!
    const to = byId.get(e.to)!
    let points = (d.points ?? []).map((p) => ({ x: p.x, y: p.y }))
    if (points.length < 2) points = [centre(from), centre(to)]
    if (from.node.shape === 'decision') points[0] = clipDiamond(from, points[1])
    if (to.node.shape === 'decision') points[points.length - 1] = clipDiamond(to, points[points.length - 2])
    const hasLabel = !!e.label && typeof d.x === 'number' && typeof d.y === 'number'
    return {
      from: e.from,
      to: e.to,
      change: e.change,
      label: e.label,
      points,
      labelAt: hasLabel ? { x: d.x!, y: d.y! } : null,
      labelW: hasLabel ? (d.width ?? 0) : 0,
      step: null
    }
  })

  const graph = g.graph() as { width?: number; height?: number }
  // dagre's own size can miss a curve or label that swings outside: take the furthest thing drawn as well.
  const right = Math.max(...nodes.map((n) => n.x + n.w), ...groups.map((gr) => gr.x + gr.w), ...laid.flatMap((e) => e.points.map((p) => p.x)), 0)
  const bottom = Math.max(...nodes.map((n) => n.y + n.h), ...groups.map((gr) => gr.y + gr.h), ...laid.flatMap((e) => e.points.map((p) => p.y)), 0)
  return {
    kind: view.kind,
    width: Math.ceil(Math.max(graph.width ?? 0, right + MARGIN)),
    height: Math.ceil(Math.max(graph.height ?? 0, bottom + MARGIN)),
    nodes,
    groups,
    edges: laid,
    lifelines: []
  }
}

const centre = (n: LaidNode): Pt => ({ x: n.x + n.w / 2, y: n.y + n.h / 2 })

const SEQ_MIN_GAP = 150
const SEQ_ROW = 40
const SEQ_SELF_ROW = 52
const SEQ_SELF_W = 34

/** A sequence: one column per participant, one row per message, in the order given. */
function layoutSequence(view: PictureView, measure: Measure): Layout {
  const sizes = view.nodes.map((n) => sizeNode({ ...n, shape: n.shape === 'decision' ? 'step' : n.shape }, measure, 130))
  const index = new Map(view.nodes.map((n, i) => [n.id, i]))
  const edges = view.edges.filter((e) => index.has(e.from) && index.has(e.to))
  const count = view.nodes.length

  // gap[i] = distance between the centres of column i and i + 1. Wide enough for the boxes and for every label that crosses it.
  const gap = Array.from({ length: Math.max(0, count - 1) }, (_, i) => Math.max(SEQ_MIN_GAP, (sizes[i].w + sizes[i + 1].w) / 2 + 30))
  let rightRoom = 0
  for (const e of edges) {
    const a = index.get(e.from)!
    const b = index.get(e.to)!
    const labelW = e.label ? measure(e.label, EDGE_FONT) : 0
    if (a === b) {
      const need = SEQ_SELF_W + labelW + 24
      if (a < count - 1) gap[a] = Math.max(gap[a], need + sizes[a + 1].w / 2)
      else rightRoom = Math.max(rightRoom, need)
      continue
    }
    const lo = Math.min(a, b)
    const hi = Math.max(a, b)
    // Room for the label plus the step number at the start of the arrow.
    const need = labelW + 64
    const have = gap.slice(lo, hi).reduce((n, v) => n + v, 0)
    if (need > have) for (let i = lo; i < hi; i++) gap[i] += (need - have) / (hi - lo)
  }

  const headH = Math.max(...sizes.map((s) => s.h), 0)
  const xs: number[] = []
  let x = MARGIN + (sizes[0]?.w ?? 0) / 2
  for (let i = 0; i < count; i++) {
    xs.push(x)
    x += gap[i] ?? 0
  }
  const nodes: LaidNode[] = view.nodes.map((n, i) => ({
    id: n.id,
    x: xs[i] - sizes[i].w / 2,
    y: MARGIN + (headH - sizes[i].h) / 2,
    w: sizes[i].w,
    h: sizes[i].h,
    lines: sizes[i].lines,
    node: n
  }))

  let y = MARGIN + headH + 14
  const laid: LaidEdge[] = edges.map((e, i) => {
    const a = xs[index.get(e.from)!]
    const b = xs[index.get(e.to)!]
    const labelW = e.label ? Math.ceil(measure(e.label, EDGE_FONT)) + 10 : 0
    const base = { from: e.from, to: e.to, change: e.change, label: e.label, labelW, step: i + 1 }
    if (a === b) {
      y += SEQ_SELF_ROW
      const top = y - 22
      return {
        ...base,
        points: [
          { x: a, y: top },
          { x: a + SEQ_SELF_W, y: top },
          { x: a + SEQ_SELF_W, y },
          { x: a, y }
        ],
        labelAt: e.label ? { x: a + SEQ_SELF_W + 8 + labelW / 2, y: y - 11 } : null
      }
    }
    y += SEQ_ROW
    return {
      ...base,
      points: [
        { x: a, y },
        { x: b, y }
      ],
      labelAt: e.label ? { x: (a + b) / 2, y: y - 11 } : null
    }
  })

  const end = y + 22
  const lastRight = count ? xs[count - 1] + Math.max(sizes[count - 1].w / 2, rightRoom) : 0
  return {
    kind: 'sequence',
    width: Math.ceil(lastRight + MARGIN),
    height: Math.ceil(end + MARGIN),
    nodes,
    groups: [],
    edges: laid,
    lifelines: nodes.map((n) => ({ x: n.x + n.w / 2, y1: MARGIN + headH, y2: end }))
  }
}
