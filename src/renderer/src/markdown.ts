import MarkdownIt from 'markdown-it'
import DOMPurify from 'dompurify'
import { resolveRelative } from './util'
import { ghImageUrl, isGithubImageUrl } from '../../shared/ghImage'

const md = new MarkdownIt({ html: true, linkify: true })

// An instance of our own: Mermaid adds hooks to the shared one, which must not change how Markdown is sanitised.
const purify = DOMPurify(window)

// GitHub's coloured-text math: $\color{#ff71ce}{\textsf{text}}$ (also named colours, e.g. $\color{red}{text}$).
// Only this form is handled, not general LaTeX. The colour is strictly validated before it reaches a style attribute.
const COLOR_MATH = /^\$\\color\{(#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|[a-z]+)\}\{((?:\\(?:textsf|textbf|textit|texttt|text|mathrm|mathbf|mathit|mathsf)\{([^{}$]*)\}|[^{}$\\]*))\}\$/i
md.inline.ruler.before('escape', 'color_math', (state, silent) => {
  if (state.src.charCodeAt(state.pos) !== 0x24 /* $ */) return false
  const m = COLOR_MATH.exec(state.src.slice(state.pos))
  if (!m) return false
  if (!silent) {
    const open = state.push('color_math_open', 'span', 1)
    open.attrSet('style', `color: ${m[1]}`)
    const text = state.push('text', '', 0)
    text.content = (m[3] ?? m[2]).replace(/\\ /g, ' ')
    state.push('color_math_close', 'span', -1)
  }
  state.pos += m[0].length
  return true
})

// GitHub-style heading ids so in-page links (#section) work.
md.core.ruler.push('heading_ids', (state) => {
  const used = new Map<string, number>()
  const tokens = state.tokens
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].type !== 'heading_open') continue
    const inline = tokens[i + 1]
    const text = (inline.children ?? [])
      .filter((c) => c.type === 'text' || c.type === 'code_inline')
      .map((c) => c.content)
      .join('')
    let slug = text
      .toLowerCase()
      .trim()
      .replace(/[^\p{L}\p{N}\s_-]/gu, '')
      .replace(/\s+/g, '-')
    const n = used.get(slug) ?? 0
    used.set(slug, n + 1)
    if (n > 0) slug = `${slug}-${n}`
    tokens[i].attrSet('id', slug)
  }
  return true
})

const ABSOLUTE = /^([a-z][a-z0-9+.-]*:|\/\/|#)/i

export interface RenderContext {
  /** Workspace-relative path of the Markdown file; enables relative image/link resolution. */
  file?: string
  /** Workspace token for cdc:// URLs. */
  token?: string
  /** owner/name of the GitHub repo the text belongs to (PR text); needed for private user-attachments images. */
  repo?: string
}

export function cdcUrl(token: string, rel: string): string {
  return `cdc://${token}/${rel.split('/').map(encodeURIComponent).join('/')}`
}

/** Markdown -> sanitized DOM. Untrusted input (PR text, files) always passes through DOMPurify. */
export function renderMarkdown(source: string, ctx: RenderContext = {}): DocumentFragment {
  const html = md.render(source)
  const fragment = purify.sanitize(html,{ RETURN_DOM_FRAGMENT: true }) as DocumentFragment
  // GitHub images (often in a private repo) go through the main process, which adds the gh token.
  for (const img of Array.from(fragment.querySelectorAll('img'))) {
    const src = img.getAttribute('src')
    if (src && isGithubImageUrl(src)) img.setAttribute('src', ghImageUrl(src, ctx.repo))
  }
  if (ctx.file !== undefined && ctx.token) {
    for (const img of Array.from(fragment.querySelectorAll('img'))) {
      const src = img.getAttribute('src')
      if (!src || ABSOLUTE.test(src)) continue
      const rel = resolveRelative(ctx.file, decodeURI(src.split(/[?#]/)[0]))
      if (rel === null) img.removeAttribute('src')
      else img.setAttribute('src', cdcUrl(ctx.token, rel))
    }
  }
  return fragment
}
