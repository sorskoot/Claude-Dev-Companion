import { gh } from './cli'
import { assertNumber } from './gh'
import { openInVsCode } from './vscode'

const busy = new Set<string>()

export async function checkoutPrInVsCode(cwd: string, number: number): Promise<void> {
  assertNumber(number)
  if (busy.has(cwd)) throw new Error('Another pull request checkout is still running in this workspace.')
  busy.add(cwd)
  try {
    try {
      await gh(cwd, ['pr', 'checkout', String(number)], { timeoutMs: 120_000 })
    } catch (e) {
      throw new Error(`Could not check out PR #${number}. Check the current branch before retrying.\n${e instanceof Error ? e.message : String(e)}`)
    }
    try {
      await openInVsCode(cwd)
    } catch (e) {
      throw new Error(`PR #${number} was checked out, but VS Code Insiders could not be opened.\n${e instanceof Error ? e.message : String(e)}`)
    }
  } finally {
    busy.delete(cwd)
  }
}
