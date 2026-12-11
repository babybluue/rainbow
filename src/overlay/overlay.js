import { createAmbience } from '../engine/audio.js'
import { draw } from '../engine/draw.js'
import { advance, createSim, dispatchPlows, melt, peakOf, resize, setConfig, setCursor, setWindows, step } from '../engine/sim.js'
import { mixGains } from '../engine/weather.js'

const canvas = document.getElementById('c')
const params = new URLSearchParams(location.search)
const sim = createSim({ width: window.innerWidth, height: window.innerHeight, seed: 11 })
const audioOn = params.get('audio') !== '0'
const audio = audioOn ? new AudioContext() : null
const ambience = audio ? createAmbience(audio) : null

function fit() {
  resize(sim, window.innerWidth, window.innerHeight)
}

window.addEventListener('resize', fit)

const api = window.eaves
api.onState((state) => {
  setConfig(sim, state)
  fit()
})
api.onWindows((payload) => {
  const windows = Array.isArray(payload) ? payload : payload.windows || []
  setWindows(sim, windows)
  if (!Array.isArray(payload)) setCursor(sim, payload.cursor)
})
api.onCommand((cmd) => {
  if (cmd === 'dispatch') dispatchPlows(sim, { force: true })
  if (cmd === 'melt') melt(sim)
  if (typeof cmd === 'object' && cmd && cmd.type === 'advance') advance(sim, Number(cmd.seconds) || 0)
})

let last = performance.now()
let acc = 0
function frame(now) {
  if (api.sample) {
    const live = api.sample()
    if (live) {
      setWindows(sim, live.windows)
      setCursor(sim, live.cursor)
    }
  }
  const dt = Math.min(0.05, (now - last) / 1000)
  last = now
  const cap = sim.cfg.quality === 'saver' ? 1 / 30 : 1 / 60
  acc += dt
  let stepped = false
  while (acc >= cap) {
    step(sim, Math.min(cap, acc))
    acc -= cap
    stepped = true
    if (ambience && sim.cfg.precip === 'rain' && Math.random() < cap * (3 + sim.cfg.intensity * 14)) ambience.drip()
    if (acc > 0.25) acc = 0
  }
  if (stepped) {
    if (ambience) ambience.apply(mixGains(sim.cfg, { gust: sim.gust, trucks: sim.trucks.length > 0 }))
    draw(canvas, sim)
  }
  requestAnimationFrame(frame)
}

const state = await api.getState()
setConfig(sim, state)
fit()
if (audio) audio.resume()
requestAnimationFrame(frame)

setInterval(() => {
  let depth = peakOf(sim.ground)
  for (const ledge of sim.ledges.values()) depth = Math.max(depth, peakOf(ledge))
  api.activity({ trucks: sim.trucks.length, depth: Math.round(depth) })
}, 700)
