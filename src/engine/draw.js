import { Renderer } from './renderer.js'

const renderers = new WeakMap()

export function draw(target, sim) {
  const canvas = target && target.getContext ? target : target && target.canvas
  if (!canvas) return
  let renderer = renderers.get(canvas)
  if (!renderer) {
    renderer = new Renderer(canvas)
    renderers.set(canvas, renderer)
  }
  const dpr = sim.cfg.quality === 'saver' ? 1 : Math.min(2, globalThis.devicePixelRatio || 1)
  renderer.resize(sim.w, sim.h, dpr)
  renderer.render(sim)
}
