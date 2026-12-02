// What the viewer knows how to show, by file extension. Adding a kind of file (audio, 3D models, ...) starts here:
// give it a kind, say how to recognise it, and the places that ask `fileKind` pick it up.

export type FileKind = 'image' | 'model' | 'markdown' | 'html' | 'other'

/** 3D model formats the viewer loads (glTF, OBJ, FBX). */
const MODEL_EXT = new Set(['gltf', 'glb', 'obj', 'fbx'])

/** Image formats a browser can draw, with the MIME type used for data: URLs. */
const IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  avif: 'image/avif'
}

const extOf = (path: string): string => {
  const name = path.slice(path.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  return dot === -1 ? '' : name.slice(dot + 1).toLowerCase()
}

export function fileKind(path: string): FileKind {
  const ext = extOf(path)
  if (ext in IMAGE_MIME) return 'image'
  if (MODEL_EXT.has(ext)) return 'model'
  if (ext === 'md' || ext === 'markdown') return 'markdown'
  if (ext === 'html' || ext === 'htm') return 'html'
  return 'other'
}

export const isImage = (path: string): boolean => fileKind(path) === 'image'
export const isModel = (path: string): boolean => fileKind(path) === 'model'
/** Lowercase extension without the dot ('' when there is none). */
export const extension = extOf
/** Files whose bytes the diff can show from git or GitHub as data: URLs (images and models). */
export const isViewableBinary = (path: string): boolean => fileKind(path) === 'image' || fileKind(path) === 'model'

/** MIME type of an image path, or null when it is not a known image. */
export const imageMime = (path: string): string | null => IMAGE_MIME[extOf(path)] ?? null

/** SVG is an image that is also text: it can be shown drawn and as a text diff. */
export const isSvg = (path: string): boolean => extOf(path) === 'svg'

/** Extensions the Files panel lists (documents and images). */
export const LISTED_EXT = /\.(md|markdown|html?|png|jpe?g|gif|webp|bmp|svg|ico|avif|gltf|glb|obj|fbx)$/i
