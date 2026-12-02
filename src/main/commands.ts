import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { dirname, resolve } from 'node:path'
import type { SavedCommand } from '../shared/api'

// Commands the user saved for a workspace folder (`aspire run`, `dotnet watch`, ...). They live in the app's own data
// folder, keyed by the workspace path, so nothing is added to the repository.

export const MAX_NAME = 80
export const MAX_COMMAND = 1000
export const MAX_PER_WORKSPACE = 50

type Store = Record<string, SavedCommand[]>

const keyFor = (workspace: string): string => resolve(workspace).replace(/\\/g, '/').toLowerCase()

const isCommand = (v: unknown): v is SavedCommand => {
  const c = v as Partial<SavedCommand> | null
  return !!c && typeof c.id === 'string' && typeof c.name === 'string' && typeof c.command === 'string'
}

async function load(file: string): Promise<Store> {
  try {
    const data = JSON.parse(await fs.readFile(file, 'utf8')) as unknown
    if (!data || typeof data !== 'object') return {}
    const store: Store = {}
    for (const [k, v] of Object.entries(data)) store[k] = Array.isArray(v) ? v.filter(isCommand) : []
    return store
  } catch {
    return {}
  }
}

async function save(file: string, store: Store): Promise<void> {
  await fs.mkdir(dirname(file), { recursive: true })
  await fs.writeFile(file, JSON.stringify(store, null, 2), 'utf8')
}

export async function listCommands(file: string, workspace: string): Promise<SavedCommand[]> {
  return (await load(file))[keyFor(workspace)] ?? []
}

/** Check and clean what the user typed. The name defaults to the command. */
export function cleanCommand(name: unknown, command: unknown): { name: string; command: string } {
  if (typeof command !== 'string' || typeof name !== 'string') throw new Error('Invalid command')
  const cmd = command.trim()
  if (!cmd) throw new Error('Type the command to run')
  // One line only: a line break would start a second command in the shell.
  if (/[\r\n\x00]/.test(cmd) || /[\r\n\x00]/.test(name)) throw new Error('A command must be a single line')
  if (cmd.length > MAX_COMMAND) throw new Error(`A command can be at most ${MAX_COMMAND} characters`)
  const label = name.trim() || cmd
  return { name: label.length > MAX_NAME ? `${label.slice(0, MAX_NAME - 1)}…` : label, command: cmd }
}

export async function addCommand(file: string, workspace: string, name: unknown, command: unknown): Promise<SavedCommand[]> {
  const clean = cleanCommand(name, command)
  const store = await load(file)
  const key = keyFor(workspace)
  const list = store[key] ?? []
  if (list.length >= MAX_PER_WORKSPACE) throw new Error(`At most ${MAX_PER_WORKSPACE} saved commands per folder`)
  store[key] = [...list, { id: randomUUID(), ...clean }]
  await save(file, store)
  return store[key]
}

export async function removeCommand(file: string, workspace: string, id: string): Promise<SavedCommand[]> {
  const store = await load(file)
  const key = keyFor(workspace)
  store[key] = (store[key] ?? []).filter((c) => c.id !== id)
  if (!store[key].length) delete store[key]
  await save(file, store)
  return store[key] ?? []
}
