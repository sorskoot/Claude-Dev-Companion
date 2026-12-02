// Renders assets/icon.svg into the PNG/ICO files the app uses. Run: npm run icons
import { mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import pngToIco from 'png-to-ico'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const svg = readFileSync(join(root, 'assets/icon.svg'))
mkdirSync(join(root, 'build'), { recursive: true })

const png = (size) => sharp(svg, { density: 384 }).resize(size, size).png().toBuffer()

const sizes = [16, 24, 32, 48, 64, 128, 256]
const buffers = await Promise.all(sizes.map(png))
writeFileSync(join(root, 'build/icon.ico'), await pngToIco(buffers))
writeFileSync(join(root, 'build/icon.png'), await png(512))
writeFileSync(join(root, 'src/renderer/public/favicon.png'), await png(64))
copyFileSync(join(root, 'assets/icon.svg'), join(root, 'src/renderer/public/favicon.svg'))
copyFileSync(join(root, 'assets/icon.svg'), join(root, 'src/renderer/src/assets/logo.svg'))
console.log('icons written')
