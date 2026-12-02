import type { PictureChange, PictureKind } from '../../../shared/api'
import { CHANGE_LABEL, esc } from './svg'
import template from './template.html?raw'

// Taking a picture out of the app: a self-contained HTML page (template.html with the SVGs placed in it),
// and PNG through a canvas. Saving and the clipboard themselves are done by the main process.

export const KIND_LABEL: Record<PictureKind, string> = {
  components: 'Components',
  flow: 'Flow',
  sequence: 'Sequence',
  states: 'States'
}

export interface PagePart {
  label: string
  change: PictureChange
  note: string
  files: string[]
}

export interface PageView {
  kind: PictureKind
  title: string
  caption: string
  /** SVG text from renderSvg. Placed as is: it is our own output, with every label already escaped. */
  svg: string
  parts: PagePart[]
}

export interface PageData {
  /** Page heading, for example "#12 Pin PRs". */
  heading: string
  /** Link target of the heading; only http(s) is used. */
  url: string
  /** Small line under the heading: who drew it, when, on which commit. */
  meta: string
  summary: string
  /** Shown when there are no views. */
  reason: string
  views: PageView[]
}

function viewHtml(v: PageView): string {
  const parts = v.parts
    .filter((p) => p.note || p.files.length)
    .map(
      (p) =>
        `<li><span class="tag ${p.change}">${CHANGE_LABEL[p.change]}</span><strong>${esc(p.label)}</strong>` +
        `${p.note ? ` <span class="note">${esc(p.note)}</span>` : ''}${p.files.map((f) => `<code>${esc(f)}</code>`).join('')}</li>`
    )
    .join('\n')
  return (
    `<section class="view">\n<h2>${esc(v.title)}<span class="kind">${KIND_LABEL[v.kind]}</span></h2>\n` +
    `<div class="caption">${esc(v.caption)}</div>\n<div class="pic">${v.svg}</div>\n` +
    (parts ? `<details><summary>Parts and files</summary><ul class="parts">\n${parts}\n</ul></details>\n` : '') +
    '</section>'
  )
}

/** Fill template.html. One pass over the placeholders, so text that happens to contain `{{...}}` is never filled in again. */
export function pictureHtml(d: PageData): string {
  const heading = /^https?:\/\//i.test(d.url) ? `<a href="${esc(d.url)}">${esc(d.heading)}</a>` : esc(d.heading)
  const fill: Record<string, string> = {
    title: esc(d.heading),
    heading,
    meta: esc(d.meta),
    summary: esc(d.summary),
    views: d.views.length ? d.views.map(viewHtml).join('\n') : `<p class="none">No picture: ${esc(d.reason)}</p>`
  }
  return template.replace(/\{\{(\w+)\}\}/g, (all, key: string) => fill[key] ?? all)
}

/** A file name from free text: letters, digits and dashes only. */
export function fileSlug(text: string, max = 50): string {
  const slug = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug.slice(0, max).replace(/-+$/, '') || 'picture'
}

/** Draw the SVG on a canvas and return the PNG as base64. `scale` 2 gives a sharp image on a high-density screen. */
export async function svgToPngBase64(svg: string, width: number, height: number, scale = 2): Promise<string> {
  const img = new Image()
  // A data: URL, because the app's content policy allows img-src data: and not blob:.
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not create a canvas for the image')
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/png').split(',')[1]
}
