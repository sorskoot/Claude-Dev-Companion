import { _electron as electron } from 'playwright-core'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join, resolve, sep } from 'node:path'
import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { createSocket } from 'node:dgram'

const scratch = await mkdtemp(resolve('.preview-isolation-'))
const workspace = join(scratch, 'workspace')
const appData = join(scratch, 'appdata')
await mkdir(workspace)
await mkdir(appData)
execFileSync('git', ['init', '--quiet', workspace])
const received = []
let apiGate
let releaseApi
const server = createServer(async (req, res) => {
  if (req.url.startsWith('/app/')) {
    const path = resolve('out/renderer', '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname.slice(4)))
    if (!path.startsWith(resolve('out/renderer') + sep)) return res.writeHead(403).end()
    try {
      let bytes = await readFile(path)
      if (path.endsWith('.html')) bytes = Buffer.from(bytes.toString().replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, ''))
      const type = path.endsWith('.html') ? 'text/html' : path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : 'application/octet-stream'
      return res.writeHead(200, { 'Content-Type': type }).end(bytes)
    } catch {
      return res.writeHead(404).end()
    }
  }
  received.push(req.url)
  const headers = { 'Access-Control-Allow-Origin': '*' }
  if (req.url === '/remote.js') return res.writeHead(200, { ...headers, 'Content-Type': 'text/javascript' }).end("document.body.dataset.remoteScript = 'loaded'")
  if (req.url === '/remote.css') return res.writeHead(200, { ...headers, 'Content-Type': 'text/css' }).end('body { color: rgb(4, 5, 6) }')
  if (req.url === '/remote.gif') return res.writeHead(200, { ...headers, 'Content-Type': 'image/gif' }).end(Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64'))
  if (req.url === '/api') {
    if (apiGate) await apiGate
    return res.writeHead(200, { ...headers, 'Content-Type': 'text/plain' }).end('remote-response')
  }
  res.writeHead(204).end()
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const endpoint = `http://127.0.0.1:${server.address().port}`
const udp = createSocket('udp4')
let udpPackets = 0
udp.on('message', () => { udpPackets++ })
await new Promise((resolve) => udp.bind(0, '127.0.0.1', resolve))
await writeFile(join(workspace, 'secret.txt'), 'disposable-marker-123')
await writeFile(join(workspace, 'local.js'), 'window.localScriptLoaded = true')
await writeFile(join(workspace, 'local.css'), 'body { background: rgb(1, 2, 3) }')
await writeFile(join(workspace, 'local.gif'), Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64'))
await writeFile(join(workspace, 'other.html'), '<!doctype html><body>another document</body>')
const html = `<!doctype html><body>
<div id="result">not-run</div>
<div id="remote-result">not-run</div>
<img id="embedded" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==">
<img id="local-image" src="local.gif"><img id="remote-image" src="${endpoint}/remote.gif">
<link rel="stylesheet" href="local.css"><link rel="stylesheet" href="${endpoint}/remote.css">
<script src="local.js"></script><script src="${endpoint}/remote.js"></script>
<script>
document.getElementById('result').textContent = 'inline-ok';
fetch('${endpoint}/api').then(r=>r.text()).then(s => document.getElementById('remote-result').textContent = s).catch(()=>{});
fetch('secret.txt').then(r=>r.text()).then(s => {
  document.getElementById('result').textContent = s;
  new Image().src = '${endpoint}/leak?value=' + encodeURIComponent(s);
}).catch(()=>{});
</script></body>`
await writeFile(join(workspace, 'preview.html'), html)

async function probeRtc(frame, port, kind) {
  return frame.locator('body').evaluate(async (_, { port, kind }) => {
    try {
      const peer = new RTCPeerConnection({ iceServers: kind === 'stun' ? [{ urls: `stun:127.0.0.1:${port}` }] : [] })
      window.testPeers = [peer]
      peer.createDataChannel('probe')
      await peer.setLocalDescription(await peer.createOffer())
      if (kind === 'candidate') {
        const other = new RTCPeerConnection({ iceServers: [] })
        window.testPeers.push(other)
        await other.setRemoteDescription(peer.localDescription)
        await other.setLocalDescription(await other.createAnswer())
        await peer.setRemoteDescription(other.localDescription)
        await peer.addIceCandidate({
          candidate: `candidate:1 1 UDP 2122260223 127.0.0.1 ${port} typ host`,
          sdpMid: '0',
          sdpMLineIndex: 0
        })
      }
      return 'started'
    } catch (e) {
      return `${e.name}: ${e.message}`
    }
  }, { port, kind })
}

async function closePeers(frame) {
  await frame.locator('body').evaluate(() => window.testPeers?.forEach((peer) => peer.close()))
}

async function probeDataChannel(frame) {
  return frame.locator('body').evaluate(async () => {
    const a = new RTCPeerConnection({ iceServers: [] })
    const b = new RTCPeerConnection({ iceServers: [] })
    window.testPeers = [a, b]
    const channel = a.createDataChannel('probe')
    let received = false
    b.ondatachannel = (event) => {
      event.channel.onmessage = (message) => { received = message.data === 'disposable-marker-123' }
    }
    channel.onopen = () => channel.send('disposable-marker-123')
    const candidates = [[], []]
    for (const [index, peer] of [a, b].entries()) {
      peer.onicecandidate = (event) => {
        if (event.candidate && / udp /i.test(event.candidate.candidate)) candidates[index].push(event.candidate.toJSON())
      }
    }
    await a.setLocalDescription(await a.createOffer())
    await b.setRemoteDescription(a.localDescription)
    await b.setLocalDescription(await b.createAnswer())
    await a.setRemoteDescription(b.localDescription)
    await new Promise((resolve) => setTimeout(resolve, 1000))
    for (const [index, peer] of [b, a].entries()) {
      for (const candidate of candidates[index]) {
        const parts = candidate.candidate.split(' ')
        parts[4] = '127.0.0.1'
        await peer.addIceCandidate({ ...candidate, candidate: parts.join(' ') })
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 2000))
    return { received, candidateCounts: candidates.map((list) => list.length) }
  })
}

let app
try {
  app = await electron.launch({
    args: ['.', `--user-data-dir=${appData}`, workspace],
    env: { ...process.env, APPDATA: appData, LOCALAPPDATA: appData,
      ...(process.argv.includes('--dev') ? { ELECTRON_RENDERER_URL: endpoint + '/app/index.html' } : {}) }
  })
  const page = await app.firstWindow()
  await page.getByText('preview.html', { exact: true }).first().click({ timeout: 20000 })
  const active = page.locator('.main:visible')
  const frame = page.frameLocator('iframe.html-view:visible')
  await frame.locator('#result').waitFor()
  const url = await page.locator('iframe.html-view:visible').getAttribute('src')
  const responseHeaders = await app.evaluate(async ({ net }, url) => {
    const response = await net.fetch(url)
    return {
      csp: response.headers.get('content-security-policy'),
      allowlist: response.headers.get('connection-allowlist'),
      body: await response.text()
    }
  }, url)
  assert.equal(responseHeaders.allowlist, '()', 'the preview response must carry an empty connection allowlist')
  assert.ok(responseHeaders.csp, 'the preview response must carry CSP')
  assert.equal(await frame.locator('#result').textContent(), 'not-run', 'untrusted HTML must start with scripts disabled')
  assert.deepEqual(received, [])
  await active.getByLabel('Scripts', { exact: true }).check()
  await frame.locator('#result').waitFor()
  await frame.locator('#embedded').waitFor()
  await page.waitForTimeout(2000)
  assert.equal(await frame.locator('#result').textContent(), 'inline-ok', 'inline scripts must still work; workspace fetch must fail')
  assert.equal(await frame.locator('#embedded').evaluate((img) => img.complete && img.naturalWidth), 1)
  assert.equal(await frame.locator('#local-image').evaluate((img) => img.naturalWidth), 0)
  assert.equal(await frame.locator('#remote-image').evaluate((img) => img.naturalWidth), 0)
  assert.equal(await frame.locator('body').evaluate(() => window.localScriptLoaded), undefined)
  assert.notEqual(await frame.locator('body').evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(1, 2, 3)')
  const trustedFetch = await frame.locator('body').evaluate(async () => {
    try { await fetch(location.href.replace('cdc:', 'cdc-trusted:')); return 'allowed' } catch { return 'blocked' }
  })
  assert.equal(trustedFetch, 'blocked', 'isolated scripts cannot fetch the trusted protocol')
  await page.getByRole('button', { name: 'Find', exact: true }).click()
  await page.getByPlaceholder('Find in document').fill('inline-ok')
  await page.locator('.findbar .count').getByText('1 / 1', { exact: true }).waitFor()
  const chromium = await app.evaluate(() => process.versions.chrome)
  for (const kind of ['stun', 'candidate']) {
    udpPackets = 0
    const outcome = await probeRtc(frame, udp.address().port, kind)
    assert.equal(outcome, 'started', `protected ${kind} probe must actually start`)
    await page.waitForTimeout(1500)
    console.log(`Chromium ${chromium}: protected WebRTC ${kind}: ${udpPackets} UDP packets, ${outcome}`)
    assert.equal(udpPackets, 0, `WebRTC ${kind} must not reach the loopback server`)
    await closePeers(frame)
    await page.waitForTimeout(300)
  }
  const protectedChannel = await probeDataChannel(frame)
  assert.equal(protectedChannel.received, false, 'WebRTC must not deliver data through a loopback peer')
  console.log(`Protected loopback data channel: ${JSON.stringify(protectedChannel)}`)
  await closePeers(frame)
  await frame.locator('body').evaluate((_, url) => {
    fetch(url + '/fetch').catch(() => {})
    navigator.sendBeacon(url + '/beacon', 'disposable')
    new Image().src = url + '/image'
    const form = document.createElement('form')
    form.action = url + '/form'
    document.body.appendChild(form)
    form.submit()
    window.open(url + '/popup')
  }, endpoint)
  await page.waitForTimeout(500)
  assert.deepEqual(received, [], 'preview resource requests and forms must not reach the server')
  await frame.locator('body').evaluate((_, url) => { location.href = url + '/navigation' }, endpoint)
  await page.waitForTimeout(500)
  assert.deepEqual(received, [], 'self-navigation must not reach the server')

  await page.getByRole('button', { name: 'Reload', exact: true }).click()
  await frame.locator('#result').waitFor()
  assert.equal(await frame.locator('#result').textContent(), 'inline-ok', 'trusted renderer must be able to reload')
  await frame.locator('body').evaluate(() => { location.href = 'secret.txt' })
  await page.waitForTimeout(500)
  assert.notEqual(await frame.locator('body').textContent(), 'disposable-marker-123', 'self-navigation must not load workspace files')
  await page.getByRole('button', { name: 'Reload', exact: true }).click()
  await frame.locator('#result').waitFor()
  await active.getByLabel('Scripts', { exact: true }).uncheck()
  await frame.locator('#result').waitFor()
  assert.equal(await frame.locator('#result').textContent(), 'not-run', 'Scripts toggle must disable document scripts')
  assert.deepEqual(received, [])

  // Neither a script nor a navigation from an isolated preview can enable the trusted scheme.
  await active.getByLabel('Scripts', { exact: true }).check()
  await frame.locator('#result').waitFor()
  await frame.locator('body').evaluate(() => { location.href = location.href.replace('cdc:', 'cdc-trusted:') })
  await page.waitForTimeout(500)
  assert.ok(!page.frames().some((f) => f.url().startsWith('cdc-trusted:')), 'isolated preview must not navigate itself into trusted mode')
  assert.deepEqual(received, [])
  await page.getByRole('button', { name: 'Reload', exact: true }).click()
  await active.getByLabel('Scripts', { exact: true }).uncheck()
  await frame.getByText('not-run', { exact: true }).first().waitFor()

  async function trustPreview() {
    await page.getByRole('button', { name: 'Enable trusted resources' }).click()
    const dialog = page.getByRole('dialog', { name: 'Trust HTML preview' })
    await dialog.getByText(/read files in this workspace and send data over the network/).waitFor()
    await dialog.getByRole('button', { name: 'Trust and load resources' }).click()
    await page.getByText('Trusted resources enabled', { exact: true }).waitFor()
  }
  await page.getByRole('button', { name: 'Enable trusted resources' }).click()
  await page.getByRole('dialog', { name: 'Trust HTML preview' }).getByRole('button', { name: 'Cancel' }).click()
  assert.ok((await page.locator('iframe.html-view:visible').getAttribute('src')).startsWith('cdc://'))
  assert.deepEqual(received, [], 'cancelling must not load trusted resources')
  await trustPreview()
  await frame.getByText('disposable-marker-123', { exact: true }).waitFor()
  await frame.getByText('remote-response', { exact: true }).waitFor()
  await frame.locator('body[data-remote-script="loaded"]').waitFor()
  const trustedUrl = await page.locator('iframe.html-view:visible').getAttribute('src')
  assert.ok(trustedUrl.startsWith('cdc-trusted://'))
  const trustedHeaders = await app.evaluate(async ({ net }, url) => {
    const response = await net.fetch(url)
    return { csp: response.headers.get('content-security-policy'), allowlist: response.headers.get('connection-allowlist') }
  }, trustedUrl)
  assert.equal(trustedHeaders.csp, 'sandbox allow-scripts')
  assert.equal(trustedHeaders.allowlist, null)
  assert.equal(await frame.locator('body').evaluate(() => window.localScriptLoaded), true)
  assert.equal(await frame.locator('body').evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(1, 2, 3)')
  assert.equal(await frame.locator('body').evaluate(() => getComputedStyle(document.body).color), 'rgb(4, 5, 6)')
  for (const id of ['local-image', 'remote-image']) {
    assert.equal(await frame.locator('#' + id).evaluate((img) => img.complete && img.naturalWidth), 1)
  }
  assert.ok(received.some((url) => url.startsWith('/leak?value=disposable-marker-123')), 'trusted mode must permit the documented workspace/network access')
  assert.ok(received.includes('/remote.js') && received.includes('/remote.css') && received.includes('/remote.gif') && received.includes('/api'))
  const bridge = await frame.locator('body').evaluate(() => {
    let parentReadable = true
    try { void parent.document.body } catch { parentReadable = false }
    return { api: typeof window.api, parentReadable }
  })
  assert.deepEqual(bridge, { api: 'undefined', parentReadable: false }, 'trusted content must remain isolated from app IPC and DOM')
  udpPackets = 0
  assert.equal(await probeRtc(frame, udp.address().port, 'stun'), 'started')
  await page.waitForTimeout(1500)
  assert.ok(udpPackets > 0, 'trusted mode must permit its disclosed loopback WebRTC traffic')
  await closePeers(frame)

  await page.getByRole('button', { name: 'Reload', exact: true }).click()
  await frame.getByText('not-run', { exact: true }).first().waitFor()
  assert.ok((await page.locator('iframe.html-view:visible').getAttribute('src')).startsWith('cdc://'), 'manual reload must revoke trust')
  assert.equal(await active.getByLabel('Scripts', { exact: true }).isChecked(), false)
  // Keep the second "not-run" marker present until the file-change check completes.
  apiGate = new Promise((resolve) => { releaseApi = resolve })
  await trustPreview()
  await frame.getByText('disposable-marker-123', { exact: true }).waitFor()
  assert.ok((await page.locator('iframe.html-view:visible').getAttribute('src')).startsWith('cdc-trusted://'))
  assert.equal(await frame.locator('#remote-result').textContent(), 'not-run')
  await writeFile(join(workspace, 'preview.html'), html + '\n')
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll('iframe.html-view')).some((el) =>
      el.getClientRects().length > 0 && el.getAttribute('src')?.startsWith('cdc://')
    ), null, { timeout: 10000 })
  await frame.locator('#result').filter({ hasText: /^not-run$/ }).waitFor()
  assert.equal(await active.getByLabel('Scripts', { exact: true }).isChecked(), false, 'observed HTML changes must disable scripts')
  assert.equal(await page.locator('iframe.html-view:visible').getAttribute('sandbox'), '', 'observed HTML changes must restore the isolated sandbox')
  releaseApi()
  apiGate = undefined
  await trustPreview()
  await frame.getByText('disposable-marker-123', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Disable trusted resources' }).click()
  await frame.getByText('not-run', { exact: true }).first().waitFor()
  assert.ok((await page.locator('iframe.html-view:visible').getAttribute('src')).startsWith('cdc://'), 'disabling trusted mode must revoke trust')

  await trustPreview()
  await frame.getByText('disposable-marker-123', { exact: true }).waitFor()
  await page.getByText('other.html', { exact: true }).first().click()
  await frame.getByText('another document', { exact: true }).waitFor()
  await page.getByText('preview.html', { exact: true }).first().click()
  await frame.getByText('not-run', { exact: true }).first().waitFor()
  assert.ok((await page.locator('iframe.html-view:visible').getAttribute('src')).startsWith('cdc://'), 'switching tabs must revoke trust')
  await trustPreview()
  await frame.getByText('disposable-marker-123', { exact: true }).waitFor()
  await page.locator('.tab.active .tab-close').click()
  await page.getByText('preview.html', { exact: true }).first().click()
  await frame.getByText('not-run', { exact: true }).first().waitFor()
  assert.ok((await page.locator('iframe.html-view:visible').getAttribute('src')).startsWith('cdc://'), 'closing and reopening must revoke trust')

  // Test a real workspace switch, which reloads the renderer and must not carry trust to a same-named file.
  const secondWorkspace = join(scratch, 'second-workspace')
  await mkdir(secondWorkspace)
  execFileSync('git', ['init', '--quiet', secondWorkspace])
  await writeFile(join(secondWorkspace, 'preview.html'), html)
  await trustPreview()
  await frame.getByText('disposable-marker-123', { exact: true }).waitFor()
  async function switchFolder(dir) {
    const reloaded = page.waitForEvent('load', { timeout: 15000 })
    await app.evaluate(async ({ BrowserWindow, Menu, dialog }, dir) => {
      const original = dialog.showOpenDialog
      const originalFocusedWindow = BrowserWindow.getFocusedWindow
      const win = BrowserWindow.getAllWindows()[0]
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
      BrowserWindow.getFocusedWindow = () => win
      try {
        const fileMenu = Menu.getApplicationMenu().items.find((item) => item.label === 'File')
        const item = fileMenu.submenu.items.find((entry) => entry.label.includes('Open Folder in Current Window'))
        await item.click(item, win, {})
      } finally {
        dialog.showOpenDialog = original
        BrowserWindow.getFocusedWindow = originalFocusedWindow
      }
    }, dir)
    await reloaded
  }
  await switchFolder(secondWorkspace)
  await page.waitForFunction(async () => (await window.api.workspaceInfo())?.name === 'second-workspace', null, { timeout: 15000 })
  await page.getByText('preview.html', { exact: true }).first().click()
  await frame.getByText('not-run', { exact: true }).first().waitFor()
  assert.ok((await page.locator('iframe.html-view:visible').getAttribute('src')).startsWith('cdc://'), 'switching workspaces must revoke trust')
  await switchFolder(workspace)
  await page.waitForFunction(async () => (await window.api.workspaceInfo())?.name === 'workspace', null, { timeout: 15000 })
  await page.getByText('preview.html', { exact: true }).first().click()
  await frame.getByText('not-run', { exact: true }).first().waitFor()

  // Positive control: replay the same actual preview response with only the connection allowlist removed.
  await app.evaluate(async ({ protocol }, { body, csp }) => {
    protocol.unhandle('cdc')
    protocol.handle('cdc', () => new Response(body, {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': csp }
    }))
  }, responseHeaders)
  const controlHeaders = await app.evaluate(async ({ net }, url) => {
    const response = await net.fetch(url)
    return { csp: response.headers.get('content-security-policy'), allowlist: response.headers.get('connection-allowlist') }
  }, url)
  assert.equal(controlHeaders.allowlist, null)
  assert.equal(controlHeaders.csp, responseHeaders.csp)
  await active.getByLabel('Scripts', { exact: true }).check()
  await frame.locator('#result').waitFor()
  for (const kind of ['stun', 'candidate']) {
    udpPackets = 0
    const outcome = await probeRtc(frame, udp.address().port, kind)
    assert.equal(outcome, 'started', `positive ${kind} probe must start`)
    await page.waitForTimeout(1500)
    assert.ok(udpPackets > 0, `the same preview without the allowlist must send ${kind} packets`)
    console.log(`Positive ${kind} control without allowlist: ${udpPackets} loopback UDP packets`)
    await closePeers(frame)
    await page.waitForTimeout(300)
  }
  const controlChannel = await probeDataChannel(frame)
  assert.equal(controlChannel.received, true, 'the same preview without the allowlist must deliver the loopback marker')
  console.log(`Positive loopback data-channel control: ${JSON.stringify(controlChannel)}`)
  await closePeers(frame)
  console.log('HTML preview isolation integration passed')
} finally {
  releaseApi?.()
  if (app) await app.close()
  await new Promise((resolve) => server.close(resolve))
  udp.close()
  await rm(scratch, { recursive: true, force: true })
}
