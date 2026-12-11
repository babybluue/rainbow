import assert from 'node:assert/strict'
import test from 'node:test'
import { advance, createSim, dispatchPlows, ledgeById, massOf, melt, peakOf, setConfig, setCursor, setWindows, step } from '../src/engine/sim.js'

function bench() {
  const sim = createSim({ width: 800, height: 600, seed: 3 })
  setWindows(sim, [{ id: 'win', x: 100, y: 80, w: 360, h: 220 }])
  return sim
}

test('snow piles on the window ledge and the ground', () => {
  const sim = bench()
  setConfig(sim, { precip: 'snow', wind: false, intensity: 1, accumulation: 1, maxWindow: 1, maxGround: 1 })
  advance(sim, 8)
  const ledge = ledgeById(sim, 'win')
  assert.ok(massOf(ledge) > 40, `ledge mass ${massOf(ledge)}`)
  assert.ok(massOf(sim.ground) > 20, `ground mass ${massOf(sim.ground)}`)
  assert.ok(sim.flakes.length > 10)
  assert.equal(sim.rains.length, 0)
})

test('rain splashes and leaves droplets instead of snow', () => {
  const sim = bench()
  setConfig(sim, { precip: 'rain', wind: false, intensity: 1, droplets: true, ripples: true })
  advance(sim, 2)
  assert.equal(sim.flakes.length, 0)
  assert.ok(sim.stats.splashes > 5, `splashes ${sim.stats.splashes}`)
  assert.ok(sim.stats.drips > 5, `drips ${sim.stats.drips}`)
  assert.ok(sim.rains.length > 10)
})

test('wind pushes flakes sideways', () => {
  const calm = bench()
  setConfig(calm, { precip: 'snow', wind: false, intensity: 1 })
  step(calm, 0.05)
  const blown = bench()
  setConfig(blown, { precip: 'snow', wind: true, windStrength: 1, windDir: 'right', intensity: 1 })
  for (let i = 0; i < 20; i++) step(blown, 0.05)
  const mean = blown.flakes.reduce((s, f) => s + f.vx, 0) / blown.flakes.length
  assert.ok(mean > 40, `mean vx ${mean}`)
  assert.ok(Math.abs(calm.windX) < Math.abs(blown.windX))
})

test('a plow clears ledge snow and throws powder', () => {
  const sim = bench()
  setConfig(sim, { precip: 'snow', intensity: 1, accumulation: 1, plowSpeed: 1, maxWindow: 1 })
  advance(sim, 8)
  const before = massOf(ledgeById(sim, 'win'))
  setConfig(sim, { precip: 'none', plowSpeed: 1 })
  dispatchPlows(sim, { force: true })
  assert.ok(sim.trucks.length >= 1)
  advance(sim, 6)
  const after = massOf(ledgeById(sim, 'win'))
  assert.ok(after < before * 0.45, `before ${before} after ${after}`)
  assert.ok(sim.stats.powder > 0)
  assert.ok(sim.stats.dumps > 0 || sim.clumps.length > 0 || sim.trucks.length === 0)
})

test('a fast cursor throws snow off the ledge', () => {
  const sim = bench()
  setConfig(sim, { precip: 'snow', intensity: 1, accumulation: 1, maxWindow: 1 })
  advance(sim, 8)
  setConfig(sim, { precip: 'none' })
  const ledge = ledgeById(sim, 'win')
  const before = massOf(ledge)
  const y = ledge.y - 3
  let x = ledge.x + 10
  for (let i = 0; i < 14; i++) {
    setCursor(sim, { x, y, vx: 1100, vy: 0 })
    step(sim, 0.05)
    x += 24
  }
  assert.ok(massOf(ledge) < before * 0.55, `before ${before} after ${massOf(ledge)}`)
  assert.ok(sim.clumps.length > 0 || sim.stats.powder > 0)
})

test('the cursor shoves falling rain sideways', () => {
  const sim = bench()
  setConfig(sim, { precip: 'rain', wind: false, intensity: 1, droplets: true })
  advance(sim, 0.4)
  assert.ok(sim.rains.length > 5)
  const d = sim.rains.find((r) => r.layer !== 0) || sim.rains[0]
  setCursor(sim, { x: d.x, y: d.y, vx: 900, vy: -40 })
  step(sim, 0.05)
  const moved = sim.rains.some((r) => Math.abs(r.ex) > 5 || Math.abs(r.vx) > 30)
  assert.ok(moved, 'rain should pick up a sideways shove from the cursor')
})

test('melt removes a drift', () => {
  const sim = bench()
  setConfig(sim, { precip: 'snow', intensity: 1, accumulation: 1 })
  advance(sim, 6)
  setConfig(sim, { precip: 'none' })
  melt(sim)
  advance(sim, 3.2)
  assert.ok(peakOf(ledgeById(sim, 'win')) < 1)
  assert.ok(massOf(ledgeById(sim, 'win')) < 8)
})
