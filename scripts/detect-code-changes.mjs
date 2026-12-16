import { appendFileSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const isDocumentation = path => typeof path === 'string' && path.length > 0 &&
  (/\.md$/.test(path) || path.startsWith('docs/') || path === 'LICENSE')

export const canFetchFiles = count => Number.isSafeInteger(count) && count > 0 && count < 3000

export function needsCodeChecks(before, pages, after, head, base) {
  const count = before?.changed_files
  if (!canFetchFiles(count) ||
      after?.changed_files !== count || !head || !base ||
      before?.head?.sha !== head || after?.head?.sha !== head ||
      before?.base?.sha !== base || after?.base?.sha !== base ||
      !Array.isArray(pages) || !pages.every(Array.isArray)) return true

  const files = pages.flat()
  if (files.length !== count) return true
  const statuses = new Set(['added', 'removed', 'modified', 'renamed', 'copied', 'changed', 'unchanged'])
  return files.some(file => !file || !statuses.has(file.status) ||
    !isDocumentation(file.filename) ||
    (file.status === 'renamed' && !isDocumentation(file.previous_filename)) ||
    (file.previous_filename != null && !isDocumentation(file.previous_filename)))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--can-fetch') {
    const before = JSON.parse(readFileSync(process.argv[3], 'utf8'))
    console.log(canFetchFiles(before?.changed_files))
  } else {
    const [before, pages, after] = process.argv.slice(2).map(path => JSON.parse(readFileSync(path, 'utf8')))
    const code = needsCodeChecks(before, pages, after, process.env.PR_HEAD, process.env.PR_BASE)
    appendFileSync(process.env.GITHUB_OUTPUT, `code=${code}\n`)
    console.log(code ? 'Running code checks (code or uncertain file list).' : 'Docs-only change: skipping typecheck, tests and build.')
  }
}
