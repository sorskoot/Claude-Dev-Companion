import { ref, type Ref } from 'vue'

const MAX_MATCHES = 5000

/** Start offsets of every case-insensitive occurrence of `query` in `text` (non-overlapping). */
export function findOffsets(text: string, query: string): number[] {
  const out: number[] = []
  if (!query) return out
  const hay = text.toLowerCase()
  const needle = query.toLowerCase()
  // toLowerCase can change length for a few characters; fall back to no matches rather than wrong offsets.
  if (hay.length !== text.length) return out
  let i = hay.indexOf(needle)
  while (i !== -1 && out.length < MAX_MATCHES) {
    out.push(i)
    i = hay.indexOf(needle, i + needle.length)
  }
  return out
}

const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA'])

/** One Range per match, across all visible text under `root` (matches may span inline elements). */
export function collectRanges(root: Node, query: string): Range[] {
  if (!query) return []
  const nodes: Text[] = []
  const starts: number[] = []
  let text = ''
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => {
      for (let p = n.parentElement; p && p !== root; p = p.parentElement) if (SKIP.has(p.tagName)) return NodeFilter.FILTER_REJECT
      return NodeFilter.FILTER_ACCEPT
    }
  })
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    nodes.push(n as Text)
    starts.push(text.length)
    text += (n as Text).data
  }
  const locate = (offset: number): [Text, number] => {
    let lo = 0
    let hi = starts.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (starts[mid] <= offset) lo = mid
      else hi = mid - 1
    }
    return [nodes[lo], offset - starts[lo]]
  }
  return findOffsets(text, query).map((o) => {
    const range = document.createRange()
    const [sn, so] = locate(o)
    const [en, eo] = locate(o + query.length - 1)
    range.setStart(sn, so)
    range.setEnd(en, eo + 1)
    return range
  })
}

export function paint(ranges: Range[], current: number): void {
  if (!CSS.highlights) return
  CSS.highlights.set('find', new Highlight(...ranges))
  if (ranges[current]) CSS.highlights.set('find-current', new Highlight(ranges[current]))
  else CSS.highlights.delete('find-current')
}

export function unpaint(): void {
  CSS.highlights?.delete('find')
  CSS.highlights?.delete('find-current')
}

/** Find-in-page state for rendered content under `root` (Markdown preview, PR description). */
export function useDomFind(root: Ref<HTMLElement | null | undefined>) {
  const open = ref(false)
  const query = ref('')
  const count = ref(0)
  const index = ref(0)
  let ranges: Range[] = []

  function reveal(): void {
    paint(ranges, index.value)
    const r = ranges[index.value]
    if (!r) return
    const el = r.startContainer.parentElement
    el?.scrollIntoView({ block: 'center' })
  }

  /** Recompute matches; `keep` leaves the current match where it is (used after a live re-render). */
  function run(keep = false): void {
    ranges = root.value && open.value ? collectRanges(root.value, query.value) : []
    count.value = ranges.length
    index.value = keep ? Math.min(index.value, Math.max(ranges.length - 1, 0)) : 0
    if (keep) paint(ranges, index.value)
    else reveal()
  }

  function step(dir: 1 | -1): void {
    if (!ranges.length) return
    index.value = (index.value + dir + ranges.length) % ranges.length
    reveal()
  }

  function close(): void {
    open.value = false
    ranges = []
    count.value = 0
    unpaint()
  }

  return { open, query, count, index, run, step, close }
}
