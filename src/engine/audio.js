import { mixGains } from './weather.js'

function noiseBuffer(ctx, seconds) {
  const n = Math.floor(ctx.sampleRate * seconds)
  const buf = ctx.createBuffer(1, n, ctx.sampleRate)
  const d = buf.getChannelData(0)
  let b = 0
  for (let i = 0; i < n; i++) {
    const white = Math.random() * 2 - 1
    b = b * 0.96 + white * 0.04
    d[i] = b * 3.2
  }
  return buf
}

function dripBuffer(ctx) {
  const n = Math.floor(ctx.sampleRate * 0.045)
  const buf = ctx.createBuffer(1, n, ctx.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < n; i++) {
    const env = Math.pow(1 - i / n, 2.2)
    d[i] = (Math.random() * 2 - 1) * env
  }
  return buf
}

function setGain(ctx, param, value) {
  const v = Math.max(0, value)
  const t = ctx.currentTime || 0
  try {
    param.cancelScheduledValues(t)
    param.setTargetAtTime(v, t, 0.06)
  } catch {
    param.value = v
  }
}

export function createAmbience(ctx) {
  const master = ctx.createGain()
  master.gain.value = 1
  master.connect(ctx.destination)

  const rainBus = ctx.createGain()
  rainBus.gain.value = 0
  rainBus.connect(master)
  const band = ctx.createBiquadFilter()
  band.type = 'bandpass'
  band.frequency.value = 1100
  band.Q.value = 0.55
  band.connect(rainBus)
  const rain = ctx.createBufferSource()
  rain.buffer = noiseBuffer(ctx, 2)
  rain.loop = true
  rain.connect(band)
  const low = ctx.createBiquadFilter()
  low.type = 'lowpass'
  low.frequency.value = 240
  const lowGain = ctx.createGain()
  lowGain.gain.value = 0.55
  const rumble = ctx.createBufferSource()
  rumble.buffer = noiseBuffer(ctx, 2)
  rumble.loop = true
  rumble.connect(lowGain)
  lowGain.connect(low)
  low.connect(rainBus)

  const windBus = ctx.createGain()
  windBus.gain.value = 0
  windBus.connect(master)
  const windLow = ctx.createBiquadFilter()
  windLow.type = 'lowpass'
  windLow.frequency.value = 420
  windLow.connect(windBus)
  const wind = ctx.createBufferSource()
  wind.buffer = noiseBuffer(ctx, 2)
  wind.loop = true
  wind.connect(windLow)
  const air = ctx.createBiquadFilter()
  air.type = 'highpass'
  air.frequency.value = 900
  const airGain = ctx.createGain()
  airGain.gain.value = 0.22
  const airSrc = ctx.createBufferSource()
  airSrc.buffer = wind.buffer
  airSrc.loop = true
  airSrc.connect(air)
  air.connect(airGain)
  airGain.connect(windBus)

  const engineBus = ctx.createGain()
  engineBus.gain.value = 0
  engineBus.connect(master)
  const engFilter = ctx.createBiquadFilter()
  engFilter.type = 'lowpass'
  engFilter.frequency.value = 160
  const engMix = ctx.createGain()
  engMix.gain.value = 0.22
  engFilter.connect(engMix)
  engMix.connect(engineBus)
  const osc = ctx.createOscillator()
  osc.type = 'sawtooth'
  osc.frequency.value = 48
  osc.connect(engFilter)
  const osc2 = ctx.createOscillator()
  osc2.type = 'triangle'
  osc2.frequency.value = 24
  osc2.connect(engFilter)
  const lfo = ctx.createOscillator()
  lfo.frequency.value = 17
  const lfoGain = ctx.createGain()
  lfoGain.gain.value = 7
  lfo.connect(lfoGain)
  lfoGain.connect(osc.frequency)

  const dripOut = ctx.createGain()
  dripOut.gain.value = 0.8
  dripOut.connect(master)
  const burst = dripBuffer(ctx)

  let started = false
  let dripLevel = 0

  function start() {
    if (started) return
    started = true
    rain.start(0)
    rumble.start(0)
    wind.start(0)
    airSrc.start(0)
    osc.start(0)
    osc2.start(0)
    lfo.start(0)
  }

  return {
    start,
    apply(gains) {
      start()
      dripLevel = gains.rain
      setGain(ctx, rainBus.gain, gains.rain * 0.62)
      setGain(ctx, windBus.gain, gains.wind * 0.55)
      setGain(ctx, engineBus.gain, gains.engine * 0.45)
    },
    drip() {
      if (!started || dripLevel < 0.02) return
      const src = ctx.createBufferSource()
      src.buffer = burst
      src.playbackRate.value = 0.55 + Math.random() * 1.5
      const g = ctx.createGain()
      g.gain.value = (0.12 + Math.random() * 0.22) * dripLevel
      src.connect(g)
      g.connect(dripOut)
      const t = ctx.currentTime || 0
      src.start(t)
      src.stop(t + 0.05)
    },
    scheduleDrips(seconds, count) {
      dripLevel = Math.max(dripLevel, 0.2)
      for (let i = 0; i < count; i++) {
        const src = ctx.createBufferSource()
        src.buffer = burst
        src.playbackRate.value = 0.5 + Math.random() * 1.6
        const g = ctx.createGain()
        g.gain.value = 0.22
        src.connect(g)
        g.connect(dripOut)
        const when = Math.random() * seconds
        src.start(when)
        src.stop(when + 0.05)
      }
    },
  }
}

export async function measure(state, env = {}, seconds = 1.4) {
  const ctx = new OfflineAudioContext(1, Math.floor(44100 * seconds), 44100)
  const amb = createAmbience(ctx)
  const gains = mixGains(state, env)
  amb.apply(gains)
  if (gains.rain > 0) amb.scheduleDrips(seconds, Math.round(8 + state.intensity * 16))
  const audio = await ctx.startRendering()
  const d = audio.getChannelData(0)
  let s = 0
  for (let i = 0; i < d.length; i++) s += d[i] * d[i]
  return Math.sqrt(s / d.length)
}
