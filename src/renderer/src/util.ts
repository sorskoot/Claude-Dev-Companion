export function timeAgo(iso: string): string {
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return ''
  const s = Math.max(0, (Date.now() - t) / 1000)
  const units: [number, string][] = [
    [60, 's'],
    [60, 'm'],
    [24, 'h'],
    [30, 'd'],
    [12, 'mo']
  ]
  let v = s
  for (const [div, label] of units) {
    if (v < div) return `${Math.floor(v)}${label} ago`
    v /= div
  }
  return `${Math.floor(v)}y ago`
}

export function fullDate(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString()
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

export function fileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

export function dirName(path: string): string {
  const i = path.lastIndexOf('/')
  return i < 0 ? '' : path.slice(0, i)
}

/** Resolve a relative link against the folder of the file that contains it. Returns null when it escapes the root. */
export function resolveRelative(fromFile: string, href: string): string | null {
  const parts = dirName(fromFile) ? dirName(fromFile).split('/') : []
  for (const seg of href.split('/')) {
    if (seg === '' || seg === '.') continue
    if (seg === '..') {
      if (!parts.length) return null
      parts.pop()
    } else parts.push(seg)
  }
  return parts.join('/')
}
