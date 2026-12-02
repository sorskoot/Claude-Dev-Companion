// Images in PR text that point at a private GitHub repo only load with the user's GitHub session, which the app does
// not have. The renderer rewrites them to ghimg://img/?u=<original>; the main process fetches them with the gh token.

export const GH_IMAGE_SCHEME = 'ghimg'

const GITHUB_HOSTS = new Set(['github.com', 'raw.githubusercontent.com', 'api.github.com'])

/** True for https image URLs on GitHub that may need the user's credentials to load. */
export function isGithubImageUrl(src: string): boolean {
  let u: URL
  try {
    u = new URL(src)
  } catch {
    return false
  }
  return u.protocol === 'https:' && (GITHUB_HOSTS.has(u.hostname) || u.hostname.endsWith('.githubusercontent.com'))
}

/** `repo` (owner/name) lets the main process sign user-attachments images for a private repo. */
export function ghImageUrl(src: string, repo?: string): string {
  const r = repo ? `&r=${encodeURIComponent(repo)}` : ''
  return `${GH_IMAGE_SCHEME}://img/?u=${encodeURIComponent(src)}${r}`
}

/** owner/name from a GitHub PR or repo URL. */
export function repoFromUrl(url: string): string | undefined {
  return /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)/.exec(url)?.[1]
}
