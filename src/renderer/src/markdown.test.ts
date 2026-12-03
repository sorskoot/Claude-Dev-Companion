// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { renderMarkdown } from './markdown'

const html = (src: string): string => {
  const div = document.createElement('div')
  div.appendChild(renderMarkdown(src))
  return div.innerHTML
}

describe('GitHub colour syntax', () => {
  it('renders $\\color{#hex}{\\textsf{text}}$ as a coloured span', () => {
    const out = html('$\\color{#ff71ce}{\\textsf{JANITOR DROID REPORT}}$')
    expect(out).toContain('<span style="color: #ff71ce">JANITOR DROID REPORT</span>')
    expect(out).not.toContain('$')
  })
  it('supports named colours and plain text bodies, inline in a sentence', () => {
    expect(html('a $\\color{red}{warn}$ b')).toContain('a <span style="color: red">warn</span> b')
  })
  it('rejects anything that is not a plain colour', () => {
    expect(html('$\\color{red;background:url(x)}{t}$')).not.toContain('<span')
  })
  it('rejects hex colours of invalid length', () => {
    expect(html('$\\color{#12345}{warn}$')).not.toContain('<span')
    expect(html('$\\color{#1234567}{warn}$')).not.toContain('<span')
    expect(html('$\\color{#1234}{warn}$')).toContain('<span style="color: #1234">warn</span>')
  })
  it('leaves other dollar text alone', () => {
    expect(html('costs $5 and $10')).toContain('costs $5 and $10')
  })
})
