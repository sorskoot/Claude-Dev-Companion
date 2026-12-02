import { describe, expect, it } from 'vitest'
import { FIND_SCRIPT, injectFindScript } from './findScript'

describe('injectFindScript', () => {
  it('inserts before </body>', () => {
    const out = injectFindScript('<html><body><p>x</p></BODY></html>')
    expect(out.indexOf(FIND_SCRIPT)).toBe(out.indexOf('</BODY>') - FIND_SCRIPT.length)
  })
  it('appends when there is no body', () => {
    expect(injectFindScript('<p>x</p>').endsWith(FIND_SCRIPT)).toBe(true)
  })
  it('is valid JavaScript', () => {
    const js = FIND_SCRIPT.replace(/^<script>/, '').replace(/<\/script>$/, '')
    expect(() => new Function(js)).not.toThrow()
  })
})
