import { draw } from '../src/engine/draw.js'
import { advance, createSim, dispatchPlows, ledgeById, massOf, melt, peakOf, setConfig, setCursor, setWindows, step } from '../src/engine/sim.js'
import { measure } from '../src/engine/audio.js'
import { sanitize, togglePrecip } from '../src/engine/weather.js'
import { mountPanel } from '../src/panel/mount.js'

const params = new URLSearchParams(location.search)
const W = Number(params.get('w')) || 1280
const H = Number(params.get('h')) || 720
const desk = document.getElementById('desk').getContext('2d')
const fx = document.getElementById('fx')
const sim = createSim({ width: W, height: H, seed: Number(params.get('seed') || 7) })

const sx = W / 1280
const sy = H / 720
const windows = [
  { id: 'browser', x: 72 * sx, y: 48 * sy, w: 560 * sx, h: 360 * sy, title: '浏览器', accent: '#3c7cb8' },
  { id: 'notes', x: 700 * sx, y: 72 * sy, w: 500 * sx, h: 420 * sy, title: '记事本', accent: '#3e8f62' },
  { id: 'files', x: 160 * sx, y: 460 * sy, w: 520 * sx, h: 210 * sy, title: '文件资源管理器', accent: '#c4893a' },
]
const stage = document.getElementById('stage')
stage.style.width = W + 'px'
stage.style.height = H + 'px'
for (const id of ['desk', 'fx']) {
  const node = document.getElementById(id)
  node.width = W
  node.height = H
  node.style.width = W + 'px'
  node.style.height = H + 'px'
}
if (params.get('ui') === '0') {
  document.body.style.width = W + 'px'
  document.body.style.height = H + 'px'
}

let state = sanitize({
  precip: 'snow',
  intensity: 0.85,
  accumulation: 0.9,
  maxWindow: 0.8,
  maxGround: 0.8,
  snowWindStrength: 0.9,
  rainWindStrength: 0.9,
  volume: 0.8,
})

function sync() {
  setConfig(sim, state)
  setWindows(sim, windows.map(({ id, x, y, w, h }) => ({ id, x, y, w, h })))
}

function desktop() {
  const g = desk.createLinearGradient(0, 0, 0, H)
  g.addColorStop(0, '#2a3d55')
  g.addColorStop(1, '#141b27')
  desk.fillStyle = g
  desk.fillRect(0, 0, W, H)
  desk.fillStyle = 'rgba(255,255,255,0.04)'
  desk.beginPath()
  desk.arc(180, 120, 160, 0, Math.PI * 2)
  desk.fill()
  for (const w of windows) {
    desk.fillStyle = 'rgba(0,0,0,0.35)'
    desk.fillRect(w.x + 8, w.y + 10, w.w, w.h)
    desk.fillStyle = '#243140'
    desk.fillRect(w.x, w.y, w.w, 28)
    desk.fillStyle = w.accent
    desk.fillRect(w.x, w.y, 4, 28)
    desk.fillStyle = '#d5e2ee'
    desk.font = '13px "WenQuanYi Micro Hei", "Microsoft YaHei", sans-serif'
    desk.fillText(w.title, w.x + 14, w.y + 19)
    desk.fillStyle = '#1a2330'
    desk.fillRect(w.x, w.y + 28, w.w, w.h - 28)
    desk.fillStyle = '#2c3b4d'
    for (let i = 0; i < 4; i++) desk.fillRect(w.x + 16, w.y + 48 + i * 22, w.w * (0.45 + (i % 3) * 0.12), 8)
  }
  desk.fillStyle = '#121820'
  desk.fillRect(0, H - 40, W, 40)
  desk.fillStyle = '#9fb0c4'
  desk.font = '13px "WenQuanYi Micro Hei", sans-serif'
  desk.fillText('开始', 16, H - 16)
}

function render() {
  desktop()
  draw(fx, sim)
}

function listenersOf() {
  const set = new Set()
  return {
    add: (fn) => set.add(fn),
    fire: () => { for (const fn of set) fn(state) },
  }
}
const listeners = listenersOf()
let onActivity = null

function publish() {
  sync()
  listeners.fire()
  if (onActivity) {
    let depth = peakOf(sim.ground)
    for (const ledge of sim.ledges.values()) depth = Math.max(depth, peakOf(ledge))
    onActivity({ trucks: sim.trucks.length, depth: Math.round(depth) })
  }
}

mountPanel(document.getElementById('dock'), {
  getState: () => state,
  subscribe(fn) {
    listeners.add(fn)
    fn(state)
    return () => {}
  },
  toggle(key) {
    state = togglePrecip(state, key)
    publish()
  },
  patch(partial) {
    state = sanitize({ ...state, ...partial })
    publish()
  },
  command(cmd) {
    if (cmd === 'dispatch') dispatchPlows(sim, { force: true })
    if (cmd === 'melt') melt(sim)
    publish()
    render()
  },
  subscribeActivity(fn) { onActivity = fn },
})

const SCENES = {
  snow: { precip: 'snow', snowWind: false, intensity: 0.9, accumulation: 1 },
  rain: { precip: 'rain', rainWind: false, intensity: 0.9, droplets: true, ripples: true },
  'rain-wind': { precip: 'rain', rainWind: true, intensity: 0.92, rainWindStrength: 1, rainWindDir: 'right' },
  'snow-wind': { precip: 'snow', snowWind: true, intensity: 0.9, snowWindStrength: 1, snowWindDir: 'right', accumulation: 1 },
  plow: { precip: 'snow', snowWind: false, intensity: 1, accumulation: 1, maxWindow: 0.85, maxGround: 0.85 },
}

function prepare(name) {
  const scene = SCENES[name]
  if (!scene) return
  state = sanitize({ ...state, ...scene })
  sim.flakes = []
  sim.rains = []
  sim.drips = []
  sim.fx = []
  sim.trucks = []
  sim.clumps = []
  for (const ledge of sim.ledges.values()) ledge.h.fill(0)
  sim.ground.h.fill(0)
  sync()
  if (name === 'snow' || name === 'snow-wind') advance(sim, 12)
  if (name === 'rain' || name === 'rain-wind') advance(sim, 1.4)
  if (name === 'plow') {
    advance(sim, 12)
    state = sanitize({ ...state, intensity: 0.2 })
    sync()
    dispatchPlows(sim, { force: true })
    advance(sim, 2.3)
  }
  publish()
  render()
}

let last = performance.now()
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000)
  last = now
  if (params.get('live') !== '0') {
    step(sim, dt)
    if (onActivity && sim.trucks.length) publish()
  }
  render()
  requestAnimationFrame(loop)
}

sync()
if (params.get('ui') === '0') document.body.className = 'shot'
const scene = params.get('scene')
if (scene) prepare(scene)
else render()
if (params.get('live') !== '0' && !scene) requestAnimationFrame(loop)
if (scene && params.get('live') === '1') requestAnimationFrame(loop)

let drag = null
function stagePoint(event) {
  const r = stage.getBoundingClientRect()
  return {
    x: (event.clientX - r.left) * (W / r.width),
    y: (event.clientY - r.top) * (H / r.height),
  }
}
stage.addEventListener('pointerdown', (event) => {
  const p = stagePoint(event)
  setCursor(sim, p)
  for (let i = windows.length - 1; i >= 0; i--) {
    const w = windows[i]
    if (p.x >= w.x && p.x <= w.x + w.w && p.y >= w.y && p.y <= w.y + w.h) {
      drag = { w, dx: p.x - w.x, dy: p.y - w.y }
      windows.splice(i, 1)
      windows.push(w)
      break
    }
  }
})
window.addEventListener('pointermove', (event) => {
  const p = stagePoint(event)
  if (p.x >= -20 && p.x <= W + 20 && p.y >= -20 && p.y <= H + 20) setCursor(sim, p)
  else setCursor(sim, null)
  if (!drag) return
  drag.w.x = Math.round(p.x - drag.dx)
  drag.w.y = Math.round(p.y - drag.dy)
  sync()
})
window.addEventListener('pointerup', () => { drag = null })

window.__eaves = {
  reset(partial) {
    const next = { ...state, ...(partial || {}) }
    if (partial && partial.wind !== undefined && partial.snowWind === undefined && partial.rainWind === undefined) {
      delete next.snowWind
      delete next.rainWind
      delete next.snowWindStrength
      delete next.rainWindStrength
      delete next.snowWindDir
      delete next.rainWindDir
    }
    state = sanitize(next)
    sim.flakes = []
    sim.rains = []
    sim.drips = []
    sim.fx = []
    sim.trucks = []
    sim.clumps = []
    for (const ledge of sim.ledges.values()) ledge.h.fill(0)
    sim.ground.h.fill(0)
    sync()
    render()
  },
  prepare,
  step(dt) { step(sim, dt); render() },
  advance(sec) { advance(sim, sec); render() },
  dispatch() { dispatchPlows(sim, { force: true }); render() },
  draw: render,
  pointer(x, y, vx, vy) {
    setCursor(sim, { x, y, vx, vy })
  },
  stats() {
    return {
      splashes: sim.stats.splashes,
      drips: sim.stats.drips,
      powder: sim.stats.powder,
      dumps: sim.stats.dumps,
      flakes: sim.flakes.length,
      rains: sim.rains.length,
      trucks: sim.trucks.length,
      windX: sim.windX,
      browser: massOf(ledgeById(sim, 'browser') || { h: new Float32Array() }),
      ground: massOf(sim.ground),
    }
  },
  audio: (cfg) => measure(cfg.state || state, cfg.env || {}, cfg.seconds || 1.2),
}
