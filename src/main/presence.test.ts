import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { otherOpenPaths, publishOpen } from './presence'

describe('folders open in other processes of the app', () => {
  it('reports those of running processes, not its own, and removes files of ended ones', async () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'cdc-presence-')), 'open-windows')
    expect(await otherOpenPaths(dir, 1)).toEqual([])
    publishOpen(dir, 1, ['C:\\own'])
    publishOpen(dir, 2, ['C:\\running'])
    publishOpen(dir, 3, ['C:\\ended'])
    expect(await otherOpenPaths(dir, 1, (pid) => pid === 2)).toEqual(['C:\\running'])
    expect(readdirSync(dir).sort()).toEqual(['1.json', '2.json'])
    publishOpen(dir, 2, [])
    expect(await otherOpenPaths(dir, 1, () => true)).toEqual([])
  })

  it('fails on an unreadable file and names it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cdc-presence-'))
    writeFileSync(join(dir, '2.json'), '["C:\\\\half')
    await expect(otherOpenPaths(dir, 1, () => true)).rejects.toThrow('2.json')
  })

  it('skips a file that disappears while it is being read', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cdc-presence-'))
    publishOpen(dir, 2, ['C:\\closing'])
    const closing = (): boolean => {
      rmSync(join(dir, '2.json'))
      return true
    }
    expect(await otherOpenPaths(dir, 1, closing)).toEqual([])
  })

  it('knows that this test process is running', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cdc-presence-'))
    publishOpen(dir, process.pid, ['C:\\here'])
    expect(await otherOpenPaths(dir, 0)).toEqual(['C:\\here'])
  })
})
