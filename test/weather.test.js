import assert from 'node:assert/strict'
import test from 'node:test'
import { duePlow, mixGains, patchState, sanitize, togglePrecip, toggleWind } from '../src/engine/weather.js'

test('rain and snow replace each other and wind stops when both are off', () => {
  let s = togglePrecip({ precip: 'none', wind: false }, 'snow')
  assert.equal(s.precip, 'snow')
  s = togglePrecip(s, 'rain')
  assert.equal(s.precip, 'rain')
  s = toggleWind(s)
  assert.equal(s.wind, true)
  assert.equal(s.precip, 'rain')
  s = togglePrecip(s, 'rain')
  assert.equal(s.precip, 'none')
  assert.equal(s.wind, false)
})

test('wind alone starts snow instead of running by itself', () => {
  const s = toggleWind({ precip: 'none', wind: false })
  assert.equal(s.precip, 'snow')
  assert.equal(s.wind, true)
  const off = toggleWind(s)
  assert.equal(off.wind, false)
  assert.equal(off.precip, 'snow')
})

test('a patch cannot leave wind on with no precipitation', () => {
  const s = patchState({ precip: 'snow', wind: true }, { precip: 'none' })
  assert.equal(s.precip, 'none')
  assert.equal(s.wind, false)
  assert.equal(sanitize({ precip: 'hail', wind: true }).wind, false)
})

test('gains follow intensity and wind strength', () => {
  const light = mixGains({ precip: 'rain', intensity: 0.2, volume: 1, wind: true, windStrength: 0.2 }, { gust: 1 })
  const heavy = mixGains({ precip: 'rain', intensity: 1, volume: 1, wind: true, windStrength: 1 }, { gust: 1 })
  assert.ok(heavy.rain > light.rain)
  assert.ok(heavy.wind > light.wind)
  assert.equal(mixGains({ precip: 'snow', wind: false, volume: 1 }, {}).wind, 0)
  assert.equal(mixGains({ precip: 'snow', wind: true, volume: 1 }, {}).rain, 0)
  assert.equal(mixGains({ precip: 'snow', wind: true, volume: 1, vehicleSound: true }, { trucks: false }).engine, 0)
  assert.ok(mixGains({ precip: 'snow', wind: true, volume: 1, vehicleSound: true }, { trucks: true }).engine > 0)
})

test('plow timer waits out the interval', () => {
  const start = 1_000_000
  const s = { plowAuto: true, plowEvery: 30, lastPlow: start }
  assert.equal(duePlow(s, start + 29 * 60 * 1000), false)
  assert.equal(duePlow(s, start + 30 * 60 * 1000), true)
  assert.equal(duePlow({ ...s, plowAuto: false }, start + 60 * 60 * 1000), false)
  assert.equal(duePlow({ ...s, lastPlow: 0 }, start + 60 * 60 * 1000), false)
})
