import { defineConfig } from 'electron-vite'
import vue from '@vitejs/plugin-vue'
import type { Plugin } from 'vite'

// Strict CSP for the production build only (dev server needs inline scripts / websockets for HMR).
function csp(): Plugin {
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https: cdc: ghimg:",
    "font-src 'self' data:",
    "worker-src 'self' blob:",
    'frame-src cdc: cdc-trusted:',
    "connect-src 'self' cdc: data: blob:",
    "object-src 'none'",
    "base-uri 'none'"
  ].join('; ')
  return {
    name: 'companion-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace('<!--CSP-->', `<meta http-equiv="Content-Security-Policy" content="${policy}" />`)
    }
  }
}

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    plugins: [vue(), csp()]
  }
})
