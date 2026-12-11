// Weather rules for 檐上.
// Rain and snow never run together.
// Wind only exists beside rain or snow. Turning wind on while both are off
// starts snow, so wind is never left running alone. Turning the active
// precipitation off also turns wind off.

export const DEFAULTS = {
  precip: 'snow',
  wind: false,
  intensity: 0.72,
  windStrength: 0.62,
  windDir: 'auto',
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

export function sanitize(input) {
  const s = { ...DEFAULTS, ...(input || {}) }
  if (s.precip !== 'rain' && s.precip !== 'snow') s.precip = 'none'
  if (s.precip === 'none') s.wind = false
  if (s.windDir !== 'left' && s.windDir !== 'right') s.windDir = 'auto'
  if (s.quality !== 'smooth' && s.quality !== 'saver') s.quality = 'balanced'
  s.lang = s.lang === 'en' ? 'en' : 'zh'
  s.wind = !!s.wind
  s.droplets = !!s.droplets
  s.ripples = !!s.ripples
  s.meltInRain = !!s.meltInRain
  s.plowAuto = !!s.plowAuto
  s.vehicleSound = !!s.vehicleSound
  s.intensity = unit(s.intensity, DEFAULTS.intensity)
  s.windStrength = unit(s.windStrength, DEFAULTS.windStrength)
  s.volume = unit(s.volume, DEFAULTS.volume)
  s.accumulation = unit(s.accumulation, DEFAULTS.accumulation)
  s.maxWindow = unit(s.maxWindow, DEFAULTS.maxWindow)
  s.maxGround = unit(s.maxGround, DEFAULTS.maxGround)
  s.plowSpeed = unit(s.plowSpeed, DEFAULTS.plowSpeed)
  s.plowEvery = INTERVALS.includes(Number(s.plowEvery)) ? Number(s.plowEvery) : 30
  s.lastPlow = Number(s.lastPlow) || 0
  return s
}

export function togglePrecip(state, kind) {
  const s = sanitize(state)
  if (s.precip === kind) {
    s.precip = 'none'
    s.wind = false
  } else {
    s.precip = kind
  }
  return sanitize(s)
}

export function toggleWind(state) {
  const s = sanitize(state)
  if (s.wind) {
    s.wind = false
    return s
  }
  if (s.precip === 'none') s.precip = 'snow'
  s.wind = true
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

/** Linear gains. Rain follows intensity, wind follows strength and the current gust. */
export function mixGains(state, env = {}) {
  const s = sanitize(state)
  const vol = s.volume
  const rain = s.precip === 'rain' ? vol * (0.18 + 0.82 * s.intensity) : 0
  const gust = Math.max(0, Math.min(1.4, Number(env.gust) || 0))
  const wind = s.wind
    ? vol * (0.16 + 0.84 * s.windStrength) * (0.62 + 0.38 * Math.min(1, gust))
    : 0
  const engine = s.vehicleSound && env.trucks ? vol * (0.22 + 0.2 * s.plowSpeed) : 0
  return { rain, wind, engine }
}

export function plowPixelsPerSec(state) {
  const s = sanitize(state)
  return 48 + s.plowSpeed * 100
}
