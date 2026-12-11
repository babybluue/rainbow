import assert from 'node:assert/strict'
import test from 'node:test'
import { activeWind, duePlow, mixGains, patchState, sanitize, togglePrecip, toggleWind } from '../src/engine/weather.js'

test('rain and snow replace each other and keep their own wind', () => {
  let s = togglePrecip({ precip: 'none' }, 'snow')
  assert.equal(s.precip, 'snow')
  s = toggleWind(s, 'snow')
  assert.equal(s.snowWind, true)
  assert.equal(s.rainWind, false)
  s = togglePrecip(s, 'rain')
  assert.equal(s.precip, 'rain')
  assert.equal(s.snowWind, true)
  assert.equal(activeWind(s).on, false)
  s = toggleWind(s, 'rain')
  assert.equal(s.rainWind, true)
  assert.equal(activeWind(s).on, true)
  s = togglePrecip(s, 'rain')
  assert.equal(s.precip, 'none')
  assert.equal(s.rainWind, true)
  assert.equal(activeWind(s).on, false)
})

test('wind does not start precipitation by itself', () => {
  const s = toggleWind({ precip: 'none', snowWind: false }, 'snow')
  assert.equal(s.precip, 'none')
  assert.equal(s.snowWind, true)
  assert.equal(activeWind(s).on, false)
  const off = toggleWind(s, 'snow')
  assert.equal(off.snowWind, false)
  assert.equal(off.precip, 'none')
})

test('an old standalone wind setting migrates into rain and snow', () => {
  const s = sanitize({ precip: 'rain', wind: true, windStrength: 0.3, windDir: 'left' })
  assert.equal(s.snowWind, true)
  assert.equal(s.rainWind, true)
  assert.equal(s.snowWindStrength, 0.3)
  assert.equal(s.rainWindStrength, 0.3)
  assert.equal(s.snowWindDir, 'left')
  assert.equal(s.rainWindDir, 'left')
  assert.equal(s.wind, undefined)
  assert.equal(activeWind(s).on, true)
  const kept = sanitize({ snowWind: false, rainWind: false, wind: true })
  assert.equal(kept.snowWind, false)
  assert.equal(kept.rainWind, false)
})

test('turning precipitation off leaves the wind preference but stops the gain', () => {
  const s = patchState({ precip: 'snow', snowWind: true, snowWindStrength: 1 }, { precip: 'none' })
  assert.equal(s.precip, 'none')
  assert.equal(s.snowWind, true)
  assert.equal(mixGains(s, { gust: 1 }).wind, 0)
  assert.equal(sanitize({ precip: 'hail', snowWind: true }).precip, 'none')
})

test('gains follow intensity and the active wind strength', () => {
  const light = mixGains({ precip: 'rain', intensity: 0.2, volume: 1, rainWind: true, rainWindStrength: 0.2 }, { gust: 1 })
  const heavy = mixGains({ precip: 'rain', intensity: 1, volume: 1, rainWind: true, rainWindStrength: 1 }, { gust: 1 })
  assert.ok(heavy.rain > light.rain)
  assert.ok(heavy.wind > light.wind)
  assert.equal(mixGains({ precip: 'snow', snowWind: false, volume: 1 }, {}).wind, 0)
  assert.equal(mixGains({ precip: 'snow', snowWind: true, volume: 1 }, {}).rain, 0)
  assert.equal(mixGains({ precip: 'snow', snowWind: true, volume: 1, vehicleSound: true }, { trucks: false }).engine, 0)
  assert.ok(mixGains({ precip: 'snow', snowWind: true, volume: 1, vehicleSound: true }, { trucks: true }).engine > 0)
  const legacy = mixGains({ precip: 'snow', wind: true, windStrength: 1, volume: 1 }, { gust: 1 })
  assert.ok(legacy.wind > 0)
})

test('plow timer waits out the interval', () => {
  const start = 1_000_000
  const s = { plowAuto: true, plowEvery: 30, lastPlow: start }
  assert.equal(duePlow(s, start + 29 * 60 * 1000), false)
  assert.equal(duePlow(s, start + 30 * 60 * 1000), true)
  assert.equal(duePlow({ ...s, plowAuto: false }, start + 60 * 60 * 1000), false)
  assert.equal(duePlow({ ...s, lastPlow: 0 }, start + 60 * 60 * 1000), false)
})
