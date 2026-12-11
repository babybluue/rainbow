// Drives Frostline's snow ledges, flakes and plow, plus Eaves rain.
// The snow, flake and plow implementations live in ./fl (MIT, see NOTICE-FROSTLINE).
import { Plow } from './fl/plow.js'
import { Particles, T } from './fl/particles.js'
import { CELL, Ledges } from './fl/roofs.js'
import { activeWind, plowPixelsPerSec, sanitize } from './weather.js'

function spill(sim, roof, lx, mass, side) {
  if (mass < 0.3) return
  sim.P.clump(roof.x + lx + side * 1.5, roof.baseY(lx) - 2, side * (20 + Math.random() * 40), -20, mass, 0)
}

function syncGeom(sim, dt) {
  const cfg = sim.cfg
  sim.L.sync(sim.windows, dt, {
    W: sim.w,
    H: sim.h,
    topLimit: 0,
    radius: 8,
    maxWindowSnow: 16 + cfg.maxWindow * 38,
    maxGroundSnow: 18 + cfg.maxGround * 78,
    onSpill: (roof, lx, mass, side) => spill(sim, roof, lx, mass, side),
  })
}

export function createSim({ width, height, seed = 1 }) {
  const L = new Ledges()
  const P = new Particles(12000)
  const sim = {
    w: width,
    h: height,
    seed,
    L,
    ledges: L.roofs,
    ground: L.ground,
    P,
    plows: [],
    trucks: [],
    flakes: [],
    rains: [],
    drips: [],
    clumps: [],
    fx: [],
    windows: [],
    cfg: sanitize({}),
    windX: 0,
    gust: 0,
    t: 0,
    cursor: null,
    stats: { splashes: 0, drips: 0, powder: 0, dumps: 0 },
    spawnAcc: [0, 0, 0],
    spawnRain: 0,
    melting: 0,
    _cursorSample: null,
  }
  const powder = P.powder.bind(P)
  P.powder = (...args) => {
    sim.stats.powder++
    return powder(...args)
  }
  const clump = P.clump.bind(P)
  P.clump = (x, y, vx, vy, mass, z) => {
    sim.stats.dumps++
    sim.clumps.push({ x, y, vx, vy, r: Math.min(6, 1.2 + Math.sqrt(Math.max(0, mass)) * 0.35), z: z || 0 })
    if (sim.clumps.length > 100) sim.clumps.splice(0, sim.clumps.length - 100)
    return clump(x, y, vx, vy, mass, z)
  }
  syncGeom(sim, 0)
  return sim
}

export function resize(sim, w, h) {
  sim.w = w
  sim.h = h
  syncGeom(sim, 0)
}

export function setConfig(sim, cfg) {
  sim.cfg = sanitize(cfg)
  syncGeom(sim, 0)
}

export function setWindows(sim, windows) {
  sim.windows = windows.map((src, z) => ({
    id: src.id,
    x: src.x,
    y: src.y,
    w: src.w,
    h: src.h,
    z: src.z ?? z,
  }))
}

export function setCursor(sim, cursor, now = globalThis.performance ? globalThis.performance.now() : Date.now()) {
  if (!cursor || !Number.isFinite(cursor.x) || !Number.isFinite(cursor.y)) {
    sim.cursor = null
    sim._cursorSample = null
    return
  }
  if (Number.isFinite(cursor.vx) && Number.isFinite(cursor.vy)) {
    sim.cursor = { x: cursor.x, y: cursor.y, vx: cursor.vx, vy: cursor.vy }
    sim._cursorSample = { x: cursor.x, y: cursor.y, t: now }
    return
  }
  const prev = sim._cursorSample
  let vx = 0
  let vy = 0
  if (prev) {
    const dt = Math.max(0.008, (now - prev.t) / 1000)
    vx = (cursor.x - prev.x) / dt
    vy = (cursor.y - prev.y) / dt
    if (sim.cursor) {
      vx = sim.cursor.vx * 0.35 + vx * 0.65
      vy = sim.cursor.vy * 0.35 + vy * 0.65
    }
  }
  sim._cursorSample = { x: cursor.x, y: cursor.y, t: now }
  sim.cursor = { x: cursor.x, y: cursor.y, vx, vy }
}

function updateWind(sim, dt) {
  const w = activeWind(sim.cfg)
  sim.t += dt
  if (!w.on) {
    sim.windX *= Math.exp(-dt * 3)
    sim.gust = 0
    return
  }
  let sign = Math.sin(sim.t * 0.17)
  if (w.dir === 'left') sign = -1
  else if (w.dir === 'right') sign = 1
  else sign = Math.sign(sign) || 1
  sim.gust = Math.max(0.15, 0.55 + 0.45 * Math.sin(sim.t * 1.15))
  const target = sign * w.strength * (52 + 78 * sim.gust)
  sim.windX += (target - sim.windX) * Math.min(1, dt * 1.8)
}

function meltStep(sim, dt) {
  let k = 0
  const fast = sim.melting > 0
  if (fast) {
    k = Math.min(0.5, dt * 1.8)
    sim.melting -= dt
  } else if (sim.cfg.precip === 'rain' && sim.cfg.meltInRain) {
    k = dt * (0.35 + sim.cfg.intensity * 0.9) * 0.16
  }
  if (k <= 0) return
  const shrink = (roof) => {
    const h = roof.h
    for (let i = 0; i < h.length; i++) {
      h[i] *= 1 - k
      if (fast && h[i] < 0.4) h[i] = 0
    }
  }
  for (const roof of sim.L.roofs.values()) shrink(roof)
  shrink(sim.L.ground)
  if (fast) sim.plows = []
}

function spawnSnow(sim, dt) {
  const cfg = sim.cfg
  if (cfg.precip !== 'snow' || cfg.intensity <= 0.01) return
  const mul = cfg.quality === 'saver' ? 0.45 : 1
  const af = (sim.w * sim.h) / (1512 * 982)
  const I = cfg.intensity * mul
  const wind = sim.windX
  const targets = [
    cfg.quality === 'saver' ? 0 : 480 * I * af,
    560 * I * af,
    I > 0.8 ? 14 * I * af : 0,
  ]
  const speeds = [37, 75, 205]
  for (let layer = 0; layer < 3; layer++) {
    if (targets[layer] <= 0.5) continue
    const life = (sim.h + 60) / speeds[layer]
    const drift = Math.max(-sim.w, Math.min(sim.w, wind * (sim.h / speeds[layer]) * (layer === 0 ? 0.45 : layer === 1 ? 1 : 1.7)))
    const x0 = Math.min(0, -drift) - 50
    const x1 = Math.max(sim.w, sim.w - drift) + 50
    sim.spawnAcc[layer] += (targets[layer] / life) * dt * ((x1 - x0) / Math.max(1, sim.w))
    while (sim.spawnAcc[layer] >= 1) {
      sim.spawnAcc[layer] -= 1
      if (sim.P.counts[layer] > targets[layer] * 1.7) continue
      sim.P.flake(layer, x0, x1)
    }
  }
}

function pushFx(sim, fx) {
  sim.fx.push(fx)
  if (sim.fx.length > 500) sim.fx.splice(0, sim.fx.length - 500)
}

function splash(sim, x, y, kind) {
  sim.stats.splashes++
  pushFx(sim, { kind: 'splash', x, y, age: 0, life: 0.32, r: kind === 'ground' ? 6 : 4 })
  if (sim.cfg.ripples && Math.random() < 0.55) {
    pushFx(sim, { kind: 'ripple', x, y: y + 1, age: 0, life: 0.9, r: 3 })
  }
  const n = kind === 'ground' ? 5 : 3
  for (let i = 0; i < n; i++) {
    const side = Math.random() < 0.5 ? -1 : 1
    pushFx(sim, {
      kind: 'bit',
      x,
      y,
      vx: side * (40 + Math.random() * 140) + sim.windX * 0.4,
      vy: -(50 + Math.random() * 160),
      age: 0,
      life: 0.28 + Math.random() * 0.16,
      r: 0.8 + Math.random() * 1.2,
    })
  }
}

function spawnDrip(sim, win, x, y) {
  if (!sim.cfg.droplets || sim.drips.length > 36) {
    splash(sim, x, y, 'sill')
    return
  }
  let onWin = 0
  for (const d of sim.drips) if (d.win && d.win.id === win.id) onWin++
  if (onWin > 8) {
    splash(sim, x, y, 'sill')
    return
  }
  sim.stats.drips++
  sim.drips.push({
    win,
    x,
    y: Math.max(win.y + 8, y),
    w: 2.2 + Math.random() * 1.2,
    vy: 50 + Math.random() * 55,
    phase: Math.random() * Math.PI * 2,
    trail: [],
    age: 0,
    stick: 0.05 + Math.random() * 0.18,
  })
}

function nudge(sim, p, dt, scale) {
  const cur = sim.cursor
  if (!cur) return
  const dx = p.x - cur.x
  const dy = p.y - cur.y
  const R = 130
  const d2 = dx * dx + dy * dy
  if (d2 >= R * R) return
  const d = Math.sqrt(d2) + 0.001
  const k = (1 - d / R) ** 2
  p.ex += (cur.vx * 0.9 * k + (dx / d) * 340 * k) * dt * 6 * scale
  p.ey += (cur.vy * 0.45 * k + (dy / d) * 220 * k) * dt * 6 * scale
}

function stepRain(sim, dt) {
  const cfg = sim.cfg
  if (cfg.precip !== 'rain') {
    if (sim.rains.length) sim.rains = []
    if (sim.drips.length) sim.drips = []
    return
  }
  const cap = cfg.quality === 'saver' ? 200 : cfg.quality === 'smooth' ? 760 : 480
  const rate = cfg.intensity * (sim.w / 1280) * 420
  sim.spawnRain += rate * dt
  while (sim.spawnRain >= 1 && sim.rains.length < cap) {
    sim.spawnRain -= 1
    const roll = Math.random()
    const layer = roll < 0.28 ? 0 : roll > 0.86 ? 2 : 1
    const along = sim.windX * (layer === 0 ? 4 : 8)
    sim.rains.push({
      x: Math.random() * sim.w - along * 0.15,
      y: -16 - Math.random() * 80,
      vx: along,
      vy: (layer === 0 ? 480 : layer === 2 ? 1080 : 760) + Math.random() * 240,
      len: layer === 0 ? 16 + Math.random() * 14 : layer === 2 ? 26 + Math.random() * 20 : 20 + Math.random() * 18,
      w: layer === 2 ? 1.8 + Math.random() * 0.6 : 0.9 + Math.random() * 0.55,
      layer,
      ex: 0,
      ey: 0,
    })
  }
  const gust = 0.78 + 0.22 * Math.sin(sim.t * 2.6)
  const drag = Math.exp(-2.4 * dt)
  const next = []
  for (const d of sim.rains) {
    d.ex *= drag
    d.ey *= drag
    if (d.layer !== 0) nudge(sim, d, dt, d.layer === 2 ? 1.2 : 0.85)
    const target = sim.windX * (d.layer === 0 ? 4.2 : 8.2) * gust
    d.vx += (target + d.ex - d.vx) * Math.min(1, dt * 3)
    d.vy += d.ey * 0.25
    const ny = d.y + d.vy * dt
    const nx = d.x + d.vx * dt
    if (d.layer !== 0) {
      const hit = sim.L.hit(nx, d.y, ny)
      if (hit) {
        const onWindow = hit.roof.kind === 'window'
        const win = onWindow
          ? sim.windows.find((w) => w.id === hit.roof.id) || { id: hit.roof.id, x: hit.roof.x, y: hit.roof.y, w: hit.roof.w, h: hit.roof.winH, z: hit.roof.z }
          : null
        if (onWindow && Math.random() < 0.55) spawnDrip(sim, win, hit.roof.x + hit.lx, hit.sy + 3)
        else splash(sim, hit.roof.x + hit.lx, hit.sy, onWindow ? 'sill' : 'ground')
        continue
      }
    }
    d.x = nx
    d.y = ny
    if (d.y < sim.h + 40 && d.x > -220 && d.x < sim.w + 220) next.push(d)
  }
  sim.rains = next
}

function stepDrips(sim, dt) {
  const cur = sim.cursor
  const swipe = cur ? Math.hypot(cur.vx, cur.vy) : 0
  const next = []
  for (const d of sim.drips) {
    if (cur && swipe > 90) {
      const dx = d.x - cur.x
      const dy = d.y - cur.y
      if (dx * dx + dy * dy < 38 * 38) {
        splash(sim, d.x, d.y, 'sill')
        continue
      }
    }
    const win = sim.windows.find((w) => w.id === d.win.id) || d.win
    d.age += dt
    const stuck = d.age < (d.stick || 0)
    if (!stuck) d.y += d.vy * dt
    d.x += Math.sin(sim.t * 1.4 + d.phase) * (stuck ? 4 : 10) * dt + sim.windX * 0.08 * dt
    if (d.x < win.x + 6) d.x = win.x + 6
    if (d.x > win.x + win.w - 6) d.x = win.x + win.w - 6
    if (!stuck) {
      d.trail.push(d.x, d.y)
      if (d.trail.length > 8) d.trail.splice(0, d.trail.length - 8)
    }
    if (d.y >= win.y + win.h - 4) {
      splash(sim, d.x, win.y + win.h - 2, 'ground')
      continue
    }
    if (d.age < 7) next.push(d)
  }
  sim.drips = next
}

function stepFx(sim, dt) {
  const next = []
  for (const p of sim.fx) {
    p.age += dt
    if (p.vx) p.x += p.vx * dt
    if (p.vy) {
      p.y += p.vy * dt
      if (p.kind === 'bit') p.vy += 520 * dt
    }
    if (p.age < p.life) next.push(p)
  }
  sim.fx = next
}

function brushSnow(sim) {
  const cur = sim.cursor
  if (!cur) return
  const sp = Math.hypot(cur.vx, cur.vy)
  if (sp < 260) return
  const frac = Math.min(0.96, (sp - 260) / 700)
  const all = sim.L.list.concat([sim.L.ground])
  for (const roof of all) {
    if (!(roof.peak > 0.3)) continue
    const lx = cur.x - roof.x
    if (lx < 0 || lx > roof.w) continue
    const syf = roof.surfaceY(lx)
    const by = roof.baseY(lx)
    if (cur.y < syf - 8 || cur.y > by + 6) continue
    if (roof.kind === 'window' && sim.L.occluded(cur.x, cur.y, roof.z)) continue
    const m = roof.scoop(lx - 22, lx + 22, frac)
    if (m > 0.25) {
      sim.P.clump(cur.x, syf - 2, cur.vx * 0.5, Math.min(-30, cur.vy * 0.35 - 110), m, 0)
      sim.P.powder(cur.x, syf - 2, cur.vx * 0.25, -70, 100, 5, 0)
    }
    return
  }
}

function mirrorFlakes(sim) {
  const P = sim.P
  const scale = [0.45, 1, 1.7]
  const out = []
  for (let i = 0; i < P.n; i++) {
    const type = P.type[i]
    if (type > T.NEAR) continue
    out.push({
      x: P.x[i],
      y: P.y[i],
      vx: sim.windX * scale[type],
      r: P.size[i],
      layer: type,
    })
  }
  sim.flakes = out
}

export function dispatchPlows(sim, opts = {}) {
  const force = !!opts.force
  const speed = Math.max(180, plowPixelsPerSec(sim.cfg) + 40)
  const roofs = sim.L.list.concat([sim.L.ground])
  for (const roof of roofs) {
    if (roof.w < 96) continue
    if (sim.plows.some((p) => p.roof === roof)) continue
    if (!force && (roof.mass || 0) < 14) continue
    const ground = roof.kind === 'ground'
    const scale = ground ? 1.85 : 1.05
    sim.plows.push(new Plow(roof, { dir: 1, scale, delay: 0, speed }))
  }
  sim.trucks = sim.plows
}

export function melt(sim) {
  sim.melting = 3.2
  for (let i = sim.P.n - 1; i >= 0; i--) {
    if (sim.P.type[i] <= T.NEAR) sim.P.kill(i)
  }
  sim.flakes = []
  sim.clumps = []
}

export function step(sim, dt) {
  dt = Math.min(0.05, Math.max(0, dt))
  if (dt === 0) return
  updateWind(sim, dt)
  syncGeom(sim, dt)
  meltStep(sim, dt)
  if (sim.cfg.precip !== 'snow') {
    for (let i = sim.P.n - 1; i >= 0; i--) {
      if (sim.P.type[i] <= T.NEAR) sim.P.kill(i)
    }
  }
  spawnSnow(sim, dt)
  stepRain(sim, dt)
  brushSnow(sim)
  sim.P.step(dt, {
    W: sim.w,
    H: sim.h,
    t: sim.t,
    wind: sim.windX,
    ledges: sim.L,
    cursor: sim.cursor,
    cursorOn: !!sim.cursor,
    depositMul: 3 + 14 * sim.cfg.accumulation,
  })
  stepDrips(sim, dt)
  const onSpill = (roof, lx, mass, side) => spill(sim, roof, lx, mass, side)
  for (const roof of sim.L.list) roof.relax(dt, onSpill)
  sim.L.ground.relax(dt, onSpill)
  for (const plow of sim.plows) plow.update(dt, sim.P, sim.L)
  if (sim.plows.some((p) => p.done)) sim.plows = sim.plows.filter((p) => !p.done)
  sim.trucks = sim.plows
  stepFx(sim, dt)
  mirrorFlakes(sim)
}

export function advance(sim, seconds) {
  let left = Math.max(0, seconds)
  while (left > 0) {
    const dt = Math.min(0.05, left)
    step(sim, dt)
    left -= dt
  }
}

export function ledgeById(sim, id) {
  if (id === 'ground') return sim.ground
  return sim.L.roofs.get(id) || null
}

export function massOf(ledge) {
  if (!ledge) return 0
  let m = 0
  const h = ledge.h
  for (let i = 0; i < h.length; i++) m += h[i]
  return m * CELL
}

export function peakOf(ledge) {
  if (!ledge) return 0
  let m = 0
  const h = ledge.h
  for (let i = 0; i < h.length; i++) if (h[i] > m) m = h[i]
  return m
}

export { CELL }
