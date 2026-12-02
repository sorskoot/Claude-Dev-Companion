import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { addCommand, cleanCommand, listCommands, MAX_PER_WORKSPACE, removeCommand } from './commands'

let dir: string
let file: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cdc-commands-'))
  file = join(dir, 'sub', 'commands.json')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('cleanCommand', () => {
  it('trims, and uses the command as the name when none is given', () => {
    expect(cleanCommand('  ', '  aspire run ')).toEqual({ name: 'aspire run', command: 'aspire run' })
    expect(cleanCommand('Aspire', 'aspire run')).toEqual({ name: 'Aspire', command: 'aspire run' })
  })
  it('rejects an empty command and anything with a line break', () => {
    expect(() => cleanCommand('x', '   ')).toThrow()
    expect(() => cleanCommand('x', 'a\nb')).toThrow(/single line/)
    expect(() => cleanCommand('a\nb', 'x')).toThrow(/single line/)
    expect(() => cleanCommand('x', 5)).toThrow()
  })
  it('cuts a very long name', () => {
    expect(cleanCommand('n'.repeat(200), 'x').name.length).toBe(80)
  })
})

describe('saved commands', () => {
  it('is empty until something is saved, and the folder is created on the first save', async () => {
    expect(await listCommands(file, dir)).toEqual([])
    const list = await addCommand(file, dir, 'Aspire', 'aspire run')
    expect(list).toHaveLength(1)
    expect(await listCommands(file, dir)).toEqual(list)
  })

  it('keeps workspaces apart, whatever the case or slashes of the path', async () => {
    await addCommand(file, 'C:\\Dev\\App', 'a', 'one')
    await addCommand(file, 'C:\\dev\\other', 'b', 'two')
    expect((await listCommands(file, 'c:/dev/app')).map((c) => c.command)).toEqual(['one'])
    expect((await listCommands(file, 'C:\\dev\\other')).map((c) => c.command)).toEqual(['two'])
  })

  it('removes by id and leaves the others', async () => {
    await addCommand(file, dir, 'a', 'one')
    const list = await addCommand(file, dir, 'b', 'two')
    const after = await removeCommand(file, dir, list[0].id)
    expect(after.map((c) => c.command)).toEqual(['two'])
    expect(await removeCommand(file, dir, 'nope')).toHaveLength(1)
  })

  it('stops at the limit', async () => {
    for (let i = 0; i < MAX_PER_WORKSPACE; i++) await addCommand(file, dir, '', `cmd ${i}`)
    await expect(addCommand(file, dir, '', 'one more')).rejects.toThrow(/At most/)
  })
})
