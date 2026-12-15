// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'

beforeEach(() => {
  localStorage.clear()
  vi.resetModules()
})

describe('word wrap preference', () => {
  it('defaults to off and shares changes between consumers', async () => {
    const first = await import('./wordWrap')
    const second = await import('./wordWrap')
    expect(first.wordWrap.value).toBe(false)
    first.wordWrap.value = true
    expect(second.wordWrap.value).toBe(true)
    expect(localStorage.getItem('wordWrap')).toBe('true')
    second.wordWrap.value = false
    expect(localStorage.getItem('wordWrap')).toBe('false')
  })

  it('restores a saved choice and responds to another window', async () => {
    localStorage.setItem('wordWrap', 'true')
    const { wordWrap } = await import('./wordWrap')
    expect(wordWrap.value).toBe(true)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    window.dispatchEvent(new StorageEvent('storage', { key: 'wordWrap', newValue: 'false' }))
    expect(wordWrap.value).toBe(false)
    expect(setItem).not.toHaveBeenCalled()
  })
})
