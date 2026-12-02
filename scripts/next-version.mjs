// Prints the version of the next release, or nothing when there is nothing to release.
// Git tags (vX.Y.Z) are the source of truth; the version in package.json is not used.
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const TAG = /^v(\d+)\.(\d+)\.(\d+)$/
const FEATURE = /^feat(\([^)]*\))?!?:/

/** The highest vX.Y.Z tag, or undefined. Other tags are ignored. */
export function latestTag(tags) {
  const parts = (tag) => tag.match(TAG).slice(1).map(Number)
  return tags
    .filter((tag) => TAG.test(tag))
    .sort((a, b) => {
      const [x, y] = [parts(a), parts(b)]
      return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
    })
    .at(-1)
}

/** A feat: commit gives a minor release, anything else a patch. Major is only changed by tagging by hand. */
export function nextVersion(tag, subjects) {
  if (subjects.length === 0) return undefined
  const [major, minor, patch] = tag ? tag.match(TAG).slice(1).map(Number) : [0, 0, 0]
  return subjects.some((s) => FEATURE.test(s)) ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`
}

function main() {
  const lines = (...args) => execFileSync('git', args, { encoding: 'utf8' }).split('\n').filter(Boolean)
  const tag = latestTag(lines('tag', '--list'))
  const version = nextVersion(tag, lines('log', '--format=%s', tag ? `${tag}..HEAD` : 'HEAD'))
  if (version) console.log(version)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
