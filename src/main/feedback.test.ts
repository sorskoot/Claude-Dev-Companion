import { describe, expect, it } from 'vitest'
import { issueBody } from './feedback'

describe('issueBody', () => {
  it('puts the description first and the build info after it', () => {
    expect(issueBody('  It crashes  ', '1.2.3', 'Windows 11')).toBe('It crashes\n\n---\n_Filed from Claude Dev Companion 1.2.3 on Windows 11_')
  })
  it('works without a description', () => {
    expect(issueBody('', '1', 'Windows')).toBe('---\n_Filed from Claude Dev Companion 1 on Windows_')
  })
})
