import { beforeEach, describe, expect, it, vi } from 'vitest'
import { gh } from './cli'
import { acquireWorkspaceLock, checkoutPrInVsCode } from './prCheckout'
import { openInVsCode } from './vscode'

vi.mock('./cli', async (original) => ({ ...(await original<typeof import('./cli')>()), gh: vi.fn() }))
vi.mock('./vscode', () => ({ openInVsCode: vi.fn() }))

const checkout = vi.mocked(gh)
const open = vi.mocked(openInVsCode)

beforeEach(() => {
  checkout.mockReset().mockResolvedValue({ stdout: '', stderr: '' })
  open.mockReset().mockResolvedValue()
})

describe('checkoutPrInVsCode', () => {
  it('checks out the PR without force before opening the workspace', async () => {
    await checkoutPrInVsCode('workspace', 42)
    expect(checkout).toHaveBeenCalledWith('workspace', ['pr', 'checkout', '42'], { timeoutMs: 120_000 })
    expect(open).toHaveBeenCalledWith('workspace')
    expect(checkout.mock.invocationCallOrder[0]).toBeLessThan(open.mock.invocationCallOrder[0])
  })

  it('rejects invalid PR numbers and never runs a command', async () => {
    await expect(checkoutPrInVsCode('workspace', -1)).rejects.toThrow(/Invalid PR number/)
    expect(checkout).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
  })

  it('reports checkout failures without opening the editor', async () => {
    checkout.mockRejectedValueOnce(new Error('local changes conflict'))
    await expect(checkoutPrInVsCode('workspace', 42)).rejects.toThrow(/Could not check out PR #42[\s\S]*local changes conflict/)
    expect(open).not.toHaveBeenCalled()
  })

  it('reports that checkout succeeded if opening the editor fails', async () => {
    open.mockRejectedValueOnce(new Error('not installed'))
    await expect(checkoutPrInVsCode('workspace', 42)).rejects.toThrow(/was checked out[\s\S]*not installed/)
  })

  it('prevents concurrent checkouts in the same workspace and releases the lock', async () => {
    let finish!: () => void
    checkout.mockImplementationOnce(() => new Promise((resolve) => { finish = () => resolve({ stdout: '', stderr: '' }) }))
    const first = checkoutPrInVsCode('workspace', 42)
    await expect(checkoutPrInVsCode('workspace', 43)).rejects.toThrow(/still running/)
    finish()
    await first
    await expect(checkoutPrInVsCode('workspace', 43)).resolves.toBeUndefined()
  })

  it('holds the workspace lock until VS Code has been launched', async () => {
    let finish!: () => void
    open.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const first = checkoutPrInVsCode('workspace', 42)
    await vi.waitFor(() => expect(open).toHaveBeenCalled())
    await expect(checkoutPrInVsCode('workspace', 43)).rejects.toThrow(/still running/)
    finish()
    await first
  })

  it('uses a filesystem lock that another app process cannot acquire for the same workspace', () => {
    const release = acquireWorkspaceLock('workspace')
    try {
      expect(() => acquireWorkspaceLock('workspace')).toThrow(/still running/)
    } finally {
      release()
    }
    expect(() => acquireWorkspaceLock('workspace')()).not.toThrow()
  })
})
