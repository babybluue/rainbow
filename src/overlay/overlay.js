import { createAmbience } from '../engine/audio.js'
import { draw } from '../engine/draw.js'
import { advance, createSim, dispatchPlows, melt, peakOf, resize, setConfig, setWindows, step } from '../engine/sim.js'
import { mixGains } from '../engine/weather.js'

const canvas = document.getElementById('c')
const ctx = canvas.getContext('2d', { alpha: true })
const sim = createSim({ width: window.innerWidth, height: window.innerHeight, seed: 11 })
const audio = new AudioContext()
const ambience = createAmbience(audio)

function fit() {
  const dpr = sim.cfg.quality === 'saver' ? 1 : Math.min(2, window.devicePixelRatio || 1)
  canvas.width = Math.floor(window.innerWidth * dpr)
  canvas.height = Math.floor(window.innerHeight * dpr)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  resize(sim, window.innerWidth, window.innerHeight)
}

window.addEventListener('resize', fit)

const api = window.eaves
api.onState((state) => {
  setConfig(sim, state)
  fit()
})
api.onWindows((windows) => setWindows(sim, windows))
api.onCommand((cmd) => {
  if (cmd === 'dispatch') dispatchPlows(sim, { force: true })
  if (cmd === 'melt') melt(sim)
  if (typeof cmd === 'object' && cmd && cmd.type === 'advance') advance(sim, Number(cmd.seconds) || 0)
})

let last = performance.now()
let acc = 0
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000)
  last = now
  const cap = sim.cfg.quality === 'saver' ? 1 / 30 : 1 / 60
  acc += dt
  let stepped = false
  while (acc >= cap) {
    step(sim, cap)
    acc -= cap
    stepped = true
    if (sim.cfg.precip === 'rain' && Math.random() < cap * (4 + sim.cfg.intensity * 18)) ambience.drip()
  }
  if (stepped) {
    ambience.apply(mixGains(sim.cfg, { gust: sim.gust, trucks: sim.trucks.length > 0 }))
    draw(ctx, sim)
  }
  requestAnimationFrame(frame)
}

const state = await api.getState()
setConfig(sim, state)
fit()
audio.resume()
requestAnimationFrame(frame)

setInterval(() => {
  let depth = peakOf(sim.ground)
  for (const ledge of sim.ledges.values()) depth = Math.max(depth, peakOf(ledge))
  api.activity({ trucks: sim.trucks.length, depth: Math.round(depth) })
}, 700)
