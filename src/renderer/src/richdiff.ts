import { renderMarkdown } from './markdown'
import { diffSeq } from './seqdiff'

export interface RichDiff {
  fragment: DocumentFragment
  /** Number of blocks marked as added or removed. */
  changes: number
}

const LISTS = new Set(['UL', 'OL'])

/**
 * Rendered "rich" diff of two Markdown sources, like GitHub's rich diff: both versions are rendered,
 * their top-level blocks are compared, and added/removed blocks are marked with rd-add / rd-del.
 * Lists are compared item by item, so one changed bullet does not mark the whole list.
 */
export function renderRichDiff(original: string, modified: string): RichDiff {
  const a = Array.from(renderMarkdown(original).children)
  const b = Array.from(renderMarkdown(modified).children)
  const fragment = document.createDocumentFragment()
  const counter = { n: 0 }
  for (const node of merge(a, b, counter)) fragment.appendChild(node)
  return { fragment, changes: counter.n }
}

function merge(a: Element[], b: Element[], counter: { n: number }): Node[] {
  const out: Node[] = []
  const ops = diffSeq(
    a.map((e) => e.outerHTML),
    b.map((e) => e.outerHTML)
  )
  for (let i = 0; i < ops.length; ) {
    const op = ops[i]
    if (op.t === 'eq') {
      out.push(b[op.b].cloneNode(true))
      i++
      continue
    }
    // A run of consecutive changes: gather its removed and added blocks.
    const dels: Element[] = []
    const adds: Element[] = []
    for (; i < ops.length && ops[i].t !== 'eq'; i++) {
      const o = ops[i]
      if (o.t === 'del') dels.push(a[o.a])
      else if (o.t === 'add') adds.push(b[o.b])
    }
    if (dels.length === adds.length) {
      for (let k = 0; k < dels.length; k++) {
        if (LISTS.has(dels[k].tagName) && dels[k].tagName === adds[k].tagName) {
          out.push(mergeList(dels[k], adds[k], counter))
        } else {
          out.push(mark(dels[k], 'rd-del', counter), mark(adds[k], 'rd-add', counter))
        }
      }
    } else {
      for (const d of dels) out.push(mark(d, 'rd-del', counter))
      for (const e of adds) out.push(mark(e, 'rd-add', counter))
    }
  }
  return out
}

function mergeList(a: Element, b: Element, counter: { n: number }): Element {
  const list = b.cloneNode(false) as Element
  for (const node of merge(Array.from(a.children), Array.from(b.children), counter)) list.appendChild(node)
  return list
}

function mark(el: Element, cls: 'rd-add' | 'rd-del', counter: { n: number }): Element {
  const copy = el.cloneNode(true) as Element
  copy.classList.add(cls)
  if (cls === 'rd-del') {
    copy.removeAttribute('id')
    for (const e of Array.from(copy.querySelectorAll('[id]'))) e.removeAttribute('id')
  }
  counter.n++
  return copy
}
