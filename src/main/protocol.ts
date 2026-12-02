import { net, protocol } from 'electron'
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
    { scheme: 'ghimg', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }
  ])
}

const notFound = () => new Response('Not found', { status: 404 })

export function registerProtocol(): void {
  protocol.handle('cdc', async (req) => {
    const url = new URL(req.url)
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
      return new Response(html, {
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' }
      })
    }

    const res = await net.fetch(pathToFileURL(real).toString())
    const headers = new Headers(res.headers)
    headers.set('Access-Control-Allow-Origin', '*')
    headers.set('Cache-Control', 'no-store')
    return new Response(res.body, { status: res.status, headers })
  })
}
