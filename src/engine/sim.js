import { plowPixelsPerSec, sanitize } from './weather.js'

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

function fillNoise(n, rand, scale) {
  const a = new Float32Array(n)
  let y = 0
  for (let i = 0; i < n; i++) {
    y = y * 0.82 + (rand() - 0.5) * scale
    a[i] = y
  }
  return a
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
    lump: fillNoise(4096, rand, kind === 'ground' ? 0.35 : 1),
    drip: fillNoise(4096, rand, 1),
    slope: kind === 'ground' ? 0.36 : 1.05,
    spillL: 0,
    spillR: 0,
  }
}

function ensureWidth(ledge, w) {
  const n = Math.max(2, Math.floor(w / CELL) + 1)
  if (ledge.h.length !== n) {
    const next = new Float32Array(n)
    next.set(ledge.h.subarray(0, Math.min(n, ledge.h.length)))
    ledge.h = next
  }
  ledge.w = w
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
  const step = ledge.slope * CELL
  const passes = ledge.kind === 'ground' ? 3 : 2
  for (let p = 0; p < passes; p++) {
    for (let i = 0; i < n - 1; i++) {
      const bias = (ledge.lump[i] - ledge.lump[i + 1]) * (ledge.kind === 'ground' ? 1.2 : 2.4)
      const diff = h[i] - h[i + 1] - bias
      if (diff > step && h[i] > 0) {
        const m = Math.min(h[i], (diff - step) * 0.34)
        h[i] -= m
        h[i + 1] += m
      } else if (-diff > step && h[i + 1] > 0) {
        const m = Math.min(h[i + 1], (-diff - step) * 0.34)
        h[i + 1] -= m
        h[i] += m
      }
    }
  }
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
  sim.cfg = sanitize(cfg)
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
    sim.flakes.push({
      x: sim.rand() * sim.w - sim.windX * 30,
      y: -8 - sim.rand() * 40,
      vx: 0,
      vy: 26 + size * 18,
      r: size,
      phase: sim.rand() * Math.PI * 2,
      a: 0.55 + sim.rand() * 0.4,
      front: sim.rand() < 0.34,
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
    const front = sim.rand() < 0.38
    sim.rains.push({
      x: sim.rand() * sim.w - sim.windX * 80,
      y: -20 - sim.rand() * 80,
      vx: sim.windX * 560,
      vy: 680 + sim.rand() * 420 + cfg.intensity * 80,
      len: 12 + sim.rand() * (front ? 18 : 12),
      w: front ? 1.3 + sim.rand() * 0.6 : 0.8 + sim.rand() * 0.5,
      front,
    })
  }
}

function pushFx(sim, fx) {
  sim.fx.push(fx)
  if (sim.fx.length > 700) sim.fx.splice(0, sim.fx.length - 700)
}

function splash(sim, x, y, kind) {
  sim.stats.splashes++
  pushFx(sim, { kind: 'ring', x, y, age: 0, life: 0.36, r: 2 })
  if (sim.cfg.ripples && (kind === 'ground' || kind === 'sill')) {
    pushFx(sim, { kind: 'ripple', x, y, age: 0, life: 0.75, r: 3 })
  }
  const n = kind === 'ground' ? 6 : 5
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
    })
  }
}

function spawnDrip(sim, win, x, y) {
  if (!sim.cfg.droplets) {
    splash(sim, x, y, 'sill')
    return
  }
  if (sim.drips.length > 220) return
  sim.stats.drips++
  sim.drips.push({
    win,
    x,
    y: Math.max(win.y + 8, y),
    w: 2.2 + sim.rand() * 1.6,
    vy: 18 + sim.rand() * 36,
    phase: sim.rand() * Math.PI * 2,
    trail: [],
    age: 0,
  })
}

function stepFlakes(sim, dt) {
  const cfg = sim.cfg
  const next = []
  for (const f of sim.flakes) {
    const wob = Math.sin(sim.t * 2.2 + f.phase) * (10 + f.r * 4)
    f.vx = sim.windX * (70 + f.r * 46) + wob
    f.vy = 78 + f.r * 32 + Math.abs(sim.windX) * 12
    const nx = f.x + f.vx * dt
    const ny = f.y + f.vy * dt
    const hit = f.front ? hitGround(sim, f.x, f.y, nx, ny) : hitFlake(sim, f.x, f.y, nx, ny)
    if (hit) {
      const ground = hit.ledge.kind === 'ground' ? 1.7 : 1
      const amount = (2.1 + f.r * 1.15) * (0.35 + cfg.accumulation * 1.15) * ground
      deposit(hit.ledge, hit.lx, amount)
      pushFx(sim, { kind: 'puff', x: hit.lx + hit.ledge.x, y: hit.sy, age: 0, life: 0.28, r: f.r })
    } else {
      f.x = nx
      f.y = ny
      if (f.y < sim.h + 30 && f.x > -80 && f.x < sim.w + 80) next.push(f)
    }
  }
  sim.flakes = next
}

function stepRain(sim, dt) {
  const next = []
  for (const d of sim.rains) {
    d.vx += (sim.windX * 560 - d.vx) * Math.min(1, dt * 2)
    const nx = d.x + d.vx * dt
    const ny = d.y + d.vy * dt
    if (!d.front) {
      const hit = hitFlake(sim, d.x, d.y, nx, ny)
      if (hit) {
        const onWindow = hit.ledge.kind === 'window'
        if (onWindow && sim.rand() > 0.2) spawnDrip(sim, sim.windows.find((w) => w.id === hit.ledge.id) || { id: hit.ledge.id, x: hit.ledge.x, y: hit.ledge.y, w: hit.ledge.w, h: hit.ledge.winH, z: hit.ledge.z }, hit.lx + hit.ledge.x, hit.sy + 6)
        else splash(sim, hit.lx + hit.ledge.x, hit.sy, onWindow ? 'sill' : 'ground')
        continue
      }
    }
    d.x = nx
    d.y = ny
    if (d.y < sim.h + 40 && d.x > -120 && d.x < sim.w + 120) next.push(d)
  }
  sim.rains = next
}

function stepDrips(sim, dt) {
  const next = []
  for (const d of sim.drips) {
    const win = sim.windows.find((w) => w.id === d.win.id) || d.win
    d.age += dt
    d.y += d.vy * dt
    d.x += Math.sin(sim.t * 2.4 + d.phase) * 10 * dt + sim.windX * 16 * dt
    if (d.x < win.x + 4) d.x = win.x + 4
    if (d.x > win.x + win.w - 4) d.x = win.x + win.w - 4
    d.trail.push(d.x, d.y)
    if (d.trail.length > 16) d.trail.splice(0, d.trail.length - 16)
    if (d.y >= win.y + win.h - 3) {
      splash(sim, d.x, win.y + win.h - 2, 'ground')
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
  return truck.x + truck.dir * 24 * truck.scale
}

function scoop(sim, truck, fromX, toX) {
  const ledge = truck.ledge
  const a = Math.min(fromX, toX) - 4
  const b = Math.max(fromX, toX) + 8
  const i0 = Math.max(0, Math.floor(a / CELL))
  const i1 = Math.min(ledge.h.length - 1, Math.ceil(b / CELL))
  const residue = 1.05
  for (let i = i0; i <= i1; i++) {
    const extra = ledge.h[i] - residue
    if (extra > 0.15) {
      const got = extra * 0.94
      ledge.h[i] -= got
      truck.pile += got * CELL
    }
  }
  const cap = ledge.kind === 'ground' ? 460 : 240
  if (truck.pile > cap) {
    const lost = truck.pile - cap
    truck.pile = cap
    const n = 2
    for (let k = 0; k < n; k++) {
      sim.clumps.push({
        x: ledge.x + bladeX(truck),
        y: ledge.y - 6,
        vx: truck.dir * 30 + (sim.rand() - 0.5) * 40,
        vy: -40 - sim.rand() * 30,
        r: 1.4,
      })
    }
    void lost
  }
  if (truck.pile > 6 && sim.rand() < 0.65) {
    sim.stats.powder++
    const sc = truck.scale
    pushFx(sim, {
      kind: 'powder',
      x: ledge.x + truck.x + truck.dir * 26 * sc,
      y: ledge.y - 10 * sc,
      vx: truck.dir * (30 + sim.rand() * 50) + sim.windX * 20,
      vy: -(40 + sim.rand() * 90),
      age: 0,
      life: 0.35 + sim.rand() * 0.28,
      r: 1 + sim.rand() * 1.8,
    })
  }
  if (sim.rand() < 0.35) {
    const sc = truck.scale
    pushFx(sim, {
      kind: 'exhaust',
      x: ledge.x + truck.x - truck.dir * 18 * sc,
      y: ledge.y - 14 * sc,
      vx: -truck.dir * (10 + sim.rand() * 16),
      vy: -(16 + sim.rand() * 18),
      age: 0,
      life: 0.7 + sim.rand() * 0.4,
      r: 2 + sim.rand() * 2,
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
    const before = bladeX(truck)
    truck.x += truck.dir * speed * dt
    truck.wheel += speed * dt * 0.18
    scoop(sim, truck, before, bladeX(truck))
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
  for (const ledge of sim.ledges.values()) {
    relax(ledge)
    releaseSpill(sim, ledge)
  }
  relax(sim.ground)
  blowSnow(sim, dt)
  stepTrucks(sim, dt)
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
