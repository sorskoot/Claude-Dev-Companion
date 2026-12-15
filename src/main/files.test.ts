import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileToReveal } from './files'

describe('fileToReveal', () => {
  let root: string
  beforeEach(async () => {
    root = await fs.mkdtemp(join(tmpdir(), 'cdc-reveal-'))
    await fs.mkdir(join(root, 'nested'))
    await fs.writeFile(join(root, 'nested', 'file.md'), 'test')
  })
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true })
  })

  it('resolves an existing workspace file', async () => {
    await expect(fileToReveal(root, 'nested/file.md')).resolves.toBe(join(root, 'nested', 'file.md'))
  })

  it('rejects missing files, directories and paths outside the workspace', async () => {
    await expect(fileToReveal(root, 'deleted.md')).rejects.toThrow('not available on disk')
    await expect(fileToReveal(root, 'nested')).rejects.toThrow('Not a file')
    await expect(fileToReveal(root, '../outside.md')).rejects.toThrow('outside the workspace')
  })

  it('rejects a file reached through a symlink outside the workspace', async () => {
    const outside = await fs.mkdtemp(join(tmpdir(), 'cdc-reveal-outside-'))
    try {
      await fs.writeFile(join(outside, 'file.md'), 'test')
      await fs.symlink(outside, join(root, 'link'), 'junction')
      await expect(fileToReveal(root, 'link/file.md')).rejects.toThrow('outside the workspace')
    } finally {
      await fs.rm(outside, { recursive: true, force: true })
    }
  })
})
