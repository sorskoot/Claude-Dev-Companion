import type { Terminal } from '@xterm/xterm'

export function enableSelectionCopy(term: Terminal): void {
  term.attachCustomKeyEventHandler((event) => {
    // Let the browser fire xterm's native copy handler instead of sending Ctrl+C to the process.
    return !(event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey && event.key.toLowerCase() === 'c' && term.hasSelection())
  })
}
