// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { MERMAID_CONFIG, createDiagramRenderer, errorLine, renderDiagrams, viewBoxSize, type Diagram } from './mermaid'

const diagram = (src: string): Diagram => ({ src, width: 200, height: 100, alt: 'Mermaid diagram' })

function page(html: string): HTMLElement {
  const el = document.createElement('div')
  el.innerHTML = html
  return el
}

const block = (source: string, cls = ''): string => `<pre class="${cls}"><code class="language-mermaid">${source}\n</code></pre>`

describe('MERMAID_CONFIG', () => {
  it('is strict, and a diagram cannot change that', () => {
    expect(MERMAID_CONFIG.securityLevel).toBe('strict')
    expect(MERMAID_CONFIG.suppressErrorRendering).toBe(true)
    expect(MERMAID_CONFIG.secure).toEqual(expect.arrayContaining(['secure', 'securityLevel', 'maxTextSize', 'maxEdges']))
  })
})

describe('viewBoxSize', () => {
  it('reads width and height, rounded up', () => {
    expect(viewBoxSize('0 0 320.5 99.1')).toEqual({ width: 321, height: 100 })
    expect(viewBoxSize('-8,-8,50,40')).toEqual({ width: 50, height: 40 })
  })
  it('rejects a missing or empty box', () => {
    for (const bad of [null, '', '0 0 10', '0 0 0 10', '0 0 a b']) expect(viewBoxSize(bad)).toBeNull()
  })
})

describe('errorLine', () => {
  it('keeps the first line only', () => {
    expect(errorLine(new Error('Parse error on line 2:\n...A -->\n---^'))).toBe('Parse error on line 2')
    expect(errorLine('')).toBe('unknown error')
  })
  it('shortens a long line', () => {
    expect(errorLine(new Error('x'.repeat(500)))).toHaveLength(160)
  })
})

describe('createDiagramRenderer', () => {
  it('draws one diagram at a time and each source once', async () => {
    let busy = 0
    let most = 0
    const draw = vi.fn(async (s: string) => {
      most = Math.max(most, ++busy)
      await new Promise((r) => setTimeout(r, 1))
      busy--
      return diagram(s)
    })
    const renderer = createDiagramRenderer(draw)
    await Promise.all(['a', 'b', 'a'].map((s) => renderer.render(s)))
    expect(most).toBe(1)
    expect(draw).toHaveBeenCalledTimes(2)
    expect(renderer.cached('a')).toEqual(diagram('a'))
  })
  it('does not remember a failure, and goes on with the next diagram', async () => {
    const draw = vi.fn(async (s: string) => diagram(s)).mockRejectedValueOnce(new Error('nope'))
    const renderer = createDiagramRenderer(draw)
    const first = renderer.render('a')
    const second = renderer.render('b')
    await expect(first).rejects.toThrow('nope')
    await expect(second).resolves.toEqual(diagram('b'))
    expect(renderer.cached('a')).toBeUndefined()
    await expect(renderer.render('a')).resolves.toEqual(diagram('a'))
  })
  it('drops the oldest result beyond its limit', async () => {
    const renderer = createDiagramRenderer(async (s) => diagram(s), 2)
    for (const s of ['a', 'b', 'c']) await renderer.render(s)
    expect(renderer.cached('a')).toBeUndefined()
    expect(renderer.cached('c')).toBeDefined()
  })
})

describe('renderDiagrams', () => {
  it('replaces mermaid blocks and leaves other code alone', async () => {
    const el = page(`${block('graph TD; A--&gt;B', 'rd-add')}<pre><code class="language-ts">let a</code></pre>`)
    const draw = vi.fn(async () => diagram('data:one'))
    await renderDiagrams(el, createDiagramRenderer(draw))
    expect(draw).toHaveBeenCalledExactlyOnceWith('graph TD; A-->B')
    expect(el.querySelector('.mermaid-diagram.rd-add img')?.getAttribute('src')).toBe('data:one')
    expect(el.querySelectorAll('pre')).toHaveLength(1)
  })
  it('keeps the source and shows a short error when a diagram fails', async () => {
    const el = page(block('graph oops'))
    await renderDiagrams(
      el,
      createDiagramRenderer(() => Promise.reject(new Error('Parse error on line 1:\ndetails')))
    )
    expect(el.querySelector('pre code')?.textContent).toContain('graph oops')
    expect(el.querySelector('pre + .mermaid-error')?.textContent).toBe('Diagram not rendered: Parse error on line 1')
  })
  it('shows a diagram drawn before without waiting', async () => {
    const renderer = createDiagramRenderer(async () => diagram('data:one'))
    await renderDiagrams(page(block('graph TD')), renderer)
    const el = page(block('graph TD'))
    void renderDiagrams(el, renderer)
    expect(el.querySelector('img')).not.toBeNull()
  })
  it('leaves content that was rendered again while drawing', async () => {
    const el = page(block('old one') + block('old two'))
    let finish: (d: Diagram) => void = () => undefined
    const draw = vi.fn(() => new Promise<Diagram>((r) => (finish = r)))
    const running = renderDiagrams(el, createDiagramRenderer(draw))
    await vi.waitFor(() => expect(draw).toHaveBeenCalled())
    el.innerHTML = '<p>new content</p>'
    finish(diagram('data:late'))
    await running
    expect(el.innerHTML).toBe('<p>new content</p>')
    expect(draw).toHaveBeenCalledTimes(1)
  })
})
