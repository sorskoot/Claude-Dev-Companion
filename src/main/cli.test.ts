import { describe, expect, it } from 'vitest'
import { run } from './cli'

describe('run', () => {
  it('passes input on stdin unchanged', async () => {
    const text = `"quotes" $(x) & @file\n${'y'.repeat(70_000)}`
    // `git stripspace` echoes stdin (it only tidies blank lines and trailing spaces, and ends with a newline).
    const { stdout } = await run('git', ['stripspace'], { input: text })
    expect(stdout).toBe(`${text}\n`)
  })
})
