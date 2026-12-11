import { Renderer } from './fl/renderer.js'

const renderers = new WeakMap()

export function draw(target, sim) {
  const canvas = target && target.getContext ? target : target && target.canvas
  if (!canvas) return
  let renderer = renderers.get(canvas)
  if (!renderer) {
    renderer = new Renderer(canvas)
    renderers.set(canvas, renderer)
  }
  const ratio = globalThis.devicePixelRatio || 1
  const dpr = sim.cfg.quality === 'saver' ? 1 : sim.cfg.quality === 'smooth' ? ratio : Math.min(ratio, 2)
  renderer.resize(sim.w, sim.h, dpr)
  renderer.light = 0.82
  renderer.render({
    windows: sim.windows,
    roofs: sim.L.list,
    ground: sim.ground,
    plows: sim.plows,
    P: sim.P,
    frost: 0,
    time: sim.t,
    rain: sim,
  })
}
