import { activeWind, plowPixelsPerSec, sanitize } from './weather.js'

const CELL = 4

export function mulberry32(seed) {
  let a = seed >>> 0
  return function rand() {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function makeLumps(n, seed) {
  const a = seed * 1.7
  const b = seed * 3.1
  const c = seed * 0.7
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    out[i] = 0.11 * Math.sin(i * 0.061 + a) + 0.075 * Math.sin(i * 0.167 + b) + 0.04 * Math.sin(i * 0.43 + c) + 0.022 * Math.sin(i * 1.13 + a * 2)
  }
  return out
}

function makeDrips(n, seed) {
  const out = new Float32Array(n)
  let i = 0
  let k = Math.abs(Math.floor(seed * 1000)) % 233280
  while (i < n) {
    k = (k * 9301 + 49297) % 233280
    const len = 7 + Math.floor((k / 233280) * 9)
    const depth = 0.45 + 0.55 * ((k * 7) % 1000) / 1000
    for (let j = 0; j < len && i < n; j++, i++) {
      const u = (j + 0.5) / len
      out[i] = depth * Math.sqrt(Math.max(0, Math.sin(u * Math.PI)))
    }
  }
  return out
}

function makeLedge(id, kind, rand) {
  return {
    id,
    kind,
    x: 0,
    y: 0,
    w: 0,
    winH: 0,
    z: kind === 'ground' ? 9999 : 0,
    maxH: 28,
    h: new Float32Array(0),
    lump: new Float32Array(0),
    drip: new Float32Array(0),
    drop: new Float32Array(0),
    seed: rand() * 40 + 0.2,
    radius: kind === 'window' ? 8 : 0,
    slope: kind === 'ground' ? 0.42 : 1.05,
    spillL: 0,
    spillR: 0,
    _plow: null,
  }
}

function cornerDrop(ledge, lx) {
  const r = Math.min(ledge.radius || 0, ledge.w / 4)
  if (r <= 0) return 0
  let d = 0
  if (lx < r) d = r - Math.sqrt(Math.max(0, r * r - (r - lx) * (r - lx)))
  else if (lx > ledge.w - r) {
    const e = lx - (ledge.w - r)
    d = r - Math.sqrt(Math.max(0, r * r - e * e))
  }
  return d
}

function ensureWidth(ledge, w) {
  const n = Math.max(2, Math.floor(w / CELL) + 1)
  if (ledge.h.length !== n) {
    const next = new Float32Array(n)
    next.set(ledge.h.subarray(0, Math.min(n, ledge.h.length)))
    ledge.h = next
    ledge.lump = makeLumps(n, ledge.seed)
    ledge.drip = makeDrips(n, ledge.seed + 1.7)
    ledge.drop = new Float32Array(n)
  }
  ledge.w = w
  const drop = ledge.drop
  if (drop.length === n) {
    for (let i = 0; i < n; i++) drop[i] = cornerDrop(ledge, Math.min(w, i * CELL))
  }
}

export function massOf(ledge) {
  let m = 0
  const h = ledge.h
  for (let i = 0; i < h.length; i++) m += h[i]
  return m * CELL
}

export function peakOf(ledge) {
  let m = 0
  const h = ledge.h
  for (let i = 0; i < h.length; i++) if (h[i] > m) m = h[i]
  return m
}

function heightAt(ledge, lx) {
  if (ledge.h.length === 0) return 0
  const f = lx / CELL
  const i = Math.floor(f)
  if (i < 0 || i >= ledge.h.length) return 0
  if (i === ledge.h.length - 1) return ledge.h[i]
  const t = f - i
  return ledge.h[i] * (1 - t) + ledge.h[i + 1] * t
}

function deposit(ledge, lx, amount) {
  if (amount <= 0 || ledge.maxH <= 0.4 || ledge.h.length === 0) return
  const r = 12
  const i0 = Math.max(0, Math.floor((lx - r) / CELL))
  const i1 = Math.min(ledge.h.length - 1, Math.ceil((lx + r) / CELL))
  let wsum = 0
  for (let i = i0; i <= i1; i++) wsum += Math.max(0, 1 - Math.abs(i * CELL - lx) / r)
  if (wsum <= 0) return
  const h = ledge.h
  for (let i = i0; i <= i1; i++) {
    const w = Math.max(0, 1 - Math.abs(i * CELL - lx) / r)
    h[i] = Math.min(ledge.maxH, h[i] + (amount * w) / wsum)
  }
}

function clampHeights(ledge) {
  const h = ledge.h
  for (let i = 0; i < h.length; i++) if (h[i] > ledge.maxH) h[i] = ledge.maxH
}

function relax(ledge) {
  const h = ledge.h
  const n = h.length
  if (n < 2) return
  const drop = ledge.drop
  const step = ledge.slope * CELL
  const plow = ledge._plow
  let wall0 = -1
  let wall1 = -1
  if (plow) {
    const reach = 22 * plow.scale
    const rear = plow.x - plow.dir * reach
    const front = plow.x + plow.dir * (34 * plow.scale + 22)
    wall0 = Math.floor(Math.min(rear, front) / CELL)
    wall1 = Math.ceil(Math.max(rear, front) / CELL)
  }
  const passes = ledge.kind === 'ground' ? 3 : 2
  for (let p = 0; p < passes; p++) {
    for (let i = 0; i < n - 1; i++) {
      const j = i + 1
      if ((i >= wall0 && i <= wall1) || (j >= wall0 && j <= wall1)) continue
      const si = h[i] - (drop[i] || 0)
      const sj = h[j] - (drop[j] || 0)
      const bias = ((ledge.lump[i] || 0) - (ledge.lump[j] || 0)) * (ledge.kind === 'ground' ? 0.4 : 0.7)
      const diff = si - sj - bias
      if (diff > step && h[i] > 0) {
        const m = Math.min(h[i], (diff - step) * 0.34)
        h[i] -= m
        h[j] += m
      } else if (-diff > step && h[j] > 0) {
        const m = Math.min(h[j], (-diff - step) * 0.34)
        h[j] -= m
        h[i] += m
      }
    }
  }
  const smooth = ledge.kind === 'ground' ? 0.16 : 0.11
  if (!ledge.flux || ledge.flux.length < n) ledge.flux = new Float32Array(n)
  const flux = ledge.flux
  for (let i = 0; i < n - 1; i++) {
    flux[i] = i >= wall0 - 1 && i <= wall1 ? 0 : smooth * (h[i] - h[i + 1])
  }
  for (let i = 0; i < n - 1; i++) {
    h[i] -= flux[i]
    h[i + 1] += flux[i]
    if (h[i] < 0) h[i] = 0
  }
  if (h[n - 1] < 0) h[n - 1] = 0
  if (ledge.kind === 'window') {
    const hold = 2.4
    if (h[0] > hold) {
      ledge.spillL += h[0] - hold
      h[0] = hold
    }
    if (h[n - 1] > hold) {
      ledge.spillR += h[n - 1] - hold
      h[n - 1] = hold
    }
  } else {
    h[0] = Math.min(h[0], h[1])
    h[n - 1] = Math.min(h[n - 1], h[n - 2])
  }
}

function limits(quality) {
  if (quality === 'saver') return { flakes: 160, rain: 190 }
  if (quality === 'smooth') return { flakes: 640, rain: 700 }
  return { flakes: 380, rain: 460 }
}

function occluded(sim, x, y, z) {
  const ws = sim.windows
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i]
    if (w.z >= z) break
    if (x >= w.x && x <= w.x + w.w && y >= w.y && y <= w.y + w.h) return true
  }
  return false
}

function crossH(x0, y0, x1, y1, sy, xL, xR) {
  if (y1 === y0) return null
  if ((y0 - sy) * (y1 - sy) > 0) return null
  const t = (sy - y0) / (y1 - y0)
  if (t < 0 || t > 1) return null
  const x = x0 + (x1 - x0) * t
  if (x < xL || x > xR) return null
  return { x, y: sy, t }
}

function hitGround(sim, x0, y0, x1, y1) {
  const g = sim.ground
  const lx = Math.min(g.w, Math.max(0, x1))
  const sy = g.y - heightAt(g, lx)
  const gh = crossH(x0, y0, x1, y1, sy, 0, g.w)
  if (!gh || occluded(sim, gh.x, gh.y - 1, g.z)) return null
  return { ledge: g, lx: gh.x, sy: gh.y, t: gh.t }
}

function hitFlake(sim, x0, y0, x1, y1) {
  let best = null
  for (const w of sim.windows) {
    const ledge = sim.ledges.get(w.id)
    if (!ledge) continue
    const lxGuess = x1 - ledge.x
    const sy = ledge.y - heightAt(ledge, lxGuess)
    const hit = crossH(x0, y0, x1, y1, sy, ledge.x, ledge.x + ledge.w)
    if (!hit) continue
    if (occluded(sim, hit.x, hit.y + 0.5, ledge.z)) continue
    if (!best || hit.t < best.t) best = { ledge, lx: hit.x - ledge.x, sy: hit.y, t: hit.t }
  }
  const g = sim.ground
  const lx = Math.min(g.w, Math.max(0, x1))
  const sy = g.y - heightAt(g, lx)
  const gh = crossH(x0, y0, x1, y1, sy, 0, g.w)
  if (gh && !occluded(sim, gh.x, gh.y - 1, g.z) && (!best || gh.t < best.t)) {
    best = { ledge: g, lx: gh.x, sy: gh.y, t: gh.t }
  }
  return best
}

export function createSim({ width, height, seed = 1 }) {
  const rand = mulberry32(seed)
  const sim = {
    w: width,
    h: height,
    rand,
    t: 0,
    ledges: new Map(),
    ground: makeLedge('ground', 'ground', rand),
    windows: [],
    flakes: [],
    rains: [],
    drips: [],
    clumps: [],
    fx: [],
    trucks: [],
    cfg: sanitize({}),
    windX: 0,
    gust: 0,
    burst: 0,
    nextGust: 1.2,
    cursor: null,
    spawnSnow: 0,
    spawnRain: 0,
    melting: 0,
    stats: { splashes: 0, drips: 0, powder: 0, dumps: 0 },
  }
  layoutGround(sim)
  return sim
}

function layoutGround(sim) {
  const g = sim.ground
  g.x = 0
  g.y = sim.h
  g.z = 9999
  ensureWidth(g, Math.max(2, sim.w))
  g.maxH = 12 + sim.cfg.maxGround * 76
  clampHeights(g)
}

export function resize(sim, w, h) {
  sim.w = w
  sim.h = h
  layoutGround(sim)
}

export function setConfig(sim, cfg) {
  const s = sanitize(cfg)
  const wind = activeWind(s)
  sim.cfg = { ...s, wind: wind.on, windStrength: wind.strength, windDir: wind.dir }
  for (const ledge of sim.ledges.values()) {
    ledge.maxH = 14 + sim.cfg.maxWindow * 40
    clampHeights(ledge)
  }
  layoutGround(sim)
}

export function setWindows(sim, windows) {
  const next = []
  const seen = new Set()
  for (let z = 0; z < windows.length; z++) {
    const src = windows[z]
    const w = { id: src.id, x: src.x, y: src.y, w: src.w, h: src.h, z }
    next.push(w)
    seen.add(w.id)
    let ledge = sim.ledges.get(w.id)
    if (!ledge) {
      ledge = makeLedge(w.id, 'window', sim.rand)
      sim.ledges.set(w.id, ledge)
    }
    ledge.x = w.x
    ledge.y = w.y
    ledge.winH = w.h
    ledge.z = z
    ledge.maxH = 14 + sim.cfg.maxWindow * 40
    ensureWidth(ledge, w.w)
    clampHeights(ledge)
  }
  for (const id of [...sim.ledges.keys()]) {
    if (!seen.has(id)) sim.ledges.delete(id)
  }
  sim.windows = next
  sim.trucks = sim.trucks.filter((t) => t.ledge.kind === 'ground' || sim.ledges.get(t.ledge.id) === t.ledge)
}

function updateWind(sim, dt) {
  const cfg = sim.cfg
  sim.t += dt
  if (!cfg.wind) {
    sim.windX *= Math.exp(-dt * 3)
    sim.gust = 0
    return
  }
  let base = Math.sin(sim.t * 0.13)
  if (cfg.windDir === 'left') base = -1
  else if (cfg.windDir === 'right') base = 1
  sim.burst *= Math.exp(-dt * 0.7)
  if (sim.t >= sim.nextGust) {
    sim.burst = 0.45 + sim.rand() * 0.7
    sim.nextGust = sim.t + 1.4 + sim.rand() * 3.2
  }
  const sway = 0.55 + 0.45 * Math.sin(sim.t * 1.25)
  sim.gust = Math.max(0, Math.min(1.5, sway + sim.burst))
  const target = base * cfg.windStrength * sim.gust
  sim.windX += (target - sim.windX) * Math.min(1, dt * 1.6)
}

function meltStep(sim, dt) {
  let k = 0
  const fast = sim.melting > 0
  if (fast) {
    k = Math.min(0.45, dt * 1.7)
    sim.melting -= dt
  } else if (sim.cfg.precip === 'rain' && sim.cfg.meltInRain) {
    k = dt * (0.35 + sim.cfg.intensity * 0.9) * 0.16
  }
  if (k <= 0) return
  const shrink = (ledge) => {
    const h = ledge.h
    for (let i = 0; i < h.length; i++) {
      h[i] *= 1 - k
      if (fast && h[i] < 0.45) h[i] = 0
    }
  }
  for (const ledge of sim.ledges.values()) shrink(ledge)
  shrink(sim.ground)
  if (sim.melting > 0) sim.trucks.length = 0
}

function spawnSnow(sim, dt) {
  const cfg = sim.cfg
  if (cfg.precip !== 'snow' || cfg.intensity <= 0.01) return
  const cap = limits(cfg.quality).flakes
  const rate = cfg.intensity * (sim.w / 1280) * 110
  sim.spawnSnow += rate * dt
  while (sim.spawnSnow >= 1 && sim.flakes.length < cap) {
    sim.spawnSnow -= 1
    const r = sim.rand()
    const size = r > 0.92 ? 2.6 + sim.rand() : 0.7 + sim.rand() * 1.5
    const roll = sim.rand()
    const layer = roll < 0.22 ? 0 : roll > 0.9 ? 2 : 1
    const crystal = layer === 1 && sim.rand() < 0.07
    const radius = layer === 2 ? 9 + sim.rand() * 8 : crystal ? 4.2 + sim.rand() * 2.2 : layer === 0 ? 0.7 + sim.rand() * 0.8 : size
    sim.flakes.push({
      x: sim.rand() * sim.w - sim.windX * 30,
      y: -8 - sim.rand() * 40,
      vx: 0,
      vy: layer === 0 ? 22 + sim.rand() * 16 : layer === 2 ? 90 + sim.rand() * 40 : 40 + radius * 16,
      r: radius,
      phase: sim.rand() * Math.PI * 2,
      a: layer === 2 ? 0.12 + sim.rand() * 0.1 : layer === 0 ? 0.35 + sim.rand() * 0.3 : 0.78 + sim.rand() * 0.22,
      layer,
      tex: crystal ? 1 + (sim.rand() * 3) | 0 : 0,
      rot: sim.rand() * Math.PI * 2,
      vrot: (sim.rand() - 0.5) * 1.4,
      ex: 0,
      ey: 0,
    })
  }
}

function spawnRain(sim, dt) {
  const cfg = sim.cfg
  if (cfg.precip !== 'rain' || cfg.intensity <= 0.01) return
  const cap = limits(cfg.quality).rain
  const rate = cfg.intensity * (sim.w / 1280) * 460
  sim.spawnRain += rate * dt
  while (sim.spawnRain >= 1 && sim.rains.length < cap) {
    sim.spawnRain -= 1
    const roll = sim.rand()
    const layer = roll < 0.28 ? 0 : roll > 0.82 ? 2 : 1
    sim.rains.push({
      x: sim.rand() * sim.w - sim.windX * 80,
      y: -20 - sim.rand() * 80,
      vx: sim.windX * (layer === 0 ? 280 : 520),
      vy: (layer === 0 ? 420 : layer === 2 ? 980 : 720) + sim.rand() * 280 + cfg.intensity * 60,
      len: layer === 0 ? 10 + sim.rand() * 10 : layer === 2 ? 18 + sim.rand() * 16 : 14 + sim.rand() * 14,
      w: layer === 2 ? 1.5 + sim.rand() * 0.6 : 0.7 + sim.rand() * 0.55,
      layer,
      ex: 0,
      ey: 0,
    })
  }
}

function pushFx(sim, fx) {
  sim.fx.push(fx)
  if (sim.fx.length > 700) sim.fx.splice(0, sim.fx.length - 700)
}

function splash(sim, x, y, kind, z = 0) {
  sim.stats.splashes++
  pushFx(sim, { kind: 'splash', x, y, age: 0, life: 0.28, r: kind === 'ground' ? 5 : 3.5, z })
  if (sim.cfg.ripples && (kind === 'ground' || kind === 'sill') && sim.rand() < 0.42) {
    pushFx(sim, { kind: 'ripple', x, y: y + 1, age: 0, life: 0.85, r: 3, z })
  }
  const n = kind === 'ground' ? 5 : 4
  for (let i = 0; i < n; i++) {
    const side = sim.rand() < 0.5 ? -1 : 1
    const sp = 50 + sim.rand() * 110
    pushFx(sim, {
      kind: 'bit',
      x,
      y,
      vx: side * sp * (0.25 + sim.rand() * 0.75) + sim.windX * 50,
      vy: -(40 + sim.rand() * 120),
      age: 0,
      life: 0.28 + sim.rand() * 0.18,
      r: 0.8 + sim.rand() * 1.1,
      z,
    })
  }
}

function spawnDrip(sim, win, x, y) {
  if (!sim.cfg.droplets) {
    splash(sim, x, y, 'sill')
    return
  }
  if (sim.drips.length > 48) return
  let onWin = 0
  for (const d of sim.drips) if (d.win && d.win.id === win.id) onWin++
  if (onWin > 5) return
  sim.stats.drips++
  sim.drips.push({
    win,
    x,
    y: Math.max(win.y + 8, y),
    w: 2.1 + sim.rand() * 1.1,
    vy: 46 + sim.rand() * 50,
    phase: sim.rand() * Math.PI * 2,
    trail: [],
    age: 0,
    stick: 0.04 + sim.rand() * 0.16,
  })
}

function nudge(sim, p, dt, scale) {
  const cur = sim.cursor
  if (!cur || scale <= 0) return
  const dx = p.x - cur.x
  const dy = p.y - cur.y
  const R = 120
  const d2 = dx * dx + dy * dy
  if (d2 >= R * R) return
  const d = Math.sqrt(d2) + 0.001
  const k = (1 - d / R) ** 2
  const push = 280 * k
  p.ex += (cur.vx * 0.85 * k + (dx / d) * push) * dt * 5 * scale
  p.ey += (cur.vy * 0.5 * k + (dy / d) * push) * dt * 5 * scale
}

function stepFlakes(sim, dt) {
  const cfg = sim.cfg
  const next = []
  const drag = Math.exp(-2.4 * dt)
  for (const f of sim.flakes) {
    f.ex = (f.ex || 0) * drag
    f.ey = (f.ey || 0) * drag
    if (f.layer !== 0) nudge(sim, f, dt, f.layer === 2 ? 1.35 : 1)
    const sway = f.layer === 0 ? 8 : 14
    const wob = Math.sin(sim.t * (1.3 + (f.phase % 1)) + f.phase) * sway
    const fall = f.layer === 0 ? 26 + f.r * 10 : f.layer === 2 ? 110 + f.r * 3 : 62 + f.r * 18
    f.vx = sim.windX * (f.layer === 0 ? 36 : 70 + Math.min(f.r, 6) * 28) + wob + f.ex
    f.vy = fall + Math.abs(sim.windX) * (f.layer === 0 ? 4 : 10) + f.ey
    f.rot = (f.rot || 0) + (f.vrot || 0) * dt
    const nx = f.x + f.vx * dt
    const ny = f.y + f.vy * dt
    if (f.layer === 1) {
      const hit = hitFlake(sim, f.x, f.y, nx, ny)
      if (hit) {
        const ground = hit.ledge.kind === 'ground' ? 1.7 : 1
        const amount = (2.1 + Math.min(f.r, 4) * 1.15) * (0.35 + cfg.accumulation * 1.15) * ground
        deposit(hit.ledge, hit.lx, amount)
        pushFx(sim, { kind: 'puff', x: hit.lx + hit.ledge.x, y: hit.sy, age: 0, life: 0.28, r: Math.min(f.r, 3) })
        continue
      }
    }
    f.x = nx
    f.y = ny
    if (f.y < sim.h + 40 && f.x > -120 && f.x < sim.w + 120) next.push(f)
  }
  sim.flakes = next
}

function stepRain(sim, dt) {
  const next = []
  const drag = Math.exp(-2.2 * dt)
  for (const d of sim.rains) {
    d.ex = (d.ex || 0) * drag
    d.ey = (d.ey || 0) * drag
    if (d.layer !== 0) nudge(sim, d, dt, d.layer === 2 ? 1.2 : 0.85)
    const gust = 0.82 + 0.18 * Math.sin(sim.t * 3.1 + d.y * 0.01)
    const target = sim.windX * (d.layer === 0 ? 240 : 520) * gust
    d.vx += (target + d.ex - d.vx) * Math.min(1, dt * 2.4)
    d.vy += d.ey * 0.15
    const nx = d.x + d.vx * dt
    const ny = d.y + d.vy * dt
    if (d.layer !== 0) {
      const hit = hitFlake(sim, d.x, d.y, nx, ny)
      if (hit) {
        const onWindow = hit.ledge.kind === 'window'
        const z = onWindow ? 0 : 0
        if (onWindow && sim.rand() < 0.22) spawnDrip(sim, sim.windows.find((w) => w.id === hit.ledge.id) || { id: hit.ledge.id, x: hit.ledge.x, y: hit.ledge.y, w: hit.ledge.w, h: hit.ledge.winH, z: hit.ledge.z }, hit.lx + hit.ledge.x, hit.sy + 4)
        else splash(sim, hit.lx + hit.ledge.x, hit.sy, onWindow ? 'sill' : 'ground', z)
        continue
      }
    }
    d.x = nx
    d.y = ny
    if (d.y < sim.h + 40 && d.x > -160 && d.x < sim.w + 160) next.push(d)
  }
  sim.rains = next
}

function stepDrips(sim, dt) {
  const cur = sim.cursor
  const swipe = cur ? Math.hypot(cur.vx, cur.vy) : 0
  const next = []
  for (const d of sim.drips) {
    if (cur && swipe > 80) {
      const dx = d.x - cur.x
      const dy = d.y - cur.y
      if (dx * dx + dy * dy < 36 * 36) {
        splash(sim, d.x, d.y, 'sill', 0)
        pushFx(sim, { kind: 'bit', x: d.x, y: d.y, vx: cur.vx * 0.15, vy: -40, age: 0, life: 0.25, r: 1.4, z: 0 })
        continue
      }
    }
    const win = sim.windows.find((w) => w.id === d.win.id) || d.win
    d.age += dt
    const stuck = d.age < (d.stick || 0)
    if (!stuck) d.y += d.vy * dt
    d.x += Math.sin(sim.t * 1.5 + d.phase) * (stuck ? 5 : 12) * dt + sim.windX * 10 * dt
    if (d.x < win.x + 6) d.x = win.x + 6
    if (d.x > win.x + win.w - 6) d.x = win.x + win.w - 6
    if (!stuck) {
      d.trail.push(d.x, d.y)
      if (d.trail.length > 10) d.trail.splice(0, d.trail.length - 10)
    }
    if (d.y >= win.y + win.h - 3) {
      splash(sim, d.x, win.y + win.h - 2, 'ground', 0)
      continue
    }
    if (d.age < 8) next.push(d)
  }
  sim.drips = next
}

function stepClumps(sim, dt) {
  const next = []
  for (const c of sim.clumps) {
    c.vy += 760 * dt
    c.vx += sim.windX * 40 * dt
    const nx = c.x + c.vx * dt
    const ny = c.y + c.vy * dt
    const hit = ny > c.y ? hitFlake(sim, c.x, c.y, nx, ny) : null
    if (hit && hit.sy > c.y + 2) {
      deposit(hit.ledge, hit.lx, c.r * 1.5)
      pushFx(sim, { kind: 'puff', x: nx, y: hit.sy, age: 0, life: 0.3, r: c.r })
    } else {
      c.x = nx
      c.y = ny
      if (c.y < sim.h + 40) next.push(c)
    }
  }
  sim.clumps = next
}

function stepFx(sim, dt) {
  const next = []
  for (const p of sim.fx) {
    p.age += dt
    if (p.vx) p.x += p.vx * dt
    if (p.vy) {
      p.y += p.vy * dt
      if (p.kind === 'bit' || p.kind === 'powder') p.vy += 420 * dt
      if (p.kind === 'exhaust') p.vy -= 8 * dt
    }
    if (p.age < p.life) next.push(p)
  }
  sim.fx = next
}

function releaseSpill(sim, ledge) {
  const dumpSide = (amount, dir) => {
    if (amount < 8) return
    const x = dir < 0 ? ledge.x - 4 : ledge.x + ledge.w + 4
    const n = Math.min(6, Math.ceil(amount / 6))
    for (let i = 0; i < n; i++) {
      sim.clumps.push({
        x,
        y: ledge.y + 4,
        vx: dir * (20 + sim.rand() * 40),
        vy: 30 + sim.rand() * 40,
        r: 1.2 + sim.rand() * 1.4,
      })
    }
  }
  dumpSide(ledge.spillL, -1)
  dumpSide(ledge.spillR, 1)
  if (ledge.spillL >= 8) ledge.spillL = 0
  if (ledge.spillR >= 8) ledge.spillR = 0
}

function blowSnow(sim, dt) {
  if (!sim.cfg.wind || Math.abs(sim.windX) < 0.2) return
  const shift = sim.windX * dt * 0.55
  const slide = (ledge) => {
    const h = ledge.h
    if (h.length < 3 || Math.abs(shift) < 0.002) return
    const dir = shift > 0 ? 1 : -1
    const frac = Math.min(0.25, Math.abs(shift))
    if (dir > 0) {
      for (let i = h.length - 2; i >= 0; i--) {
        const m = h[i] * frac
        h[i] -= m
        h[i + 1] = Math.min(ledge.maxH, h[i + 1] + m)
      }
    } else {
      for (let i = 1; i < h.length; i++) {
        const m = h[i] * frac
        h[i] -= m
        h[i - 1] = Math.min(ledge.maxH, h[i - 1] + m)
      }
    }
  }
  for (const ledge of sim.ledges.values()) slide(ledge)
  slide(sim.ground)
}

function bladeX(truck) {
  // 31.5 matches the atlas blade (design x 63.5, sprite center 32)
  return truck.x + truck.dir * 31.5 * truck.scale
}

function throwHeap(sim, truck, heightSum) {
  const ledge = truck.ledge
  const mass = heightSum * CELL
  if (mass < 0.8) return
  const n = Math.max(1, Math.min(10, Math.round(mass / 16)))
  const x = truck.dir > 0 ? ledge.x + ledge.w + 6 : ledge.x - 6
  for (let i = 0; i < n; i++) {
    sim.clumps.push({
      x: x + (sim.rand() - 0.5) * 10,
      y: ledge.y - 4 - sim.rand() * 6,
      vx: truck.dir * (70 + sim.rand() * 90),
      vy: -20 - sim.rand() * 50,
      r: 1.5 + sim.rand() * 1.8,
      rot: sim.rand() * 6.28,
    })
  }
  sim.stats.dumps++
  pushFx(sim, { kind: 'powder', x, y: ledge.y - 6, vx: truck.dir * 40, vy: -30, age: 0, life: 0.35, r: 2.4 })
  sim.stats.powder++
}

function scoop(sim, truck) {
  const ledge = truck.ledge
  const h = ledge.h
  const n = h.length
  if (n < 2) return
  const dir = truck.dir
  const blade = bladeX(truck)
  let taken = 0
  let edge = 0
  if (dir > 0) {
    edge = Math.min(n - 1, Math.floor(blade / CELL))
    for (let i = 0; i <= edge; i++) {
      taken += h[i]
      h[i] = 0
    }
  } else {
    edge = Math.max(0, Math.ceil(blade / CELL))
    for (let i = edge; i < n; i++) {
      taken += h[i]
      h[i] = 0
    }
  }
  const span = 12
  const shape = []
  for (let k = 1; k <= span; k++) {
    const u = (k - 0.5) / span
    shape.push(Math.cos(u * Math.PI * 0.5) ** 2)
  }
  let room = 0
  let wsum = 0
  for (let k = 1; k <= span; k++) {
    const j = edge + dir * k
    if (j >= 0 && j < n) {
      room++
      wsum += shape[k - 1]
    }
  }
  if (taken > 0.01 && room === 0) throwHeap(sim, truck, taken)
  else if (taken > 0.01 && room > 0) {
    for (let k = 1; k <= span; k++) {
      const j = edge + dir * k
      if (j >= 0 && j < n) h[j] += taken * (shape[k - 1] / wsum)
    }
  }
  const capH = ledge.kind === 'ground' ? 26 : 12 + 4 * truck.scale
  let load = 0
  let excess = 0
  for (let k = 1; k <= span; k++) {
    const j = edge + dir * k
    if (j < 0 || j >= n) continue
    if (h[j] > capH) {
      excess += h[j] - capH
      h[j] = capH
    }
    load += h[j]
  }
  if (excess > 0.4) throwHeap(sim, truck, excess * 0.35)
  truck.pile = load * CELL
  const sc = truck.scale
  if (truck.pile > 8 && sim.rand() < 0.7) {
    sim.stats.powder++
    pushFx(sim, {
      kind: 'powder',
      x: ledge.x + blade + dir * 6,
      y: ledge.y - 8 * sc,
      vx: dir * (40 + sim.rand() * 50) + sim.windX * 16,
      vy: -(50 + sim.rand() * 80),
      age: 0,
      life: 0.32 + sim.rand() * 0.24,
      r: 1.2 + sim.rand() * 1.6,
      z: ledge.kind === 'ground' ? 0 : 0.02 + Math.min(ledge.z, 600) * 0.0015,
    })
  }
  if (sim.rand() < 0.4) {
    pushFx(sim, {
      kind: 'exhaust',
      x: ledge.x + truck.x - dir * 16 * sc,
      y: ledge.y - 16 * sc,
      vx: -dir * (12 + sim.rand() * 14),
      vy: -(18 + sim.rand() * 16),
      age: 0,
      life: 0.7 + sim.rand() * 0.35,
      r: 2.2 + sim.rand(),
      z: ledge.kind === 'ground' ? 0 : 0.02 + Math.min(ledge.z, 600) * 0.0015,
    })
  }
}

function dumpTruck(sim, truck) {
  const ledge = truck.ledge
  const n = Math.max(truck.pile > 4 ? 3 : 0, Math.min(14, Math.round(truck.pile / 14)))
  const x = truck.dir > 0 ? ledge.x + ledge.w + 8 : ledge.x - 8
  for (let i = 0; i < n; i++) {
    sim.clumps.push({
      x: x + (sim.rand() - 0.5) * 8,
      y: ledge.y + 2 + sim.rand() * 4,
      vx: truck.dir * (50 + sim.rand() * 90) + sim.windX * 16,
      vy: 20 + sim.rand() * 50,
      r: 1.6 + sim.rand() * 2,
    })
  }
  if (n > 0) {
    sim.stats.dumps++
    pushFx(sim, { kind: 'puff', x, y: ledge.y, age: 0, life: 0.4, r: 4 })
  }
  truck.pile = 0
}

function stepTrucks(sim, dt) {
  const speed = plowPixelsPerSec(sim.cfg)
  const next = []
  for (const truck of sim.trucks) {
    const ledge = truck.ledge
    if (ledge.kind === 'window' && !sim.ledges.get(ledge.id)) continue
    truck.x += truck.dir * speed * dt
    truck.wheel += speed * dt * 0.18
    scoop(sim, truck)
    const done = (truck.dir > 0 && truck.x > ledge.w + 28) || (truck.dir < 0 && truck.x < -28)
    if (done) dumpTruck(sim, truck)
    else next.push(truck)
  }
  sim.trucks = next
}

export function dispatchPlows(sim, opts = {}) {
  const force = !!opts.force
  const ledges = [...sim.ledges.values(), sim.ground]
  for (const ledge of ledges) {
    if (ledge.w < 96) continue
    if (sim.trucks.some((t) => t.ledge === ledge)) continue
    if (!force && massOf(ledge) < 14) continue
    const ground = ledge.kind === 'ground'
    const dir = sim.rand() < 0.8 ? 1 : -1
    const scale = ground ? 1.9 : 1.35
    const x = dir > 0 ? -36 * scale : ledge.w + 36 * scale
    sim.trucks.push({
      ledge,
      dir,
      x,
      pile: 0,
      wheel: sim.rand() * Math.PI * 2,
      scale,
      beacon: sim.rand() * 10,
    })
  }
}

export function melt(sim) {
  sim.melting = 3.2
  sim.flakes = []
  sim.clumps = []
}

function brushSnow(sim) {
  const cur = sim.cursor
  if (!cur) return
  const sp = Math.hypot(cur.vx, cur.vy)
  if (sp < 260) return
  const frac = Math.min(0.85, (sp - 260) / 1400)
  const ledges = [...sim.ledges.values(), sim.ground]
  for (const ledge of ledges) {
    const lx = cur.x - ledge.x
    if (lx < -4 || lx > ledge.w + 4 || ledge.h.length < 2) continue
    const i = Math.max(0, Math.min(ledge.h.length - 1, Math.round(lx / CELL)))
    const surface = ledge.y + (ledge.drop[i] || 0) - ledge.h[i]
    const base = ledge.y + (ledge.drop[i] || 0)
    if (cur.y < surface - 8 || cur.y > base + 5) continue
    if (ledge.kind === 'window' && occluded(sim, cur.x, surface, ledge.z)) continue
    const i0 = Math.max(0, i - 3)
    const i1 = Math.min(ledge.h.length - 1, i + 3)
    let m = 0
    for (let k = i0; k <= i1; k++) {
      const take = ledge.h[k] * frac
      ledge.h[k] -= take
      m += take
    }
    if (m > 0.3) {
      sim.clumps.push({
        x: cur.x,
        y: surface - 2,
        vx: cur.vx * 0.45,
        vy: Math.min(-20, cur.vy * 0.3 - 100),
        r: Math.min(4.2, 1.2 + Math.sqrt(m * CELL) * 0.35),
        rot: sim.rand() * 6.28,
      })
      sim.stats.powder++
      pushFx(sim, { kind: 'powder', x: cur.x, y: surface - 1, vx: cur.vx * 0.15, vy: -50, age: 0, life: 0.3, r: 2 })
    }
    return
  }
}

function markPlows(sim) {
  for (const ledge of sim.ledges.values()) ledge._plow = null
  sim.ground._plow = null
  for (const truck of sim.trucks) if (truck.ledge) truck.ledge._plow = truck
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

export function step(sim, dt) {
  dt = Math.min(0.05, Math.max(0, dt))
  if (dt === 0) return
  updateWind(sim, dt)
  meltStep(sim, dt)
  spawnSnow(sim, dt)
  spawnRain(sim, dt)
  stepFlakes(sim, dt)
  stepRain(sim, dt)
  stepDrips(sim, dt)
  stepClumps(sim, dt)
  brushSnow(sim)
  markPlows(sim)
  for (const ledge of sim.ledges.values()) {
    relax(ledge)
    releaseSpill(sim, ledge)
  }
  relax(sim.ground)
  blowSnow(sim, dt)
  stepTrucks(sim, dt)
  markPlows(sim)
  stepFx(sim, dt)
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
  return sim.ledges.get(id) || null
}

export { heightAt, CELL }
