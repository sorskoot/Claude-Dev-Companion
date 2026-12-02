// The "shape" of a pull request, worked out from the file list alone (no diff, no Claude):
// what kind of files changed, and in which folders. Pure, used by the change map and by the picture pre-check.

export type FileKind = 'source' | 'test' | 'docs' | 'config' | 'asset' | 'generated'

export const FILE_KINDS: readonly FileKind[] = ['source', 'test', 'docs', 'config', 'asset', 'generated']

export const KIND_LABEL: Record<FileKind, string> = {
  source: 'Source',
  test: 'Tests',
  docs: 'Docs',
  config: 'Config',
  asset: 'Assets',
  generated: 'Generated'
}

/** Files whose diff tells a reviewer nothing (lock files, build output, minified files, snapshots). */
export const GENERATED =
  /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|packages\.lock\.json|Cargo\.lock|go\.sum|composer\.lock)$|\.(min\.js|min\.css|map|snap)$|(^|\/)(dist|out|node_modules)\//i

const TEST =
  /(^|\/)(tests?|__tests__|specs?|e2e)\/|[^/]\.tests?\/|\.(test|spec)\.[a-z0-9]+$|tests?\.(cs|fs|vb|java|kt)$|_test\.(go|py|rb)$|(^|\/)test_[^/]+\.py$/i
const DOCS = /\.(md|mdx|markdown|txt|rst|adoc)$|(^|\/)docs?\/|(^|\/)(license|licence|changelog|authors|notice)$/i
const ASSET = /\.(png|jpe?g|gif|svg|ico|webp|bmp|avif|woff2?|ttf|otf|eot|mp3|mp4|webm|wav|pdf)$/i
const CONFIG =
  /(^|\/)\.[^/]+$|(^|\/)\.(github|vscode|husky|config|devcontainer)\/|\.(ya?ml|toml|ini|json|jsonc|json5|props|targets|csproj|fsproj|vbproj|sln|slnx|config|editorconfig|bicep|tf|tfvars)$|(^|\/)(dockerfile|makefile)[^/]*$|\.config\.[cm]?[jt]s$/i

export function fileKind(path: string): FileKind {
  const p = path.replace(/\\/g, '/')
  if (GENERATED.test(p)) return 'generated'
  if (TEST.test(p)) return 'test'
  if (DOCS.test(p)) return 'docs'
  if (ASSET.test(p)) return 'asset'
  if (CONFIG.test(p)) return 'config'
  return 'source'
}

export interface ShapeFile {
  path: string
  additions: number
  deletions: number
}

export interface KindTotal {
  kind: FileKind
  files: number
  /** Added plus deleted lines. */
  lines: number
  /** Share of the bar, 0 to 1. A file without line counts (binary, pure rename) still counts as one line. */
  share: number
}

export interface AreaTotal {
  /** Folder path, '' for the repository root. */
  path: string
  files: number
  additions: number
  deletions: number
  share: number
  /** The kind with the most changed lines in this folder. */
  kind: FileKind
}

/** What the change is as a whole. Generated files do not count, unless there is nothing else. */
export type ShapeVerdict = 'code' | 'docs-only' | 'tests-only' | 'config-only' | 'assets-only' | 'generated-only' | 'empty'

export interface PrShape {
  files: number
  lines: number
  kinds: KindTotal[]
  areas: AreaTotal[]
  verdict: ShapeVerdict
}

/** More folders than this are merged into their parents, deepest first. */
export const MAX_AREAS = 8

const weight = (f: ShapeFile): number => Math.max(1, f.additions + f.deletions)
const depth = (dir: string): number => (dir ? dir.split('/').length : 0)
const parent = (dir: string): string => dir.split('/').slice(0, -1).join('/')

function dirOf(path: string): string {
  const p = path.replace(/\\/g, '/')
  const i = p.lastIndexOf('/')
  return i < 0 ? '' : p.slice(0, i)
}

/** One folder per file, merged upwards until at most `max` are left: the deepest folders that still group the change. */
export function areasOf(files: ShapeFile[], max = MAX_AREAS): Map<string, ShapeFile[]> {
  let groups = new Map<string, ShapeFile[]>()
  for (const f of files) {
    const d = dirOf(f.path)
    groups.set(d, [...(groups.get(d) ?? []), f])
  }
  while (groups.size > max) {
    const deepest = Math.max(...[...groups.keys()].map(depth))
    if (deepest === 0) break
    const next = new Map<string, ShapeFile[]>()
    for (const [dir, list] of groups) {
      const to = depth(dir) === deepest ? parent(dir) : dir
      next.set(to, [...(next.get(to) ?? []), ...list])
    }
    groups = next
  }
  return groups
}

export function prShape(files: ShapeFile[]): PrShape {
  const total = files.reduce((n, f) => n + weight(f), 0)
  const kinds: KindTotal[] = []
  for (const kind of FILE_KINDS) {
    const own = files.filter((f) => fileKind(f.path) === kind)
    if (!own.length) continue
    kinds.push({
      kind,
      files: own.length,
      lines: own.reduce((n, f) => n + f.additions + f.deletions, 0),
      share: own.reduce((n, f) => n + weight(f), 0) / total
    })
  }

  const areas: AreaTotal[] = [...areasOf(files)].map(([path, list]) => {
    const perKind = new Map<FileKind, number>()
    for (const f of list) perKind.set(fileKind(f.path), (perKind.get(fileKind(f.path)) ?? 0) + weight(f))
    return {
      path,
      files: list.length,
      additions: list.reduce((n, f) => n + f.additions, 0),
      deletions: list.reduce((n, f) => n + f.deletions, 0),
      share: list.reduce((n, f) => n + weight(f), 0) / total,
      kind: [...perKind].sort((a, b) => b[1] - a[1])[0][0]
    }
  })
  areas.sort((a, b) => b.share - a.share || a.path.localeCompare(b.path))

  return {
    files: files.length,
    lines: files.reduce((n, f) => n + f.additions + f.deletions, 0),
    kinds,
    areas,
    verdict: verdictOf(kinds)
  }
}

function verdictOf(kinds: KindTotal[]): ShapeVerdict {
  if (!kinds.length) return 'empty'
  const real = kinds.filter((k) => k.kind !== 'generated').map((k) => k.kind)
  if (!real.length) return 'generated-only'
  if (real.length > 1) return 'code'
  const only: Partial<Record<FileKind, ShapeVerdict>> = { docs: 'docs-only', test: 'tests-only', config: 'config-only', asset: 'assets-only' }
  return only[real[0]] ?? 'code'
}

/**
 * Why a diagram of this PR would not help, or null when it may. Tests-only and config-only PRs can still have a
 * useful picture (a changed pipeline, a new test flow), so only documents, assets and generated files stop here.
 */
export function nothingToDraw(shape: PrShape): string | null {
  const n = `${shape.files} file${shape.files === 1 ? '' : 's'}`
  switch (shape.verdict) {
    case 'empty':
      return 'This PR has no changed files.'
    case 'docs-only':
      return `Documentation only (${n}): no behaviour changes to draw.`
    case 'assets-only':
      return `Images or other assets only (${n}): nothing to draw.`
    case 'generated-only':
      return `Generated or lock files only (${n}): nothing to draw.`
    default:
      return null
  }
}
