import { net, protocol } from 'electron'
import { homedir } from 'node:os'
import { gh } from './cli'
import { GH_IMAGE_SCHEME, isGithubImageUrl } from '../shared/ghImage'

// Serves ghimg://img/?u=<GitHub image URL> by fetching the image with the gh token (see shared/ghImage.ts).

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  avif: 'image/avif'
}

export function mimeFor(path: string): string | null {
  const ext = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase()
  return ext ? (MIME[ext] ?? null) : null
}

/**
 * Maps a repo-file URL to the contents API (which accepts a token) and returns null for anything else.
 * blob/raw URLs put the ref and path in one segment; assume the ref has no slash (a commit sha or simple branch).
 */
export function contentsApiUrl(src: string): { api: string; path: string } | null {
  const u = new URL(src)
  let m: RegExpExecArray | null = null
  if (u.hostname === 'github.com') m = /^\/([^/]+)\/([^/]+)\/(?:blob|raw)\/([^/]+)\/(.+)$/.exec(u.pathname)
  else if (u.hostname === 'raw.githubusercontent.com') m = /^\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/.exec(u.pathname)
  if (!m) return null
  const [, owner, repo, ref, path] = m
  return {
    api: `https://api.github.com/repos/${owner}/${repo}/contents/${path}?ref=${encodeURIComponent(decodeURIComponent(ref))}`,
    path: decodeURIComponent(path)
  }
}

let tokenPromise: Promise<string | null> | null = null

function ghToken(): Promise<string | null> {
  tokenPromise ??= gh(homedir(), ['auth', 'token', '--hostname', 'github.com'])
    .then(({ stdout }) => stdout.trim() || null)
    .catch(() => null)
  return tokenPromise
}

/** Extracts the signed private-user-images URL GitHub renders for an attachment, or null. */
export function signedImageFromHtml(html: string): string | null {
  const m = /(?:src|href)="(https:\/\/private-user-images\.githubusercontent\.com\/[^"]+)"/.exec(html)
  return m ? m[1].replace(/&amp;/g, '&') : null
}

async function signAttachment(src: string, repo: string, auth: Record<string, string>): Promise<string | null> {
  const res = await net.fetch('https://api.github.com/markdown', {
    method: 'POST',
    headers: { ...auth, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    body: JSON.stringify({ text: `![](${src})`, mode: 'gfm', context: repo })
  })
  if (res.status === 401) tokenPromise = null
  return res.ok ? signedImageFromHtml(await res.text()) : null
}

async function fetchImage(src: string, repo: string | null): Promise<Response> {
  const token = await ghToken()
  const auth: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {}
  const contents = contentsApiUrl(src)
  if (contents) {
    const res = await net.fetch(contents.api, {
      headers: { ...auth, Accept: 'application/vnd.github.raw', 'X-GitHub-Api-Version': '2022-11-28' }
    })
    if (res.status === 401) tokenPromise = null
    if (!res.ok) return new Response('Not found', { status: res.status })
    const type = mimeFor(contents.path) ?? res.headers.get('Content-Type') ?? 'application/octet-stream'
    return new Response(res.body, { headers: { 'Content-Type': type, 'Cache-Control': 'max-age=3600' } })
  }
  // user-attachments: GitHub does not accept a token for these, only its signed (5-minute) private-user-images
  // links. Rendering the image through the markdown API with the repo as context yields a fresh signed link.
  const signed = repo && token && /^https:\/\/github\.com\/user-attachments\//.test(src) ? await signAttachment(src, repo, auth) : null
  const res = await net.fetch(signed ?? src, { headers: signed ? {} : auth })
  if (res.status === 401) tokenPromise = null
  return new Response(res.body, {
    status: res.status,
    headers: { 'Content-Type': res.headers.get('Content-Type') ?? 'application/octet-stream', 'Cache-Control': 'max-age=3600' }
  })
}

export function registerGhImageProtocol(): void {
  protocol.handle(GH_IMAGE_SCHEME, async (req) => {
    const params = new URL(req.url).searchParams
    const src = params.get('u') ?? ''
    const r = params.get('r')
    const repo = r && /^[\w.-]+\/[\w.-]+$/.test(r) ? r : null
    // Never send the token anywhere but GitHub.
    if (!isGithubImageUrl(src)) return new Response('Forbidden', { status: 403 })
    try {
      return await fetchImage(src, repo)
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
}
