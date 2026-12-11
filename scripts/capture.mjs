import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const outDir = process.env.ARTIFACTS || '/opt/cursor/artifacts'
const port = 8741
const debugPort = 9334

function wait(ms) { return new Promise((r) => setTimeout(r, ms)) }

async function waitOk(url) {
  for (let i = 0; i < 50; i++) {
    try {
      const res = await fetch(url)
      if (res.ok) return
    } catch { /* retry */ }
    await wait(200)
  }
  throw new Error(`timed out waiting for ${url}`)
}

async function waitJson(url) {
  for (let i = 0; i < 50; i++) {
    try {
      const res = await fetch(url)
      if (res.ok) return await res.json()
    } catch { /* retry */ }
    await wait(200)
  }
  throw new Error(`timed out waiting for ${url}`)
}

class Cdp {
  constructor(ws) {
    this.ws = ws
    this.id = 0
    this.pending = new Map()
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data)
      if (!msg.id || !this.pending.has(msg.id)) return
      const { resolve, reject } = this.pending.get(msg.id)
      this.pending.delete(msg.id)
      if (msg.error) reject(new Error(JSON.stringify(msg.error)))
      else resolve(msg.result)
    })
  }
  send(method, params = {}) {
    const id = ++this.id
    this.ws.send(JSON.stringify({ id, method, params }))
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }))
  }
}

async function evalJs(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails))
  return result.result?.value
}

async function shot(cdp, file) {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' })
  await writeFile(file, Buffer.from(data, 'base64'))
}

const server = spawn('python3', ['dev/serve.py'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PORT: String(port) } })
const userData = await mkdtemp(path.join(tmpdir(), 'eaves-chrome-'))
const chrome = spawn('google-chrome', [
  '--headless=new',
  '--no-sandbox',
  '--disable-dev-shm-usage',
  '--enable-webgl',
  '--ignore-gpu-blocklist',
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  `--remote-debugging-port=${debugPort}`,
  `--user-data-dir=${userData}`,
  '--window-size=2560,1440',
  'about:blank',
], { stdio: 'ignore' })

try {
  await waitOk(`http://127.0.0.1:${port}/dev/harness.html`)
  const version = await waitJson(`http://127.0.0.1:${debugPort}/json/version`)
  const browser = new Cdp(new WebSocket(version.webSocketDebuggerUrl))
  await new Promise((resolve, reject) => {
    browser.ws.addEventListener('open', resolve)
    browser.ws.addEventListener('error', reject)
  })
  const { targetId } = await browser.send('Target.createTarget', { url: `http://127.0.0.1:${port}/dev/harness.html?ui=0&live=0&seed=7&w=2560&h=1440` })
  let pageInfo = null
  for (let i = 0; i < 30 && !pageInfo; i++) {
    const list = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()
    pageInfo = list.find((t) => t.id === targetId || (t.type === 'page' && t.url.includes('harness')))
    if (!pageInfo) await wait(150)
  }
  const page = new Cdp(new WebSocket(pageInfo.webSocketDebuggerUrl))
  await new Promise((resolve, reject) => {
    page.ws.addEventListener('open', resolve)
    page.ws.addEventListener('error', reject)
  })
  await page.send('Page.enable')
  await page.send('Runtime.enable')
  await page.send('Emulation.setDeviceMetricsOverride', { width: 2560, height: 1440, deviceScaleFactor: 1, mobile: false })
  for (let i = 0; i < 40; i++) {
    const ready = await evalJs(page, 'Boolean(window.__eaves)')
    if (ready) break
    await wait(150)
  }

  async function frames(name, count, stepExpr) {
    const dir = await mkdtemp(path.join(tmpdir(), `eaves-${name}-`))
    for (let i = 0; i < count; i++) {
      await evalJs(page, stepExpr)
      await shot(page, path.join(dir, `f${String(i).padStart(3, '0')}.png`))
    }
    const mp4 = path.join(outDir, `${name}.mp4`)
    await new Promise((resolve, reject) => {
      const ff = spawn('ffmpeg', ['-y', '-framerate', '12', '-i', path.join(dir, 'f%03d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4], { stdio: 'ignore' })
      ff.on('exit', (code) => code === 0 ? resolve() : reject(new Error(`ffmpeg ${name} exit ${code}`)))
    })
    await rm(dir, { recursive: true, force: true })
  }

  await mkdir(outDir, { recursive: true })
  const heavy = `{ precip:'snow', wind:false, intensity:1, accumulation:1, maxWindow:0.9, maxGround:0.9, droplets:true, ripples:true }`
  await evalJs(page, `window.__eaves.reset(${heavy})`)
  await evalJs(page, 'window.__eaves.advance(28)')
  await frames('snow-accumulate', 24, 'window.__eaves.advance(0.45)')
  await shot(page, path.join(outDir, 'snow-ledges.png'))

  await evalJs(page, `window.__eaves.reset({ precip:'snow', wind:true, windStrength:1, windDir:'right', intensity:1, accumulation:1, maxWindow:0.9, maxGround:0.9 })`)
  await evalJs(page, 'window.__eaves.advance(22)')
  await frames('snow-wind', 18, 'window.__eaves.advance(0.35)')
  await shot(page, path.join(outDir, 'snow-wind.png'))

  await evalJs(page, `window.__eaves.reset({ precip:'rain', wind:false, intensity:1, droplets:true, ripples:true })`)
  await evalJs(page, 'window.__eaves.advance(2.2)')
  await shot(page, path.join(outDir, 'rain-splash.png'))
  await frames('rain-splash', 18, 'window.__eaves.advance(0.07)')

  await evalJs(page, `window.__eaves.reset({ precip:'rain', wind:true, windStrength:1, windDir:'right', intensity:1, droplets:true, ripples:true })`)
  await evalJs(page, 'window.__eaves.advance(2)')
  await shot(page, path.join(outDir, 'rain-wind.png'))
  await frames('rain-wind', 18, 'window.__eaves.advance(0.07)')

  await evalJs(page, `window.__eaves.reset(${heavy})`)
  await evalJs(page, 'window.__eaves.advance(26)')
  await evalJs(page, 'window.__eaves.dispatch()')
  await evalJs(page, 'window.__eaves.advance(1.15)')
  await shot(page, path.join(outDir, 'plow-clearing.png'))
  await frames('plow-clearing', 22, 'window.__eaves.advance(0.14)')

  await evalJs(page, `window.__eaves.reset(${heavy})`)
  await evalJs(page, 'window.__eaves.advance(24)')
  await evalJs(page, 'window.__swipe = 0')
  await frames('mouse-snow', 22, '(() => { const i = (window.__swipe = (window.__swipe || 0) + 1); window.__eaves.pointer(160 + i * 70, 86, 1600, 0); window.__eaves.step(0.05); })()')
  await shot(page, path.join(outDir, 'mouse-snow.png'))

  await evalJs(page, `window.__eaves.reset({ precip:'rain', wind:false, intensity:1, droplets:true, ripples:true })`)
  await evalJs(page, 'window.__eaves.advance(1.1)')
  await evalJs(page, 'window.__swipe = 0')
  await frames('mouse-rain', 20, '(() => { const i = (window.__swipe = (window.__swipe || 0) + 1); window.__eaves.pointer(180 + (i % 10) * 140, 140 + (i % 6) * 90, 900, -60); window.__eaves.step(0.05); })()')
  await shot(page, path.join(outDir, 'mouse-rain.png'))

  const audio = await evalJs(page, `Promise.all([
    window.__eaves.audio({ state:{ precip:'rain', wind:false, intensity:1, volume:1 }, env:{ gust:0.2 }, seconds:1.2 }),
    window.__eaves.audio({ state:{ precip:'snow', wind:true, windStrength:1, volume:1, intensity:0.4 }, env:{ gust:1 }, seconds:1.2 }),
    window.__eaves.audio({ state:{ precip:'snow', wind:true, volume:1, vehicleSound:true, windStrength:0.4, intensity:0.2 }, env:{ gust:0.4, trucks:true }, seconds:1.2 }),
    window.__eaves.audio({ state:{ precip:'none', wind:false, volume:0 }, env:{}, seconds:0.8 })
  ]).then(([rain, wind, engine, silent]) => ({ rain, wind, engine, silent }))`)
  console.log('audio rms', audio)
  if (!(audio.rain > 0.01 && audio.wind > 0.01 && audio.engine > 0.005 && audio.silent < 0.002)) {
    throw new Error(`audio levels look wrong: ${JSON.stringify(audio)}`)
  }

  const { targetId: settingsId } = await browser.send('Target.createTarget', { url: `http://127.0.0.1:${port}/src/panel/index.html?lang=zh&precip=snow&wind=1` })
  let settings = null
  for (let i = 0; i < 30 && !settings; i++) {
    const list = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()
    settings = list.find((t) => t.id === settingsId)
    if (!settings) await wait(150)
  }
  const panel = new Cdp(new WebSocket(settings.webSocketDebuggerUrl))
  await new Promise((resolve, reject) => {
    panel.ws.addEventListener('open', resolve)
    panel.ws.addEventListener('error', reject)
  })
  await panel.send('Page.enable')
  await panel.send('Runtime.enable')
  for (let i = 0; i < 30; i++) {
    const ready = await evalJs(panel, `document.querySelector('.eaves-panel h1')?.textContent || ''`)
    if (ready) break
    await wait(100)
  }
  const height = await evalJs(panel, 'document.body.scrollHeight')
  await panel.send('Emulation.setDeviceMetricsOverride', { width: 420, height: Math.max(780, height), deviceScaleFactor: 1, mobile: false })
  await shot(panel, path.join(outDir, 'settings-zh.png'))
  await evalJs(panel, `document.querySelectorAll('.lang button')[1].click()`)
  await wait(100)
  await shot(panel, path.join(outDir, 'settings-en.png'))
  console.log('captures written to', outDir)
} finally {
  chrome.kill('SIGKILL')
  server.kill('SIGKILL')
  await wait(200)
  await rm(userData, { recursive: true, force: true }).catch(() => {})
}
