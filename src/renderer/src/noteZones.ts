import { render, type VNode } from 'vue'
import type { monaco } from './monaco'

// Puts Vue-rendered cards between the lines of a Monaco editor, the way GitHub shows review comments.
// A view zone makes the gap; an overlay widget holds the card (the gap itself cannot take keyboard input), and the zone
// tells the card where to sit as the editor scrolls. Zones scrolled out of view report a far-away top, so the card
// leaves the visible area with them.

export interface ZoneSpec {
  key: string
  afterLine: number
  vnode: () => VNode
}

interface Entry {
  afterLine: number
  zoneId: string | null
  zone: monaco.editor.IViewZone
  widget: monaco.editor.IOverlayWidget
  card: HTMLElement
  observer: ResizeObserver
}

let counter = 0
const GAP = 8

export class NoteZones {
  private entries = new Map<string, Entry>()
  private readonly subs: monaco.IDisposable[]

  constructor(private readonly editor: monaco.editor.ICodeEditor) {
    this.subs = [editor.onDidLayoutChange(() => this.entries.forEach((e) => this.place(e)))]
  }

  /** Show exactly these cards. Cards that stay at the same line are updated in place and keep their state. */
  set(specs: ZoneSpec[]): void {
    const keep = new Set(specs.map((s) => s.key))
    for (const key of [...this.entries.keys()]) if (!keep.has(key)) this.drop(key)
    for (const s of specs) {
      const e = this.entries.get(s.key)
      if (e && e.afterLine === s.afterLine) render(s.vnode(), e.card)
      else {
        if (e) this.drop(s.key)
        this.create(s)
      }
    }
  }

  /** Forget every card, e.g. after the editor got a new model (Monaco drops all view zones then). */
  clear(): void {
    for (const key of [...this.entries.keys()]) this.drop(key)
  }

  dispose(): void {
    this.clear()
    this.subs.forEach((s) => s.dispose())
  }

  private create(s: ZoneSpec): void {
    const wrap = document.createElement('div')
    wrap.className = 'note-zone-wrap'
    const card = document.createElement('div')
    card.className = 'note-zone'
    wrap.appendChild(card)
    // The editor does not scroll when the wheel turns over an overlay: pass it on, except inside a textarea that scrolls.
    card.addEventListener(
      'wheel',
      (ev) => {
        const t = ev.target as HTMLElement
        if (t.tagName === 'TEXTAREA' && t.scrollHeight > t.clientHeight) return
        this.editor.setScrollTop(this.editor.getScrollTop() + ev.deltaY)
        ev.preventDefault()
      },
      { passive: false }
    )

    const id = `cdc.note.${++counter}`
    const widget: monaco.editor.IOverlayWidget = { getId: () => id, getDomNode: () => wrap, getPosition: () => null }
    this.editor.addOverlayWidget(widget)
    render(s.vnode(), card)

    const zone: monaco.editor.IViewZone = {
      afterLineNumber: s.afterLine,
      // No `ordinal`: putting the card after the inline view's removed-lines zone shifts that zone's old line numbers.
      heightInPx: Math.max(card.offsetHeight, 60) + GAP,
      domNode: document.createElement('div'),
      onDomNodeTop: (top) => (card.style.top = `${top + GAP / 2}px`)
    }
    const entry: Entry = { afterLine: s.afterLine, zoneId: null, zone, widget, card, observer: new ResizeObserver(() => this.resize(entry)) }
    this.editor.changeViewZones((a) => (entry.zoneId = a.addZone(zone)))
    entry.observer.observe(card)
    this.entries.set(s.key, entry)
    this.place(entry)
  }

  private resize(e: Entry): void {
    // A hidden tab measures 0: keep the last height until it is shown again.
    const h = e.card.offsetHeight
    if (!h || !e.zoneId || e.zone.heightInPx === h + GAP) return
    e.zone.heightInPx = h + GAP
    this.editor.changeViewZones((a) => a.layoutZone(e.zoneId!))
  }

  private place(e: Entry): void {
    const li = this.editor.getLayoutInfo()
    e.card.style.left = `${li.contentLeft}px`
    e.card.style.width = `${Math.max(220, li.width - li.contentLeft - li.verticalScrollbarWidth - 16)}px`
  }

  private drop(key: string): void {
    const e = this.entries.get(key)
    if (!e) return
    this.entries.delete(key)
    e.observer.disconnect()
    if (e.zoneId) this.editor.changeViewZones((a) => a.removeZone(e.zoneId!))
    this.editor.removeOverlayWidget(e.widget)
    render(null, e.card)
  }
}
