import { net, protocol, session } from 'electron'
import { promises as fs } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { isInside } from './paths'
import { rootForToken } from './windows'
import { injectFindScript } from './findScript'

// cdc://<workspace-token>/<relative/path> serves files read-only from one workspace folder.
// HTML previews run in an opaque-origin sandboxed iframe, so every request they make is cross-origin: allow it.

export function registerPrivilegedScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: 'cdc', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
    { scheme: 'cdc-trusted', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
    { scheme: 'ghimg', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }
  ])
}

const notFound = () => new Response('Not found', { status: 404 })

// A sandboxed frame has an opaque origin, but cdc's permissive CORS otherwise lets its scripts read the workspace.
// The response header (unlike a meta tag in the document) cannot be removed or weakened by preview content.
export const HTML_PREVIEW_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' data: blob:",
  "style-src 'unsafe-inline' data: blob:",
  'img-src data: blob:',
  'font-src data: blob:',
  'media-src data: blob:',
  "connect-src 'none'",
  "frame-src 'none'",
  "worker-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  'sandbox allow-scripts'
].join('; ')

export function registerProtocol(): void {
  // CSP does not cover self-navigation. Restrict subframe requests even when the development renderer has no CSP.
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
    if (details.resourceType !== 'subFrame') return callback({})
    const mainUrl = details.webContents?.mainFrame.url
    let appOrigin: string | undefined
    try {
      if (mainUrl) {
        const u = new URL(mainUrl)
        appOrigin = u.protocol === 'file:' ? 'file://' : u.origin
      }
    } catch {
      // Unknown or destroyed frame: fail closed.
    }
    const previewScheme = details.url.startsWith('cdc://') || details.url.startsWith('cdc-trusted://')
    callback({ cancel: !appOrigin || details.initiatorOrigin !== appOrigin || !previewScheme })
  })
  const serve = async (req: GlobalRequest): Promise<Response> => {
    const url = new URL(req.url)
    const trusted = url.protocol === 'cdc-trusted:'
    const root = rootForToken(url.hostname)
    if (!root) return notFound()
    let rel: string
    try {
      rel = decodeURIComponent(url.pathname).replace(/^\/+/, '')
    } catch {
      return notFound()
    }
    if (!rel || rel.split(/[\\/]/).includes('.git')) return new Response('Forbidden', { status: 403 })

    let real: string
    let realRoot: string
    try {
      real = await fs.realpath(resolve(root, rel))
      realRoot = await fs.realpath(root)
    } catch {
      return notFound()
    }
    if (!isInside(realRoot, real)) return new Response('Forbidden', { status: 403 })
    const stat = await fs.stat(real).catch(() => null)
    if (!stat?.isFile()) return notFound()

    if (/.html?$/i.test(real)) {
      // Add the in-page search hook; Content-Length would be wrong after injecting, so build fresh headers.
      const html = injectFindScript(await fs.readFile(real, 'utf8'))
      const headers = new Headers({
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': trusted ? 'sandbox allow-scripts' : HTML_PREVIEW_CSP,
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store'
      })
      if (!trusted) {
        // CSP alone does not cover WebRTC. Chromium's connection allowlist also restricts non-Fetch transports.
        headers.set('Connection-Allowlist', '()')
        headers.set('X-DNS-Prefetch-Control', 'off')
      }
      return new Response(html, { headers })
    }

    const res = await net.fetch(pathToFileURL(real).toString())
    const headers = new Headers(res.headers)
    headers.set('Access-Control-Allow-Origin', '*')
    headers.set('Cache-Control', 'no-store')
    return new Response(res.body, { status: res.status, headers })
  }
  protocol.handle('cdc', serve)
  protocol.handle('cdc-trusted', serve)
}
