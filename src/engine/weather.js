// Weather rules for 檐上.
// Rain and snow never run together.
// Wind is not its own weather. Each of rain and snow keeps its own wind
// toggle, strength, and direction. Wind only blows while that weather is on.
// Older saves stored a single `wind` / `windStrength` / `windDir`. Those map
// onto both weathers the first time they are read.

export const DEFAULTS = {
  precip: 'snow',
  snowWind: false,
  snowWindStrength: 0.62,
  snowWindDir: 'auto',
  rainWind: false,
  rainWindStrength: 0.62,
  rainWindDir: 'auto',
  intensity: 0.72,
  volume: 0.75,
  droplets: true,
  ripples: true,
  accumulation: 0.75,
  maxWindow: 0.7,
  maxGround: 0.75,
  meltInRain: true,
  plowAuto: true,
  plowEvery: 30,
  plowSpeed: 0.55,
  vehicleSound: true,
  quality: 'balanced',
  lang: 'zh',
  lastPlow: 0,
}

const INTERVALS = [15, 30, 60, 120]

function unit(n, fallback) {
  n = Number(n)
  if (!Number.isFinite(n)) return fallback
  return Math.min(1, Math.max(0, n))
}

function dirOf(value, fallback) {
  return value === 'left' || value === 'right' ? value : fallback
}

export function sanitize(input) {
  const raw = { ...(input || {}) }
  const legacy = raw.snowWind === undefined && raw.rainWind === undefined && (raw.wind !== undefined || raw.windStrength !== undefined || raw.windDir !== undefined)
  if (legacy) {
    raw.snowWind = !!raw.wind
    raw.rainWind = !!raw.wind
    if (raw.windStrength !== undefined) {
      raw.snowWindStrength = raw.windStrength
      raw.rainWindStrength = raw.windStrength
    }
    if (raw.windDir !== undefined) {
      raw.snowWindDir = raw.windDir
      raw.rainWindDir = raw.windDir
    }
  }
  const s = { ...DEFAULTS, ...raw }
  if (s.precip !== 'rain' && s.precip !== 'snow') s.precip = 'none'
  s.snowWind = !!s.snowWind
  s.rainWind = !!s.rainWind
  s.snowWindDir = dirOf(s.snowWindDir, 'auto')
  s.rainWindDir = dirOf(s.rainWindDir, 'auto')
  if (s.quality !== 'smooth' && s.quality !== 'saver') s.quality = 'balanced'
  s.lang = s.lang === 'en' ? 'en' : 'zh'
  s.droplets = !!s.droplets
  s.ripples = !!s.ripples
  s.meltInRain = !!s.meltInRain
  s.plowAuto = !!s.plowAuto
  s.vehicleSound = !!s.vehicleSound
  s.intensity = unit(s.intensity, DEFAULTS.intensity)
  s.snowWindStrength = unit(s.snowWindStrength, DEFAULTS.snowWindStrength)
  s.rainWindStrength = unit(s.rainWindStrength, DEFAULTS.rainWindStrength)
  s.volume = unit(s.volume, DEFAULTS.volume)
  s.accumulation = unit(s.accumulation, DEFAULTS.accumulation)
  s.maxWindow = unit(s.maxWindow, DEFAULTS.maxWindow)
  s.maxGround = unit(s.maxGround, DEFAULTS.maxGround)
  s.plowSpeed = unit(s.plowSpeed, DEFAULTS.plowSpeed)
  s.plowEvery = INTERVALS.includes(Number(s.plowEvery)) ? Number(s.plowEvery) : 30
  s.lastPlow = Number(s.lastPlow) || 0
  delete s.wind
  delete s.windStrength
  delete s.windDir
  return s
}

/** Wind that is actually blowing for the current precipitation. */
export function activeWind(state) {
  const s = state && state.snowWind !== undefined ? state : sanitize(state)
  if (s.precip === 'snow' && s.snowWind) return { on: true, strength: s.snowWindStrength, dir: s.snowWindDir }
  if (s.precip === 'rain' && s.rainWind) return { on: true, strength: s.rainWindStrength, dir: s.rainWindDir }
  return { on: false, strength: s.precip === 'rain' ? s.rainWindStrength : s.snowWindStrength, dir: s.precip === 'rain' ? s.rainWindDir : s.snowWindDir }
}

export function togglePrecip(state, kind) {
  const s = sanitize(state)
  s.precip = s.precip === kind ? 'none' : kind
  return sanitize(s)
}

/** Toggle the wind that belongs to rain or snow. Does not start precipitation. */
export function toggleWind(state, kind) {
  const s = sanitize(state)
  const which = kind === 'rain' || (kind !== 'snow' && s.precip === 'rain') ? 'rain' : 'snow'
  if (which === 'rain') s.rainWind = !s.rainWind
  else s.snowWind = !s.snowWind
  return sanitize(s)
}

export function patchState(state, patch) {
  return sanitize({ ...sanitize(state), ...(patch || {}) })
}

/** True when the automatic plow interval has elapsed. lastPlow 0 never fires. */
export function duePlow(state, now) {
  const s = sanitize(state)
  if (!s.plowAuto || !s.lastPlow) return false
  return now - s.lastPlow >= s.plowEvery * 60 * 1000
}

/** Linear gains. Rain follows intensity, wind follows the active weather's strength and the current gust. */
export function mixGains(state, env = {}) {
  const s = sanitize(state)
  const wind = activeWind(s)
  const vol = s.volume
  const rain = s.precip === 'rain' ? vol * (0.18 + 0.82 * s.intensity) : 0
  const gust = Math.max(0, Math.min(1.4, Number(env.gust) || 0))
  const windGain = wind.on
    ? vol * (0.16 + 0.84 * wind.strength) * (0.62 + 0.38 * Math.min(1, gust))
    : 0
  const engine = s.vehicleSound && env.trucks ? vol * (0.22 + 0.2 * s.plowSpeed) : 0
  return { rain, wind: windGain, engine }
}

export function plowPixelsPerSec(state) {
  const s = sanitize(state)
  return 48 + s.plowSpeed * 100
}
