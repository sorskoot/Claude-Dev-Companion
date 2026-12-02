import { ref, watch } from 'vue'
import type { GitSource } from '../../shared/api'
import type { AskOptions } from './claude'
import { describeChange, fileRef, prFilePatch } from './prompts'

// Review notes for Claude: comments you leave on lines of any diff (local changes, a commit, a compare, a PR file).
// They stay in this window (saved per workspace folder) until "Send to Claude" puts them all in one prompt.

/** Which diff a note was written on. Claude needs this to find the same version of the file. */
export type NoteTarget = { kind: 'git'; source: GitSource } | { kind: 'pr'; number: number; path: string }

/** 'original' is the left (old) side of the diff, 'modified' the right (new) side. */
export type NoteSide = 'original' | 'modified'

export interface DiffNote {
  id: string
  target: NoteTarget
  side: NoteSide
  startLine: number
  endLine: number
  /** The first line's text when the note was written, so Claude can find it again when the lines have moved. */
  code: string
  body: string
  createdAt: number
}

export const notePath = (t: NoteTarget): string => (t.kind === 'git' ? t.source.path : t.path)

/** Same diff, same key. Mirrors the tab key, so a note belongs to exactly one diff tab. */
export const targetKey = (t: NoteTarget): string =>
  t.kind === 'git' ? `git:${t.source.base}:${t.source.head}:${t.source.path}` : `pr:${t.number}:${t.path}`

/** "Line 4", "Lines 4-6", "Old line 4" (old = the version before the change). */
export function lineLabel(n: Pick<DiffNote, 'side' | 'startLine' | 'endLine'>): string {
  const range = n.startLine === n.endLine ? `line ${n.startLine}` : `lines ${n.startLine}-${n.endLine}`
  const text = n.side === 'original' ? `old ${range}` : range
  return text[0].toUpperCase() + text.slice(1)
}

function inlineCode(code: string): string {
  const c = code.trim()
  if (!c) return ''
  const cut = c.length > 100 ? `${c.slice(0, 100)}…` : c
  return cut.includes('`') ? `\`\` ${cut} \`\`` : `\`${cut}\``
}

function describeTarget(t: NoteTarget): { subject: string; how: string } {
  if (t.kind === 'git') return describeChange(t.source)
  return { subject: `the changes to ${fileRef(t.path)} in pull request #${t.number}`, how: `Get just this file's diff with: ${prFilePatch(t.number, t.path)}` }
}

/** One prompt with every note, grouped per diff, for Claude to work through. */
export function notesPrompt(notes: DiffNote[]): string {
  const groups = new Map<string, DiffNote[]>()
  for (const n of notes) {
    const k = targetKey(n.target)
    groups.set(k, [...(groups.get(k) ?? []), n])
  }
  const parts = [...groups.values()]
    .sort((a, b) => notePath(a[0].target).localeCompare(notePath(b[0].target)))
    .map((group) => {
      const d = describeTarget(group[0].target)
      const items = [...group]
        .sort((a, b) => a.startLine - b.startLine || (a.side === b.side ? 0 : a.side === 'original' ? -1 : 1))
        .map((n) => {
          const code = inlineCode(n.code)
          const body = n.body.trim().split(/\r?\n/).join('\n  ')
          return `- ${lineLabel(n)}${code ? `: ${code}` : ''}\n  ${body}`
        })
      return `About ${d.subject}. ${d.how}\n${items.join('\n')}`
    })
  return [
    'Please work through my review notes below. Each one names the file, the line(s) and the code it is about. ' +
      'Line numbers are in the new version of the file unless marked "old" (the version before the change); ' +
      'if they no longer match, go by the code.',
    ...parts
  ].join('\n\n')
}

/**
 * Which session the notes prompt may go into: notes on one pull request (with or without local ones) belong to its
 * session, notes on several pull requests get a new session, and local notes alone can go into any session.
 */
export function notesAskOptions(notes: DiffNote[]): AskOptions | undefined {
  const prs = [...new Set(notes.flatMap((n) => (n.target.kind === 'pr' ? [n.target.number] : [])))]
  if (prs.length > 1) return { newSession: 'Review notes' }
  return prs.length ? { pr: prs[0] } : undefined
}

interface LineChange {
  originalStartLineNumber: number
  originalEndLineNumber: number
  modifiedStartLineNumber: number
  modifiedEndLineNumber: number
}

/**
 * Where an old-side line shows up in the new side, for the inline (not side-by-side) diff where only the new side has
 * a gutter. A removed or changed line maps to the last line of its change block, so the note sits right under it.
 * Monaco's convention: an end line of 0 means "nothing on this side", and the start line is then the line before.
 */
export function mapOriginalLine(line: number, changes: LineChange[]): number {
  let delta = 0
  for (const c of changes) {
    const added = c.modifiedEndLineNumber === 0 ? 0 : c.modifiedEndLineNumber - c.modifiedStartLineNumber + 1
    if (c.originalEndLineNumber === 0) {
      // Pure insertion after original line `originalStartLineNumber`.
      if (c.originalStartLineNumber < line) delta += added
      else break
      continue
    }
    if (line < c.originalStartLineNumber) break
    if (line <= c.originalEndLineNumber) return Math.max(1, c.modifiedEndLineNumber === 0 ? c.modifiedStartLineNumber : c.modifiedEndLineNumber)
    delta += added - (c.originalEndLineNumber - c.originalStartLineNumber + 1)
  }
  return Math.max(1, line + delta)
}

function isNote(x: unknown): x is DiffNote {
  const n = x as DiffNote
  return (
    !!n &&
    typeof n.id === 'string' &&
    typeof n.body === 'string' &&
    typeof n.startLine === 'number' &&
    typeof n.endLine === 'number' &&
    (n.side === 'original' || n.side === 'modified') &&
    !!n.target &&
    (n.target.kind === 'git' ? typeof n.target.source?.path === 'string' : n.target.kind === 'pr' && typeof n.target.path === 'string')
  )
}

export function parseNotes(json: string | null): DiffNote[] {
  if (!json) return []
  try {
    const data = JSON.parse(json) as unknown
    return Array.isArray(data) ? data.filter(isNote).map((n) => ({ ...n, code: typeof n.code === 'string' ? n.code : '' })) : []
  } catch {
    return []
  }
}

// --- Store (one per window, so one per workspace) ---

export const notes = ref<DiffNote[]>([])
/** Set to ask the diff tab that owns this note to scroll to it. `nonce` makes a repeated click count again. */
export const noteFocus = ref<{ id: string; nonce: number } | null>(null)

let bound = false
/** Load the notes saved for this workspace and keep saving changes. Call once, when the workspace is known. */
export function bindNotes(storageKey: string): void {
  if (bound) return
  bound = true
  try {
    notes.value = parseNotes(localStorage.getItem(storageKey))
  } catch {
    // storage unavailable: start empty
  }
  watch(
    notes,
    (list) => {
      try {
        if (list.length) localStorage.setItem(storageKey, JSON.stringify(list))
        else localStorage.removeItem(storageKey)
      } catch {
        // ignore
      }
    },
    { deep: true }
  )
}

export function addNote(n: Omit<DiffNote, 'id' | 'createdAt'>): void {
  notes.value = [...notes.value, { ...n, id: crypto.randomUUID(), createdAt: Date.now() }]
}

export function updateNote(id: string, body: string): void {
  notes.value = notes.value.map((n) => (n.id === id ? { ...n, body } : n))
}

export function removeNotes(ids: string[]): void {
  const drop = new Set(ids)
  notes.value = notes.value.filter((n) => !drop.has(n.id))
}

let nonce = 0
export function focusNote(id: string): void {
  noteFocus.value = { id, nonce: ++nonce }
}
