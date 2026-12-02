import { describe, expect, it } from 'vitest'
import { fileKind, imageMime, isSvg, LISTED_EXT } from './fileKinds'

describe('fileKind', () => {
  it('recognises images, case-insensitively, also in folders with dots', () => {
    expect(fileKind('Assets/Sprites/hero.PNG')).toBe('image')
    expect(fileKind('a.b/icon.webp')).toBe('image')
    expect(fileKind('logo.svg')).toBe('image')
  })
  it('recognises 3D models', () => {
    expect(fileKind('Art/Hero.FBX')).toBe('model')
    expect(fileKind('a.glb')).toBe('model')
    expect(fileKind('a.gltf')).toBe('model')
    expect(fileKind('a.obj')).toBe('model')
  })
  it('recognises documents', () => {
    expect(fileKind('README.md')).toBe('markdown')
    expect(fileKind('docs/index.htm')).toBe('html')
  })
  it('treats everything else, and names without an extension, as other', () => {
    expect(fileKind('Player.cs')).toBe('other')
    expect(fileKind('png')).toBe('other')
    expect(fileKind('dir.png/file')).toBe('other')
  })
  it('knows the mime type and SVG', () => {
    expect(imageMime('x.jpg')).toBe('image/jpeg')
    expect(imageMime('x.txt')).toBeNull()
    expect(isSvg('x.svg')).toBe(true)
    expect(isSvg('x.png')).toBe(false)
  })
  it('lists the same files the Files panel shows', () => {
    expect(LISTED_EXT.test('a/b.png')).toBe(true)
    expect(LISTED_EXT.test('a/b.cs')).toBe(false)
  })
})
