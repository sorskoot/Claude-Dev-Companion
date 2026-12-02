import { describe, expect, it } from 'vitest'
import { claudeCommand, claudeEnv, resolveCommand, shellCommand } from './command'

describe('claudeEnv', () => {
  it('drops session-scoped variables only when started from inside a Claude session', () => {
    const inside = claudeEnv({
      PATH: 'x',
      CLAUDECODE: '1',
      CLAUDE_CODE_SESSION_ID: 'abc',
      CLAUDE_CODE_CHILD_SESSION: '1',
      ELECTRON_RUN_AS_NODE: '1',
      ANTHROPIC_BASE_URL: 'http://proxy'
    })
    expect(inside).toEqual({ PATH: 'x', ANTHROPIC_BASE_URL: 'http://proxy' })
  })

  it("keeps the user's own CLAUDE_CODE_* settings in a normal start", () => {
    const env = claudeEnv({ PATH: 'x', CLAUDE_CODE_USE_BEDROCK: '1' })
    expect(env.CLAUDE_CODE_USE_BEDROCK).toBe('1')
  })
})

describe('resolveCommand', () => {
  it.runIf(process.platform === 'win32')('finds cmd.exe on PATH and refuses unknown commands', () => {
    const r = resolveCommand('cmd', ['/c', 'echo'], process.env)
    expect(r.file.toLowerCase()).toMatch(/cmd\.exe$/)
    expect(r.args).toEqual(['/c', 'echo'])
    expect(() => resolveCommand('definitely-not-a-real-command', [], process.env)).toThrow(/not found/)
  })
})

describe('claudeCommand', () => {
  it('starts Claude on Sonnet by default', () => {
    expect(claudeCommand(undefined)).toEqual({ cmd: 'claude', args: ['--model', 'sonnet'] })
    expect(claudeCommand('  ')).toEqual({ cmd: 'claude', args: ['--model', 'sonnet'] })
  })
  it('uses an override as is', () => {
    expect(claudeCommand('node fake.js --x')).toEqual({ cmd: 'node', args: ['fake.js', '--x'] })
    // the app's skills folder is added to default sessions only
    expect(claudeCommand(undefined, 'C:\\app')).toEqual({ cmd: 'claude', args: ['--model', 'sonnet', '--add-dir', 'C:\\app'] })
    expect(claudeCommand('node fake.js', 'C:\\app')).toEqual({ cmd: 'node', args: ['fake.js'] })
  })
})

describe('shellCommand', () => {
  it('hands the whole line to cmd.exe on Windows', () => {
    expect(shellCommand('aspire run --project "My App"', 'win32')).toEqual({ file: 'cmd.exe', args: '/d /s /c "aspire run --project "My App""' })
  })
  it('hands it to a POSIX shell elsewhere', () => {
    expect(shellCommand('a && b', 'linux').args).toEqual(['-c', 'a && b'])
  })
})
