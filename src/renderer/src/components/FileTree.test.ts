// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import FileTree from './FileTree.vue'

describe('file tree context menu', () => {
  const revealFile = vi.fn()
  let app: ReturnType<typeof createApp>
  let host: HTMLDivElement
  beforeEach(() => {
    revealFile.mockReset()
    app = createApp(FileTree, { items: [{ path: 'docs/readme.md' }, { path: 'source.ts' }] })
    host = document.createElement('div')
    document.body.append(host)
    Object.defineProperty(window, 'api', { configurable: true, value: { revealFile } })
    app.mount(host)
  })

  afterEach(() => {
    app.unmount()
    host.remove()
    delete (window as Partial<Window>).api
  })

  it('reveals the right-clicked file rather than the selected file', async () => {
    const row = host.querySelector<HTMLElement>('[title="docs/readme.md"]')!
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    await nextTick()
    const action = document.querySelector<HTMLButtonElement>('[role="menuitem"]')!
    expect(action.textContent).toContain('Show in file manager')
    action.click()
    await nextTick()
    expect(revealFile).toHaveBeenCalledWith('docs/readme.md')
    expect(document.querySelector('[role="menu"]')).toBeNull()
  })

  it('dismisses the menu with Escape and reports reveal errors', async () => {
    const row = host.querySelector<HTMLElement>('[title="source.ts"]')!
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    await nextTick()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    expect(document.querySelector('[role="menu"]')).toBeNull()
    expect(revealFile).not.toHaveBeenCalled()

    revealFile.mockRejectedValueOnce(new Error('File is not available on disk'))
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    await nextTick()
    document.querySelector<HTMLButtonElement>('[role="menuitem"]')!.click()
    await vi.waitFor(() => expect(host.querySelector('[role="alert"]')?.textContent).toContain('File is not available on disk'))
  })
})
