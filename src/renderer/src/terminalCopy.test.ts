// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { Terminal } from '@xterm/xterm'
import { enableSelectionCopy } from './terminalCopy'

const terminals: Terminal[] = []
const url = 'http://localhost:5173/'

afterEach(() => {
  terminals.forEach((term) => term.dispose())
  terminals.length = 0
  document.body.replaceChildren()
})

async function openTerminal(): Promise<Terminal> {
  const term = new Terminal()
  terminals.push(term)
  const host = document.createElement('div')
  document.body.append(host)
  term.open(host)
  enableSelectionCopy(term)
  await new Promise<void>((resolve) => term.write(url, resolve))
  term.focus()
  return term
}

describe('terminal selection copy', () => {
  it('leaves Ctrl+C available for native copy without sending an interrupt when text is selected', async () => {
    const term = await openTerminal()
    term.select(0, 0, url.length)
    const input: string[] = []
    term.onData((data) => input.push(data))
    for (const type of ['keydown', 'keypress', 'keyup']) {
      const event = new KeyboardEvent(type, { key: 'c', keyCode: 67, ctrlKey: true, bubbles: true, cancelable: true })
      term.textarea!.dispatchEvent(event)
      expect(event.defaultPrevented).toBe(false)
    }
    expect(input).toEqual([])
    expect(term.hasSelection()).toBe(true)

    const clipboardData = new DataTransfer()
    term.textarea!.dispatchEvent(new ClipboardEvent('copy', { clipboardData, bubbles: true, cancelable: true }))
    expect(clipboardData.getData('text/plain')).toBe(url)
    expect(input).toEqual([])
  })

  it('still sends Ctrl+C to interrupt when nothing is selected, including after clearing a selection', async () => {
    const term = await openTerminal()
    const input: string[] = []
    term.onData((data) => input.push(data))
    term.textarea!.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', keyCode: 67, ctrlKey: true }))
    term.selectAll()
    term.clearSelection()
    term.textarea!.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', keyCode: 67, ctrlKey: true }))
    expect(input).toEqual(['\x03', '\x03'])
  })

  it('handles Caps Lock without requiring the lowercase key value', async () => {
    const term = await openTerminal()
    term.selectAll()
    const input: string[] = []
    term.onData((data) => input.push(data))
    term.textarea!.dispatchEvent(new KeyboardEvent('keydown', { key: 'C', keyCode: 67, ctrlKey: true }))
    expect(input).toEqual([])
    expect(term.hasSelection()).toBe(true)
  })

  it('does not swallow other terminal control keys when text is selected', async () => {
    const term = await openTerminal()
    term.selectAll()
    const input: string[] = []
    term.onData((data) => input.push(data))
    term.textarea!.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', keyCode: 65, ctrlKey: true }))
    expect(input).toEqual(['\x01'])
  })
})
