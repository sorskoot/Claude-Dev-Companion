import { contextBridge, ipcRenderer } from 'electron'
import { API_METHODS, type Api, type Events, type FeedbackKind } from '../shared/api'

// Electron wraps thrown errors as "Error invoking remote method 'x': Error: message": keep just the message.
const clean = (msg: string) => msg.replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, '')

const api: Record<string, unknown> = {}
for (const name of API_METHODS) {
  api[name] = async (...args: unknown[]) => {
    try {
      return await ipcRenderer.invoke(`api:${name}`, ...args)
    } catch (e) {
      throw new Error(clean(e instanceof Error ? e.message : String(e)))
    }
  }
}
api.onFileChanged = (cb: (rel: string) => void) => {
  const handler = (_e: unknown, rel: string) => cb(rel)
  ipcRenderer.on('file-changed', handler)
  return () => ipcRenderer.removeListener('file-changed', handler)
}

api.onTermData = (cb: (id: string, data: string) => void) => {
  const handler = (_e: unknown, id: string, data: string) => cb(id, data)
  ipcRenderer.on('term-data', handler)
  return () => ipcRenderer.removeListener('term-data', handler)
}
api.onTermExit = (cb: (id: string, code: number) => void) => {
  const handler = (_e: unknown, id: string, code: number) => cb(id, code)
  ipcRenderer.on('term-exit', handler)
  return () => ipcRenderer.removeListener('term-exit', handler)
}

api.onFeedback = (cb: (kind: FeedbackKind) => void) => {
  const handler = (_e: unknown, kind: FeedbackKind) => cb(kind)
  ipcRenderer.on('open-feedback', handler)
  return () => ipcRenderer.removeListener('open-feedback', handler)
}

api.onScripts = (cb: () => void) => {
  const handler = () => cb()
  ipcRenderer.on('open-scripts', handler)
  return () => ipcRenderer.removeListener('open-scripts', handler)
}

api.onCleanup = (cb: () => void) => {
  const handler = () => cb()
  ipcRenderer.on('open-cleanup', handler)
  return () => ipcRenderer.removeListener('open-cleanup', handler)
}

contextBridge.exposeInMainWorld('api', api as unknown as Api & Events)
