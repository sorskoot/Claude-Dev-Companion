import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ net: {}, protocol: {} }))

const { contentsApiUrl, mimeFor, signedImageFromHtml } = await import('./ghImage')
const { ghImageUrl, isGithubImageUrl, repoFromUrl } = await import('../shared/ghImage')

describe('GitHub image proxy', () => {
  it('maps blob ?raw=true URLs to the contents API', () => {
    expect(
      contentsApiUrl('https://github.com/acme/shop/blob/9e18740/docs/architecture/overview%20diagram.png?raw=true')
    ).toEqual({
      api: 'https://api.github.com/repos/acme/shop/contents/docs/architecture/overview%20diagram.png?ref=9e18740',
      path: 'docs/architecture/overview diagram.png'
    })
  })

  it('maps raw.githubusercontent.com and /raw/ URLs', () => {
    expect(contentsApiUrl('https://raw.githubusercontent.com/o/r/main/a/b.svg')?.api).toBe(
      'https://api.github.com/repos/o/r/contents/a/b.svg?ref=main'
    )
    expect(contentsApiUrl('https://github.com/o/r/raw/main/x.gif')?.path).toBe('x.gif')
  })

  it('leaves user-attachments URLs to a plain authenticated fetch', () => {
    expect(contentsApiUrl('https://github.com/user-attachments/assets/1234-abcd')).toBeNull()
  })

  it('only proxies https GitHub hosts', () => {
    expect(isGithubImageUrl('https://github.com/o/r/blob/main/a.png')).toBe(true)
    expect(isGithubImageUrl('https://private-user-images.githubusercontent.com/1/x.png')).toBe(true)
    expect(isGithubImageUrl('https://evilgithub.com/a.png')).toBe(false)
    expect(isGithubImageUrl('http://github.com/a.png')).toBe(false)
    expect(isGithubImageUrl('docs/a.png')).toBe(false)
  })

  it('builds ghimg URLs and picks a MIME type from the path', () => {
    expect(ghImageUrl('https://github.com/a?b=c')).toBe('ghimg://img/?u=https%3A%2F%2Fgithub.com%2Fa%3Fb%3Dc')
    expect(mimeFor('docs/x.SVG')).toBe('image/svg+xml')
    expect(mimeFor('docs/x')).toBeNull()
  })

  it('passes the repo along for user-attachments signing', () => {
    expect(repoFromUrl('https://github.com/acme/shop/pull/46')).toBe('acme/shop')
    expect(repoFromUrl('https://example.com/a/b')).toBeUndefined()
    expect(ghImageUrl('https://github.com/x', 'o/r')).toBe('ghimg://img/?u=https%3A%2F%2Fgithub.com%2Fx&r=o%2Fr')
  })

  it('pulls the signed image link out of rendered markdown', () => {
    const html =
      '<p><a href="https://private-user-images.githubusercontent.com/1/2-abc.png?jwt=x.y&amp;z=1"><img src="https://private-user-images.githubusercontent.com/1/2-abc.png?jwt=x.y&amp;z=1"></a></p>'
    expect(signedImageFromHtml(html)).toBe('https://private-user-images.githubusercontent.com/1/2-abc.png?jwt=x.y&z=1')
    expect(signedImageFromHtml('<p>nothing</p>')).toBeNull()
  })
})
