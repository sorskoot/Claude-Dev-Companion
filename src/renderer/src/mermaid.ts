import type { MermaidConfig } from 'mermaid'

/**
 * Mermaid code blocks in rendered Markdown become diagrams. The source is untrusted (PR text, files), so Mermaid runs at
 * its strict security level and the result is shown as an <img>: the SVG cannot run scripts, load anything or style the
 * app around it.
 */

export const MERMAID_CONFIG: MermaidConfig = {
  startOnLoad: false,
  securityLevel: 'strict',
  // The app has a dark theme only.
  theme: 'dark',
  fontFamily: "'Segoe UI', system-ui, sans-serif",
  // Plain SVG text instead of HTML inside the SVG.
  htmlLabels: false,
  suppressErrorRendering: true,
  // Keys that %%{init}%% directives and front matter in a diagram may not change. The first six are Mermaid's own list.
  secure: [
    'secure',
    'securityLevel',
    'startOnLoad',
    'maxTextSize',
    'suppressErrorRendering',
    'maxEdges',
    'theme',
    'themeCSS',
    'fontFamily',
    'htmlLabels'
  ]
}

export interface Diagram {
  /** data: URL of the SVG. */
  src: string
  width: number
  height: number
  alt: string
}

/** Natural size of a diagram, from the viewBox of its SVG. */
export function viewBoxSize(viewBox: string | null): { width: number; height: number } | null {
  const parts = (viewBox ?? '').trim().split(/[\s,]+/).map(Number)
  const [, , width, height] = parts
  if (parts.length !== 4 || !(width > 0) || !(height > 0)) return null
  return { width: Math.ceil(width), height: Math.ceil(height) }
}

const MAX_ERROR = 160

/** One short line from whatever Mermaid threw (its parse errors span several lines). */
export function errorLine(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error)
  const line = text.split('\n')[0].trim().replace(/:$/, '') || 'unknown error'
  return line.length > MAX_ERROR ? `${line.slice(0, MAX_ERROR - 1)}…` : line
}

export interface DiagramRenderer {
  /** The finished diagram, when this source was drawn before. */
  cached(source: string): Diagram | undefined
  render(source: string): Promise<Diagram>
}

/**
 * Draws one diagram at a time (Mermaid keeps global state) and remembers the results, so a re-render of the same text
 * (live reload, a refreshed PR) shows its diagrams at once. Failures are not remembered.
 */
export function createDiagramRenderer(draw: (source: string) => Promise<Diagram>, limit = 100): DiagramRenderer {
  const done = new Map<string, Diagram>()
  let queue: Promise<unknown> = Promise.resolve()
  return {
    cached: (source) => done.get(source),
    render(source) {
      const result = queue.then(async () => {
        const hit = done.get(source)
        if (hit) return hit
        const diagram = await draw(source)
        done.set(source, diagram)
        if (done.size > limit) done.delete(done.keys().next().value!)
        return diagram
      })
      queue = result.catch(() => undefined)
      return result
    }
  }
}

/** Mermaid's output is HTML-serialised; an <img> needs well-formed XML with a size of its own. */
async function svgToDiagram(markup: string): Promise<Diagram> {
  const svg = new DOMParser().parseFromString(markup, 'text/html').querySelector('svg')
  if (!svg) throw new Error('Mermaid returned no diagram')
  const size = viewBoxSize(svg.getAttribute('viewBox'))
  if (!size) throw new Error('Mermaid returned a diagram without a size')
  svg.setAttribute('width', String(size.width))
  svg.setAttribute('height', String(size.height))
  svg.style.removeProperty('max-width')
  const alt = svg.querySelector(':scope > title')?.textContent?.trim() || 'Mermaid diagram'
  const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`
  const probe = new Image()
  probe.src = src
  await probe.decode()
  return { src, ...size, alt }
}

let drawn = 0

async function drawWithMermaid(source: string): Promise<Diagram> {
  // Mermaid is big: it is only loaded when the first diagram is shown.
  const { default: mermaid } = await import('mermaid')
  mermaid.initialize(MERMAID_CONFIG)
  // Mermaid measures text in the page. Give it an off-screen box of our own, so that nothing it leaves behind (also after
  // an error) stays in the page.
  const host = document.createElement('div')
  host.className = 'mermaid-host'
  host.setAttribute('aria-hidden', 'true')
  document.body.appendChild(host)
  try {
    const { svg } = await mermaid.render(`cdc-mermaid-${++drawn}`, source, host)
    return await svgToDiagram(svg)
  } finally {
    host.remove()
  }
}

const mermaidRenderer = createDiagramRenderer(drawWithMermaid)

function showDiagram(pre: Element, diagram: Diagram): void {
  const box = pre.ownerDocument.createElement('div')
  // Keeps the marks of the rich diff (rd-add / rd-del) on the diagram.
  box.className = `${pre.className} mermaid-diagram`.trim()
  const img = pre.ownerDocument.createElement('img')
  img.className = 'mermaid-img'
  img.alt = diagram.alt
  img.width = diagram.width
  img.height = diagram.height
  img.src = diagram.src
  box.appendChild(img)
  pre.replaceWith(box)
}

/** The source stays on screen, with the reason below it. */
function showError(pre: Element, error: unknown): void {
  const note = pre.ownerDocument.createElement('div')
  note.className = 'mermaid-error'
  note.textContent = `Diagram not rendered: ${errorLine(error)}`
  pre.after(note)
}

/**
 * Replaces every ```mermaid block under `root` with its diagram. Diagrams drawn before appear before this returns; the
 * others follow. Blocks that are no longer under `root` by then (the content was rendered again) are left alone.
 */
export async function renderDiagrams(root: Element, renderer: DiagramRenderer = mermaidRenderer): Promise<void> {
  const waiting: { pre: Element; source: string }[] = []
  for (const code of Array.from(root.querySelectorAll('pre > code'))) {
    if (!/(^|\s)language-mermaid(\s|$)/i.test(code.className)) continue
    const pre = code.parentElement!
    const source = (code.textContent ?? '').trim()
    if (!source) continue
    const diagram = renderer.cached(source)
    if (diagram) showDiagram(pre, diagram)
    else waiting.push({ pre, source })
  }
  for (const { pre, source } of waiting) {
    if (!root.contains(pre)) continue
    try {
      const diagram = await renderer.render(source)
      if (root.contains(pre)) showDiagram(pre, diagram)
    } catch (error) {
      if (root.contains(pre)) showError(pre, error)
    }
  }
}
