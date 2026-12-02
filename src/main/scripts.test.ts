import { describe, expect, it } from 'vitest'
import { detectManager, isSafeScriptName, parseScripts, scriptCommand } from './scripts'

describe('parseScripts', () => {
  it('lists scripts in file order', () => {
    const r = parseScripts('{"scripts":{"dev":"vite","build":"vite build","test:unit":"vitest"}}')
    expect(r.scripts.map((s) => s.name)).toEqual(['dev', 'build', 'test:unit'])
    expect(r.scripts[0]).toEqual({ name: 'dev', command: 'vite' })
  })

  it('skips names that are unsafe to pass on and values that are not text', () => {
    const r = parseScripts('{"scripts":{"ok":"a","a b":"x","x&calc":"x","-rf":"x","num":5}}')
    expect(r.scripts.map((s) => s.name)).toEqual(['ok'])
  })

  it('copes with damaged or unusual files', () => {
    expect(parseScripts('not json').scripts).toEqual([])
    expect(parseScripts('null').scripts).toEqual([])
    expect(parseScripts('{"scripts":[1]}').scripts).toEqual([])
    expect(parseScripts('{}').scripts).toEqual([])
  })

  it('reports the packageManager field', () => {
    expect(parseScripts('{"packageManager":"pnpm@9.1.0"}').packageManager).toBe('pnpm@9.1.0')
  })
})

describe('detectManager', () => {
  it('prefers the packageManager field', () => {
    expect(detectManager('yarn@4.0.0', ['package-lock.json'])).toBe('yarn')
  })
  it('falls back to the lock file, then npm', () => {
    expect(detectManager(undefined, ['pnpm-lock.yaml'])).toBe('pnpm')
    expect(detectManager(undefined, ['yarn.lock'])).toBe('yarn')
    expect(detectManager(undefined, ['bun.lockb'])).toBe('bun')
    expect(detectManager(undefined, ['package-lock.json'])).toBe('npm')
    expect(detectManager('weird@1', [])).toBe('npm')
  })
})

describe('scriptCommand', () => {
  it('runs the script by name', () => {
    expect(scriptCommand('pnpm', 'dev')).toEqual({ cmd: 'pnpm', args: ['run', 'dev'] })
  })
})

describe('isSafeScriptName', () => {
  it('accepts usual names and rejects shell characters', () => {
    expect(isSafeScriptName('build:prod')).toBe(true)
    expect(isSafeScriptName('lint.fix')).toBe(true)
    expect(isSafeScriptName('a;b')).toBe(false)
    expect(isSafeScriptName('')).toBe(false)
  })
})
